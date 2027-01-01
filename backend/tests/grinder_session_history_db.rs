//! DB-backed integration test for grinder soft-delete session history preservation (issue #165).
//!
//! THESE TESTS REQUIRE A LIVE POSTGRES and are therefore `#[ignore]`d so that
//! `cargo test` runs cleanly without a database. They are run against a real
//! Postgres as part of the DB integration suite. Run them with:
//!
//! ```sh
//! export DATABASE_URL=postgres://user:pass@localhost:5432/coffee
//! cargo test --test grinder_session_history_db -- --ignored --test-threads=1
//! ```
//!
//! PURPOSE: Pins the core invariant of issue #165. Before the fix, deleting a
//! grinder via ON DELETE CASCADE silently removed every brewing session that
//! referenced it - taking the bean inventory adjustment history with it. After
//! the fix the grinder is retired (is_active = false) rather than deleted, the
//! FK is RESTRICT, and the session and bean usage history remain intact.
//!
//! The test:
//! 1. Creates a grinder and a coffee bean with a known quantity.
//! 2. Logs a brew session against that grinder (which decrements the bean inventory).
//! 3. Retires the grinder (is_active = false) via the service soft-delete.
//! 4. Asserts the brewing_session row still exists (NOT cascade-deleted).
//! 5. Asserts the bean's remaining_grams reflects the decrement from step 2
//!    (inventory history intact).

use chrono::{Duration, Utc};
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use uuid::Uuid;

use coffee_brewer_backend::models::{BrewingMethod, CreateBrewingSessionRequest};
use coffee_brewer_backend::models::{CreateGrinderRequest, GrinderType};
use coffee_brewer_backend::services::grinders::GrinderService;
use coffee_brewer_backend::services::sessions::SessionService;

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

async fn insert_bean(pool: &PgPool, remaining_grams: Option<f32>) -> Uuid {
    let id = Uuid::new_v4();
    let roast = Utc::now().naive_utc().date() - Duration::days(5);
    let purchase = Utc::now().naive_utc().date() - Duration::days(3);
    sqlx::query(
        r#"INSERT INTO coffee_beans
           (id, name, origin, roast_date, purchase_date, remaining_grams, is_active)
           VALUES ($1, 'History Bean', 'Ethiopia', $2, $3, $4, true)"#,
    )
    .bind(id)
    .bind(roast)
    .bind(purchase)
    .bind(remaining_grams)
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
    // Even if already retired, remove the grinder row for cleanup.
    sqlx::query("DELETE FROM grinders WHERE id = $1")
        .bind(grinder_id)
        .execute(pool)
        .await
        .ok();
}

/// Retiring a grinder does NOT cascade-delete its historical brewing sessions
/// or the associated bean inventory adjustments (issue #165).
///
/// Before the fix this test fails because the grinder DELETE removes all
/// sessions (ON DELETE CASCADE). After the fix the grinder row is soft-deleted
/// (is_active = false), the FK is RESTRICT, and both the session row and the
/// bean's decremented inventory survive.
#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn retiring_grinder_preserves_session_and_bean_history() {
    let Some(pool) = pool().await else {
        return;
    };

    let grinder_service = GrinderService::new(&pool);
    let session_service = SessionService::new(&pool);

    // Step 1: create a grinder and a bean with a known quantity.
    let grinder = grinder_service
        .create_grinder(CreateGrinderRequest {
            brand: "History".to_string(),
            model: "C40".to_string(),
            grinder_type: GrinderType::BurrConical,
            min_setting: 0,
            max_setting: 40,
            clicks_per_number: 1,
            scale_type: None,
            description: None,
        })
        .await
        .expect("create grinder");

    let bean_id = insert_bean(&pool, Some(100.0)).await;

    // Step 2: log a brew session against that grinder (18 g decrement).
    let session = session_service
        .log_brew(CreateBrewingSessionRequest {
            bean_id,
            grinder_id: Some(grinder.id),
            brewing_method: BrewingMethod::Espresso,
            grind_setting: Some(12.0),
            water_temp_celsius: Some(93),
            brew_time_seconds: Some(30),
            coffee_grams: 18.0,
            water_grams: 36.0,
            tasting_notes: None,
            rating: None,
            feedback: None,
            suggestions: None,
            is_template: false,
            in_progress: false,
            brewed_by: None,
            second_rating: None,
        })
        .await
        .expect("log brew session");

    // Confirm the bean inventory was decremented.
    let grams_after_brew: Option<f32> =
        sqlx::query_scalar("SELECT remaining_grams FROM coffee_beans WHERE id = $1")
            .bind(bean_id)
            .fetch_one(&pool)
            .await
            .expect("read grams after brew");
    assert_eq!(
        grams_after_brew,
        Some(82.0),
        "brew must decrement bean inventory by the dose"
    );

    // Step 3: retire the grinder via soft-delete.
    let retired = grinder_service
        .delete_grinder(grinder.id)
        .await
        .expect("retire grinder");
    assert!(retired, "retire must report it affected the row");

    // Step 4: the session row must still exist after grinder retirement.
    let session_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM brewing_sessions WHERE id = $1")
            .bind(session.id)
            .fetch_one(&pool)
            .await
            .expect("count sessions");
    assert_eq!(
        session_count, 1,
        "retiring the grinder must NOT cascade-delete the session"
    );

    // Step 5: the bean inventory must still reflect the brew's decrement.
    let grams_after_retire: Option<f32> =
        sqlx::query_scalar("SELECT remaining_grams FROM coffee_beans WHERE id = $1")
            .bind(bean_id)
            .fetch_one(&pool)
            .await
            .expect("read grams after retire");
    assert_eq!(
        grams_after_retire,
        Some(82.0),
        "bean inventory must remain decremented after grinder retirement"
    );

    // Also confirm the grinder no longer appears in list/get queries (is_active filter).
    let fetched = grinder_service
        .get_grinder(grinder.id)
        .await
        .expect("get_grinder");
    assert!(
        fetched.is_none(),
        "retired grinder must not be returned by get_grinder"
    );

    cleanup(&pool, bean_id, grinder.id).await;
}

/// A second retirement of the same grinder (already is_active = false) reports
/// no row affected, mirroring the existing hard-delete semantic.
#[tokio::test]
#[ignore = "requires a live Postgres (DATABASE_URL); run with --ignored"]
async fn retiring_already_retired_grinder_reports_no_row() {
    let Some(pool) = pool().await else {
        return;
    };

    let grinder_service = GrinderService::new(&pool);

    let grinder = grinder_service
        .create_grinder(CreateGrinderRequest {
            brand: "DoubleRetire".to_string(),
            model: "C40".to_string(),
            grinder_type: GrinderType::BurrConical,
            min_setting: 0,
            max_setting: 40,
            clicks_per_number: 1,
            scale_type: None,
            description: None,
        })
        .await
        .expect("create grinder");

    let first = grinder_service
        .delete_grinder(grinder.id)
        .await
        .expect("first retire");
    assert!(first, "first retire affects the row");

    let second = grinder_service
        .delete_grinder(grinder.id)
        .await
        .expect("second retire");
    assert!(!second, "re-retiring affects no row");

    // Cleanup: the row is still present in the DB (soft-deleted), so delete it.
    sqlx::query("DELETE FROM grinders WHERE id = $1")
        .bind(grinder.id)
        .execute(&pool)
        .await
        .ok();
}
