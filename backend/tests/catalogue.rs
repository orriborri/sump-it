//! Drives the barcode lookup through its router against a fake catalogue server.

use axum::{
    body::Body,
    http::{Request, StatusCode},
    routing::{get, post},
    Json, Router,
};
use coffee_brewer_backend::api::catalogue::{router, Catalogues};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

/// Look `barcode` up when Crema lists `products` and UPCitemdb knows `title`.
/// `None` makes that catalogue fail.
async fn lookup(
    barcode: &str,
    products: Option<Value>,
    title: Option<&str>,
) -> (StatusCode, Value) {
    let text = json!({ "products": products }).to_string();
    let crema = json!({"result": {"content": [{"type": "text", "text": text}]}});
    let items = json!({"items": title.map(|title| json!([{ "title": title }]))});
    let crema_status = if products.is_some() {
        StatusCode::OK
    } else {
        StatusCode::BAD_GATEWAY
    };
    let fake = Router::new()
        .route(
            "/mcp",
            post(move || async move { (crema_status, Json(crema)) }),
        )
        .route("/lookup", get(move || async move { Json(items) }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, fake).await });

    let app: Router = router(Catalogues {
        crema: format!("{base}/mcp"),
        upcitemdb: format!("{base}/lookup"),
    });
    let request = Request::get(format!("/{barcode}"))
        .body(Body::empty())
        .unwrap();
    let response = app.oneshot(request).await.unwrap();
    let status = response.status();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&body).unwrap())
}

#[tokio::test]
async fn crema_answers_for_the_exact_ean() {
    let products = json!([
        {"name": "Other 1 kg Coffee Beans", "category": "coffee/beans", "eanCode": "6430055170856"},
        {"name": "Crema Ethiopia Sidamo 250 g Coffee Beans", "category": "coffee/beans",
         "eanCode": "6430055170597", "features": "- Filter/drip coffee\r\n- Origin: Ethiopia\r\n"},
    ]);
    let (status, body) = lookup("6430055170597", Some(products), None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        json!({"name": "Crema Ethiopia Sidamo", "origin": "Ethiopia", "grams": 250.0, "preGround": false})
    );
}

#[tokio::test]
async fn upcitemdb_answers_when_crema_cannot() {
    let title = "Löfbergs Crescendo Extra Dark - Swedish Fine Grind Ground Filter Coffee 500g";
    let expected = json!({"name": "Löfbergs Crescendo Extra Dark", "origin": null, "grams": 500.0, "preGround": true});
    let mug = json!([{"name": "Mug", "category": "cups", "eanCode": "7310050001265"}]);
    for products in [None, Some(json!([])), Some(mug)] {
        let (status, body) = lookup("7310050001265", products, Some(title)).await;
        assert_eq!((status, body), (StatusCode::OK, expected.clone()));
    }
}

#[tokio::test]
async fn unknown_and_unrelated_products_are_not_found() {
    for title in [None, Some("Girls 2 Pack Pullover")] {
        let (status, _) = lookup("20036850", Some(json!([])), title).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
    let (status, _) = lookup("not-a-code", None, None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}
