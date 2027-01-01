//! Router-level tests for the brew lifecycle: start, finish, rate later and
//! discard, plus the read models the brew screens need (recipe limits, last
//! brew per bean, named history rows).
//!
//! Requires a live Postgres named by `DATABASE_URL`/`TEST_DATABASE_URL`.

use axum::body::Body;
use axum::http::{Request, StatusCode};
use coffee_brewer_backend::api;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use sqlx::postgres::PgPoolOptions;
use sqlx::{Executor, PgPool};
use tower::ServiceExt;
use uuid::Uuid;

/// Creates a migrated throwaway database, or `None` when no URL is configured.
async fn setup_pool() -> Option<PgPool> {
    let base = std::env::var("DATABASE_URL")
        .or_else(|_| std::env::var("TEST_DATABASE_URL"))
        .ok()?;
    let name = format!("brew_lifecycle_{}", Uuid::new_v4().simple());
    let admin = PgPoolOptions::new().connect(&base).await.expect("admin");
    admin
        .execute(format!("CREATE DATABASE {name}").as_str())
        .await
        .expect("create database");
    let (server, _) = base.rsplit_once('/').expect("database URL has a path");
    let pool = PgPoolOptions::new()
        .connect(&format!("{server}/{name}"))
        .await
        .expect("connect");
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .expect("migrate");
    Some(pool)
}

