//! Looks a barcode up in product catalogues that browsers may not call
//! directly (no CORS). The browser asks Open Food Facts itself.

use std::time::Duration;

use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use serde_json::{json, Value};

use crate::models::{validate_barcode, CatalogueProduct, ErrorResponse};

/// Where the catalogues are; tests point these at a local server.
#[derive(Clone)]
pub struct Catalogues {
    /// Crema.fi's public product search (an MCP endpoint, see crema.fi/agents.md).
    pub crema: String,
    /// UPCitemdb's keyless lookup, limited to 100 requests a day.
    pub upcitemdb: String,
}

impl Default for Catalogues {
    fn default() -> Self {
        Self {
            crema: "https://www.crema.fi/mcp".to_string(),
            upcitemdb: "https://api.upcitemdb.com/prod/trial/lookup".to_string(),
        }
    }
}

/// Registers the lookup. It needs no database, so it carries its own state.
pub fn router<S>(catalogues: Catalogues) -> Router<S> {
    Router::new()
        .route("/:barcode", get(find_product))
        .with_state(catalogues)
}

/// The first catalogue that knows the barcode answers; one that fails is skipped.
async fn find_product(
    State(catalogues): State<Catalogues>,
    Path(barcode): Path<String>,
) -> impl IntoResponse {
    if validate_barcode(&barcode).is_err() {
        let error = ErrorResponse::new("Not a barcode".to_string());
        return (StatusCode::BAD_REQUEST, Json(error)).into_response();
    }
    let client = reqwest::Client::new();

    let search = json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {
        "name": "search_products",
        "arguments": {"country": "FI", "language": "en", "query": barcode},
    }});
    let crema = client
        .post(&catalogues.crema)
        .header("accept", "application/json, text/event-stream")
        .json(&search);
    let mut product = fetch(crema)
        .await
        .and_then(|body| from_crema(&body, &barcode));

    if product.is_none() {
        let upcitemdb = client
            .get(&catalogues.upcitemdb)
            .query(&[("upc", &barcode)]);
        product = fetch(upcitemdb)
            .await
            .and_then(|body| from_upcitemdb(&body));
    }

    match product {
        Some(product) => Json(product).into_response(),
        None => {
            let error = ErrorResponse::new("Product not found".to_string());
            (StatusCode::NOT_FOUND, Json(error)).into_response()
        }
    }
}

/// The JSON answer, or `None` (logged) when the catalogue fails or is slow.
async fn fetch(request: reqwest::RequestBuilder) -> Option<Value> {
    let answer = async {
        let response = request.timeout(Duration::from_secs(4)).send().await?;
        response.error_for_status()?.json().await
    };
    answer
        .await
        .inspect_err(|e| tracing::warn!("Catalogue lookup failed: {e}"))
        .ok()
}

/// Reads Crema's search result, which is JSON inside a text field. The search is
/// free text, so only a coffee with this exact EAN counts.
fn from_crema(body: &Value, barcode: &str) -> Option<CatalogueProduct> {
    let text = body["result"]["content"][0]["text"].as_str()?;
    let found: Value = serde_json::from_str(text).ok()?;
    let product = found["products"].as_array()?.iter().find(|product| {
        let ean = product["eanCode"].as_str().unwrap_or_default();
        let category = product["category"].as_str().unwrap_or_default();
        ean.trim_start_matches('0') == barcode.trim_start_matches('0')
            && category.starts_with("coffee/")
    })?;
    let (name, grams) = split_weight(product["name"].as_str()?);
    Some(CatalogueProduct {
        name,
        origin: product["features"].as_str().and_then(|features| {
            let origin = features
                .lines()
                .find_map(|line| line.strip_prefix("- Origin: "))?;
            Some(origin.trim().chars().take(100).collect())
        }),
        grams,
        pre_ground: product["category"] == "coffee/ground",
    })
}

/// Reads UPCitemdb's answer. Its entries come from marketplaces, and shops reuse
/// their own codes for anything, so a title that isn't coffee is ignored.
fn from_upcitemdb(body: &Value) -> Option<CatalogueProduct> {
    let title = body["items"][0]["title"].as_str()?;
    let lower = title.to_lowercase();
    if !["coffee", "espresso", "kahvi", "kaffe"]
        .iter()
        .any(|word| lower.contains(word))
    {
        return None;
    }
    let (name, grams) = split_weight(title);
    Some(CatalogueProduct {
        // Sellers put a description after the dash.
        name: name.split(" - ").next().unwrap_or_default().to_string(),
        origin: None,
        grams,
        pre_ground: lower.contains("ground"),
    })
}

/// Splits "Juhla Mokka 500 g Coffee Beans" into "Juhla Mokka" and 500. Also
/// reads "1 kg", "500g" and "17.6oz/500g". Names are cut to fit a bean's.
fn split_weight(title: &str) -> (String, Option<f32>) {
    let name = |words: &[&str]| words.join(" ").chars().take(100).collect();
    let words: Vec<&str> = title.split_whitespace().collect();
    for (index, word) in words.iter().enumerate() {
        let word = word.rsplit('/').next().unwrap_or_default().to_lowercase();
        let word = word.trim_matches(|c: char| !c.is_alphanumeric());
        let (number, factor) = match (word.strip_suffix("kg"), word.strip_suffix('g')) {
            (Some(number), _) => (number, 1000.0),
            (_, Some(number)) => (number, 1.0),
            _ => continue,
        };
        // "500 g" is two words, "500g" is one.
        let start = if number.is_empty() {
            index.saturating_sub(1)
        } else {
            index
        };
        let number = if number.is_empty() {
            words[start]
        } else {
            number
        };
        if let Ok(number) = number.replace(',', ".").parse::<f32>() {
            // A title that starts with its weight has no name before it.
            let end = if start == 0 { words.len() } else { start };
            return (name(&words[..end]), Some(number * factor));
        }
    }
    (name(&words), None)
}

#[cfg(test)]
mod tests {
    use super::split_weight;

    #[test]
    fn splits_the_weight_from_the_name() {
        for (title, name, grams) in [
            (
                "Paulig Juhla Mokka 500 g Coffee Beans",
                "Paulig Juhla Mokka",
                Some(500.0),
            ),
            (
                "Lucaffé Classic 1 kg coffee beans",
                "Lucaffé Classic",
                Some(1000.0),
            ),
            (
                "Mr Exclusive 100 % Arabica 0,25kg",
                "Mr Exclusive 100 % Arabica",
                Some(250.0),
            ),
            ("Paulig Coffee 17.6oz/500g", "Paulig Coffee", Some(500.0)),
            ("Rossa Coffee (250g) 8.8oz", "Rossa Coffee", Some(250.0)),
            ("250 g Rossa", "250 g Rossa", Some(250.0)),
            ("g Löfbergs Strong", "g Löfbergs Strong", None),
        ] {
            assert_eq!(split_weight(title), (name.to_string(), grams), "{title}");
        }
        assert_eq!(split_weight(&"ä".repeat(120)).0.chars().count(), 100);
    }
}
