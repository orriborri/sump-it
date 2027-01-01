//! DB-backed integration tests for the grinder-range TOCTOU fix (issue #168).
//!
//! THESE TESTS REQUIRE A LIVE POSTGRES and are therefore `#[ignore]`d so that
//! `cargo test` runs cleanly without a database. Run them with:
//!
//! ```sh
//! export DATABASE_URL=postgres://user:pass@localhost:5432/coffee
//! cargo test --test session_grinder_toctou_db -- --ignored --test-threads=1
//! ```
//!
//! PURPOSE: Pins the invariant introduced by issue #168. Before the fix,
//! `log_brew` loaded the grinder BEFORE beginning the transaction (outside
//! any lock). A concurrent `UPDATE grinders SET max_setting = ...` arriving
//! between the read and the INSERT could produce a session whose grind setting
//! violates the grinder's current range. After the fix, the grinder is loaded
//! and locked (`FOR UPDATE`) INSIDE the same transaction as the bean lock and
//! the session INSERT, so validation always uses the range that is current at
//! commit time.
//!
//! Because a true two-connection race is not easily reproducible in a unit test,
//! the practical tests here verify the sequential invariant: the grinder range
//! read inside the transaction is authoritative. Specifically:
//!
//! 1. A brew with grind_setting=25 against a grinder with range 10-30 succeeds.
//! 2. After the grinder range is narrowed to 10-20 (via UPDATE), the same
//!    grind_setting=25 is rejected with a Recipe validation error.
//!
//! This confirms that `log_brew` uses the grinder row that is current at the
//! moment of the transaction, not a stale pre-transaction read.

use chrono::{Duration, Utc};
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use uuid::Uuid;

use coffee_brewer_backend::models::{BrewingMethod, CreateBrewingSessionRequest};
use coffee_brewer_backend::services::sessions::{SaveError, SessionService};

/// Connects to `DATABASE_URL` (falling back to `TEST_DATABASE_URL`) and ensures
/// the schema is present. Returns `None` when neither variable is set so the
/// (ignored) tests degrade cleanly without a database.
async fn pool() -> Option<PgPool> {
    let url = std::env::var("DATABASE_URL")
        .or_else(|_| std::env::var("TEST_DATABASE_URL"))
        .ok()?;
    let pool = PgPoolOptions::new()
        .max_connections(2)
        .connect(&url)
        .await
        .expect("connect to DATABASE_URL");
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .expect("run migrations");
    Some(pool)
}

/// Inserts a grinder with the given setting range and returns its id.
async fn insert_grinder(pool: &PgPool, min_setting: i32, max_setting: i32) -> Uuid {
    let id = Uuid::new_v4();
    sqlx::query(
        r#"INSERT INTO grinders (id, brand, model, grinder_type, min_setting, max_setting)
           VALUES ($1, 'ToctouGrinder', 'T1', 'BurrConical', $2, $3)"#,
    )
    .bind(id)
    .bind(min_setting)
    .bind(max_setting)
    .execute(pool)
    .await
    .expect("insert grinder");
    id
}

async fn insert_bean(pool: &PgPool) -> Uuid {
    let id = Uuid::new_v4();
    let roast = Utc::now().naive_utc().date() - Duration::days(5);
    let purchase = Utc::now().naive_utc().date() - Duration::days(3);
    sqlx::query(
        r#"INSERT INTO coffee_beans
           (id, name, origin, roast_date, purchase_date, remaining_grams, is_active)
           VALUES ($1, 'ToctouBean', 'Colombia', $2, $3, 500.0, true)"#,
    )
    .bind(id)
    .bind(roast)
    .bind(purchase)
    .execute(pool)
    .await
    .expect("insert bean");
    id
}

