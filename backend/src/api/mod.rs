//! API module combining features from all three applications.
//! Provides REST endpoints for the coffee brewing backend.

mod beans;
pub mod catalogue;
mod grinders;
mod sessions;

use axum::{http::StatusCode, response::IntoResponse, routing::get, Json, Router};
use sqlx::PgPool;

use crate::{
    models::ErrorResponse,
    recipe::{all_methods, MethodRecipe},
    services::WriteError,
};

/// Application state shared across all routes.
///
/// This is the single shared state type for the whole crate. It is cheap to
/// clone because `PgPool` is internally reference counted.
#[derive(Clone)]
pub struct AppState {
    /// Shared database pool used by route handlers.
    pub pool: PgPool,
}

/// Create the main API router with all routes.
pub fn router(pool: PgPool) -> Router {
    let state = AppState { pool };

    Router::new()
        .nest("/beans", beans::router())
        .nest("/catalogue", catalogue::router(Default::default()))
        .nest("/grinders", grinders::router())
        .nest("/sessions", sessions::router())
        .route("/methods", get(list_methods))
        .with_state(state)
}

/// Serve the recipe table that [`crate::recipe::validate`] enforces.
async fn list_methods() -> Json<Vec<MethodRecipe>> {
    Json(all_methods())
}

/// Maps a bean/grinder [`WriteError`] to its HTTP response. This is the single
/// mapping site for those writes (mirroring `sessions::save_error_response`):
///
/// - `InvalidFields` -> `400` `{"error": "Validation failed", "details": [..]}`
/// - `Rule` -> `400` `{"error": "<rule message>"}`
/// - `Database` -> `500` `{"error": "<context>: <error>"}`
pub(super) fn write_error_response(err: WriteError, context: &str) -> axum::response::Response {
    match err {
        WriteError::InvalidFields(details) => (
            StatusCode::BAD_REQUEST,
            Json(ErrorResponse::with_details(
                "Validation failed".to_string(),
                vec![details],
            )),
        )
            .into_response(),
        WriteError::Rule(e) => (
            StatusCode::BAD_REQUEST,
            Json(ErrorResponse::new(e.to_string())),
        )
            .into_response(),
        WriteError::Database(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponse::new(format!("{context}: {e}"))),
        )
            .into_response(),
    }
}