async fn send(pool: &PgPool, method: &str, uri: &str, body: Value) -> (StatusCode, Value) {
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .expect("request");
    let response = api::router(pool.clone())
        .oneshot(request)
        .await
        .expect("router responds");
    let status = response.status();
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn get(pool: &PgPool, uri: &str) -> Value {
    let (status, body) = send(pool, "GET", uri, Value::Null).await;
    assert_eq!(status, StatusCode::OK, "GET {uri}: {body}");
    body
}

async fn create_bean(pool: &PgPool, name: &str, grams: Option<f32>) -> String {
    let (status, body) = send(
        pool,
        "POST",
        "/beans",
        json!({"name": name, "origin": "Ethiopia", "roastDate": "2024-01-01",
               "purchaseDate": "2024-01-03", "remainingGrams": grams}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    body["id"].as_str().expect("id").to_string()
}

async fn create_grinder(pool: &PgPool) -> String {
    let (status, body) = send(
        pool,
        "POST",
        "/grinders",
        json!({"brand": "Comandante", "model": "C40", "grinderType": "Manual",
               "minSetting": 0, "maxSetting": 40}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    body["id"].as_str().expect("id").to_string()
}

/// A valid V60 brew request.
fn v60(bean: &str, grinder: &str) -> Value {
    json!({"beanId": bean, "grinderId": grinder, "brewingMethod": "V60",
           "grindSetting": 24, "coffeeGrams": 15.0, "waterGrams": 240.0,
           "isTemplate": false})
}

async fn start(pool: &PgPool, request: Value) -> Value {
    let (status, body) = send(pool, "POST", "/sessions", request).await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    body
}

async fn remaining(pool: &PgPool, bean: &str) -> Value {
    get(pool, &format!("/beans/{bean}")).await["remainingGrams"].clone()
}

/// The full set of result fields the finish endpoint replaces.
fn result(overrides: Value) -> Value {
    let mut body = json!({"waterTempCelsius": null, "brewTimeSeconds": null, "rating": null,
        "secondRating": null, "tastingNotes": null, "feedback": null, "suggestions": null});
    for (key, value) in overrides.as_object().expect("object") {
        body[key] = value.clone();
    }
    body
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn a_started_brew_is_listed_until_it_is_finished() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let (bean, grinder) = (
        create_bean(&pool, "Konga", Some(100.0)).await,
        create_grinder(&pool).await,
    );
    let mut request = v60(&bean, &grinder);
    request["inProgress"] = json!(true);
    request["brewedBy"] = json!("Sam");
    let started = start(&pool, request).await;
    assert_eq!(started["inProgress"], true);
    assert_eq!(started["brewedBy"], "Sam");
    assert_eq!(remaining(&pool, &bean).await, 85.0);

    let open = get(&pool, "/sessions?inProgress=true").await;
    assert_eq!(open["total"], 1);
    assert_eq!(open["items"][0]["id"], started["id"]);

    let uri = format!("/sessions/{}/result", started["id"].as_str().unwrap());
    let (status, finished) = send(
        &pool,
        "PUT",
        &uri,
        result(
            json!({"brewTimeSeconds": 185, "waterTempCelsius": 94, "rating": 8.5,
                      "secondRating": 6.0, "tastingNotes": "Jasmine"}),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{finished}");
    assert_eq!(finished["inProgress"], false);
    assert_eq!(finished["brewTimeSeconds"], 185);
    assert_eq!(finished["rating"], 8.5);
    assert_eq!(finished["secondRating"], 6.0);
    assert_eq!(finished["tastingNotes"], "Jasmine");
    assert_eq!(finished["coffeeGrams"], 15.0);
    // Finishing never spends coffee a second time.
    assert_eq!(remaining(&pool, &bean).await, 85.0);
    assert_eq!(get(&pool, "/sessions?inProgress=true").await["total"], 0);
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn finishing_rejects_results_outside_the_method_limits() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let (bean, grinder) = (
        create_bean(&pool, "Konga", None).await,
        create_grinder(&pool).await,
    );
    let id = start(&pool, v60(&bean, &grinder)).await["id"].clone();
    let uri = format!("/sessions/{}/result", id.as_str().unwrap());
    for bad in [
        json!({"brewTimeSeconds": 42}),
        json!({"waterTempCelsius": 40}),
        json!({"rating": 8.3}),
        json!({"secondRating": 11.0}),
    ] {
        let (status, body) = send(&pool, "PUT", &uri, result(bad.clone())).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}: {body}");
    }
    let mut request = v60(&bean, &grinder);
    request["secondRating"] = json!(0.2);
    let (status, _) = send(&pool, "POST", "/sessions", request).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let missing = format!("/sessions/{}/result", Uuid::new_v4());
    let (status, _) = send(&pool, "PUT", &missing, result(json!({}))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn deleting_a_brew_returns_its_coffee_once() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let grinder = create_grinder(&pool).await;
    let tracked = create_bean(&pool, "Konga", Some(15.0)).await;
    let untracked = create_bean(&pool, "House", None).await;

    for (bean, expected) in [(&tracked, json!(15.0)), (&untracked, Value::Null)] {
        let id = start(&pool, v60(bean, &grinder)).await["id"].clone();
        let uri = format!("/sessions/{}", id.as_str().unwrap());
        let (status, _) = send(&pool, "DELETE", &uri, Value::Null).await;
        assert_eq!(status, StatusCode::NO_CONTENT);
        assert_eq!(remaining(&pool, bean).await, expected);
        // A repeated undo must not add the grams twice.
        let (status, _) = send(&pool, "DELETE", &uri, Value::Null).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(remaining(&pool, bean).await, expected);
    }
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn active_beans_carry_their_own_latest_brew() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let grinder = create_grinder(&pool).await;
    let konga = create_bean(&pool, "A Konga", Some(100.0)).await;
    let huila = create_bean(&pool, "B Huila", Some(100.0)).await;
    create_bean(&pool, "C New bag", None).await;
    start(&pool, v60(&konga, &grinder)).await;
    let mut latest = v60(&konga, &grinder);
    latest["grindSetting"] = json!(26.0);
    start(&pool, latest).await;
    start(&pool, v60(&huila, &grinder)).await;

    let beans = get(&pool, "/beans/active").await;
    assert_eq!(beans[0]["name"], "A Konga");
    assert_eq!(beans[0]["lastBrew"]["grindSetting"], 26.0);
    assert_eq!(beans[1]["lastBrew"]["beanId"], json!(huila));
    assert!(beans[2]["lastBrew"].is_null());
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn history_rows_are_named_and_filter_by_bean_and_brew_date() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let grinder = create_grinder(&pool).await;
    let konga = create_bean(&pool, "Konga", None).await;
    let huila = create_bean(&pool, "Huila", None).await;
    let old = start(&pool, v60(&konga, &grinder)).await["id"].clone();
    start(&pool, v60(&konga, &grinder)).await;
    start(&pool, v60(&huila, &grinder)).await;
    sqlx::query("UPDATE brewing_sessions SET created_at = '2024-02-01T08:00:00Z' WHERE id = $1")
        .bind(old.as_str().unwrap().parse::<Uuid>().unwrap())
        .execute(&pool)
        .await
        .expect("backdate");

    let rows = get(&pool, &format!("/sessions?beanId={konga}")).await;
    assert_eq!(rows["total"], 2);
    assert_eq!(rows["items"][0]["beanName"], "Konga");
    assert_eq!(rows["items"][0]["grinderName"], "Comandante C40");
    assert_eq!(rows["items"][0]["roastDate"], "2024-01-01");

    let from = get(&pool, "/sessions?brewedFrom=2024-02-01T08:00:01Z").await;
    assert_eq!(from["total"], 2);
    // The upper bound is exclusive so adjoining ranges never share a brew.
    let before = get(&pool, "/sessions?brewedBefore=2024-02-01T08:00:01Z").await;
    assert_eq!(before["total"], 1);
    assert_eq!(before["items"][0]["id"], old);
    let edge = get(&pool, "/sessions?brewedBefore=2024-02-01T08:00:00Z").await;
    assert_eq!(edge["total"], 0);
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn pre_ground_coffee_is_brewed_without_a_grinder() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let grinder = create_grinder(&pool).await;
    let whole = create_bean(&pool, "Whole", None).await;
    let (status, ground) = send(
        &pool,
        "POST",
        "/beans",
        json!({"name": "Ground", "origin": "Blend", "roastDate": "2024-01-01",
               "purchaseDate": "2024-01-03", "remainingGrams": 100.0, "preGround": true}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{ground}");
    assert_eq!(ground["preGround"], true);
    let ground = ground["id"].as_str().unwrap().to_string();

    let mut request = v60(&ground, &grinder);
    request["grinderId"] = Value::Null;
    request["grindSetting"] = Value::Null;
    let brew = start(&pool, request.clone()).await;
    assert!(brew["grinderId"].is_null() && brew["grindSetting"].is_null());
    assert_eq!(remaining(&pool, &ground).await, 85.0);

    // It is listed, searchable, repeatable and shown in the bag's own history.
    let rows = get(&pool, "/sessions?q=Ground").await;
    assert_eq!(rows["total"], 1);
    assert!(rows["items"][0]["grinderName"].is_null());
    let uri = format!("/sessions/{}/duplicate", brew["id"].as_str().unwrap());
    let (status, body) = send(&pool, "POST", &uri, Value::Null).await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    let usage = get(&pool, &format!("/beans/{ground}/usage")).await;
    assert_eq!(usage[0]["grinderUsed"], "Pre-ground");

    // Whole beans need a grinder and a setting, and ground coffee takes neither.
    request["beanId"] = json!(whole);
    let mut half = v60(&whole, &grinder);
    half["grindSetting"] = Value::Null;
    for (bad, message) in [
        (request, "Choose a grinder"),
        (half, "Choose a grinder"),
        (v60(&ground, &grinder), "already ground"),
    ] {
        let (status, body) = send(&pool, "POST", "/sessions", bad).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert!(body["error"].as_str().unwrap().contains(message), "{body}");
    }

    // Editing the bag can correct the mark.
    let (status, body) = send(
        &pool,
        "PUT",
        &format!("/beans/{ground}"),
        json!({"name": "Ground", "origin": "Blend", "roastDate": "2024-01-01",
               "purchaseDate": "2024-01-03", "preGround": false}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["preGround"], false);
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn a_bag_without_a_roast_date_is_kept_as_such() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let grinder = create_grinder(&pool).await;
    create_bean(&pool, "Dated", None).await;
    let (status, body) = send(
        &pool,
        "POST",
        "/beans",
        json!({"name": "Undated", "origin": "Blend", "purchaseDate": "2024-01-03"}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    assert!(body["roastDate"].is_null());
    start(&pool, v60(body["id"].as_str().unwrap(), &grinder)).await;

    // Known roasts come first, and history lists the brew all the same.
    let beans = get(&pool, "/beans").await;
    assert_eq!(beans["items"][0]["name"], "Dated");
    assert_eq!(beans["items"][1]["name"], "Undated");
    assert!(get(&pool, "/sessions").await["items"][0]["roastDate"].is_null());
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn bags_of_the_same_coffee_share_a_barcode() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let mut bag = json!({"name": "Qualita Oro", "origin": "Blend", "roastDate": "2024-01-01",
        "purchaseDate": "2024-01-03", "remainingGrams": 250.0, "barcode": "8000070020580"});
    for _ in 0..2 {
        let (status, body) = send(&pool, "POST", "/beans", bag.clone()).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        assert_eq!(body["barcode"], "8000070020580");
    }
    let active = get(&pool, "/beans/active").await;
    assert_eq!(active[1]["barcode"], "8000070020580");
    assert_eq!(
        get(&pool, "/beans").await["items"][0]["barcode"],
        "8000070020580"
    );

    let uri = format!("/beans/{}", active[0]["id"].as_str().unwrap());
    bag["barcode"] = Value::Null;
    let (status, updated) = send(&pool, "PUT", &uri, bag.clone()).await;
    assert_eq!(status, StatusCode::OK, "{updated}");
    assert!(updated["barcode"].is_null());

    for bad in ["", "123", "80000700205801234", "80000x0020580"] {
        bag["barcode"] = json!(bad);
        let (status, _) = send(&pool, "POST", "/beans", bag.clone()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad:?}");
    }
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn methods_endpoint_serves_the_recipe_table() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let methods = get(&pool, "/methods").await;
    assert_eq!(methods.as_array().expect("array").len(), 8);
    let espresso = methods
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["method"] == "Espresso")
        .expect("espresso");
    assert_eq!(espresso["waterGrams"], json!({"min": 10.0, "max": 75.0}));
    assert_eq!(espresso["defaultCoffeeGrams"], 18.0);
    assert_eq!(espresso["defaultWaterGrams"], 36.0);
}

#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn lifecycle_database_failures_are_500s() {
    let Some(pool) = setup_pool().await else {
        return;
    };
    let grinder = create_grinder(&pool).await;
    let bean = create_bean(&pool, "Konga", Some(100.0)).await;
    let id = start(&pool, v60(&bean, &grinder)).await["id"].clone();
    let session = format!("/sessions/{}", id.as_str().unwrap());

    // The coffee cannot be returned: the delete must roll back with it.
    pool.execute("ALTER TABLE coffee_beans RENAME COLUMN updated_at TO updated")
        .await
        .expect("break the refund");
    let (status, _) = send(&pool, "DELETE", &session, Value::Null).await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    pool.execute("ALTER TABLE coffee_beans RENAME COLUMN updated TO updated_at")
        .await
        .expect("restore");
    assert_eq!(get(&pool, "/sessions").await["total"], 1);

    // A commit that fails is reported too.
    pool.execute(
        "CREATE FUNCTION refuse() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$ LANGUAGE plpgsql;
         CREATE CONSTRAINT TRIGGER refuse AFTER DELETE ON brewing_sessions
         DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse();",
    )
    .await
    .expect("trigger");
    let (status, _) = send(&pool, "DELETE", &session, Value::Null).await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);

    // The session can be read but not updated.
    pool.execute(
        "CREATE TRIGGER refuse_update BEFORE UPDATE ON brewing_sessions
         FOR EACH ROW EXECUTE FUNCTION refuse();",
    )
    .await
    .expect("trigger");
    let uri = format!("{session}/result");
    let (status, _) = send(&pool, "PUT", &uri, result(json!({}))).await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);

    // The grinder row cannot be locked while logging a brew.
    pool.execute("ALTER TABLE grinders RENAME TO grinders_gone")
        .await
        .expect("rename");
    let (status, _) = send(&pool, "POST", "/sessions", v60(&bean, &grinder)).await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);

    pool.execute("DROP TABLE brewing_sessions CASCADE")
        .await
        .expect("drop");
    for (method, uri) in [
        ("PUT", uri.as_str()),
        ("DELETE", session.as_str()),
        ("GET", "/beans/active"),
    ] {
        let (status, _) = send(&pool, method, uri, result(json!({}))).await;
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{method} {uri}");
    }
}