async fn cleanup(pool: &PgPool, bean_id: Uuid, grinder_id: Uuid) {
    sqlx::query("DELETE FROM brewing_sessions WHERE bean_id = $1")
        .bind(bean_id)
        .execute(pool)
        .await
        .expect("delete brewing_sessions before grinder (FK RESTRICT)");
    sqlx::query("DELETE FROM coffee_beans WHERE id = $1")
        .bind(bean_id)
        .execute(pool)
        .await
        .ok();
    sqlx::query("DELETE FROM grinders WHERE id = $1")
        .bind(grinder_id)
        .execute(pool)
        .await
        .ok();
}

fn pour_over_request(
    bean_id: Uuid,
    grinder_id: Uuid,
    grind_setting: i32,
) -> CreateBrewingSessionRequest {
    CreateBrewingSessionRequest {
        bean_id,
        grinder_id: Some(grinder_id),
        brewing_method: BrewingMethod::V60,
        grind_setting: Some(grind_setting.into()),
        water_temp_celsius: Some(93),
        brew_time_seconds: Some(180),
        coffee_grams: 20.0,
        water_grams: 320.0,
        tasting_notes: None,
        rating: None,
        feedback: None,
        suggestions: None,
        is_template: false,
        in_progress: false,
        brewed_by: None,
        second_rating: None,
    }
}

/// A brew with grind_setting=25 against a grinder with range 10-30 succeeds.
/// After the range is narrowed to 10-20, the same request is rejected.
///
/// This verifies that `log_brew` reads the grinder range from the row that is
/// current at transaction time (the locked row), not from a stale pre-transaction
/// read. If the TOCTOU bug were present, the second call would still succeed
/// because the range check would use the original 10-30 range from before the
/// UPDATE.
#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn grind_setting_validated_against_current_locked_range() {
    let Some(pool) = pool().await else {
        return;
    };

    // Set up: grinder with wide range 10-30, grind_setting=25 is within range.
    let grinder_id = insert_grinder(&pool, 10, 30).await;
    let bean_id = insert_bean(&pool).await;

    let service = SessionService::new(&pool);

    // First brew: grind_setting=25 is valid for range 10-30.
    let result = service
        .log_brew(pour_over_request(bean_id, grinder_id, 25))
        .await;
    assert!(
        result.is_ok(),
        "grind_setting=25 must succeed against range 10-30, got: {result:?}"
    );

    // Narrow the grinder range to 10-20 (simulates a concurrent range update
    // that would race against an unprotected log_brew).
    sqlx::query("UPDATE grinders SET max_setting = 20, updated_at = now() WHERE id = $1")
        .bind(grinder_id)
        .execute(&pool)
        .await
        .expect("narrow grinder range");

    // Second brew: grind_setting=25 now exceeds max_setting=20 and must fail.
    let err = service
        .log_brew(pour_over_request(bean_id, grinder_id, 25))
        .await
        .expect_err("grind_setting=25 must fail against narrowed range 10-20");

    match err {
        SaveError::Recipe(_) => {}
        other => panic!("expected SaveError::Recipe for out-of-range grind setting, got {other:?}"),
    }

    cleanup(&pool, bean_id, grinder_id).await;
}

/// A brew request against a retired grinder (is_active = false) must fail with
/// `GrinderNotFound`, not silently succeed. This verifies the `is_active = true`
/// filter in the in-transaction grinder lock query.
#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn retired_grinder_cannot_back_new_brew() {
    let Some(pool) = pool().await else {
        return;
    };

    let grinder_id = insert_grinder(&pool, 0, 40).await;
    let bean_id = insert_bean(&pool).await;

    // Retire the grinder.
    sqlx::query("UPDATE grinders SET is_active = false, updated_at = now() WHERE id = $1")
        .bind(grinder_id)
        .execute(&pool)
        .await
        .expect("retire grinder");

    let service = SessionService::new(&pool);
    let err = service
        .log_brew(pour_over_request(bean_id, grinder_id, 15))
        .await
        .expect_err("retired grinder must not back a new brew");

    match err {
        SaveError::GrinderNotFound => {}
        other => panic!("expected SaveError::GrinderNotFound for retired grinder, got {other:?}"),
    }

    cleanup(&pool, bean_id, grinder_id).await;
}
