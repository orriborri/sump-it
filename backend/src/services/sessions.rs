//! Brewing-session service: the transactional save path for ticket #145.
//!
//! Follows the same runtime-sqlx pattern as `services/beans.rs` and
//! `services/grinders.rs` (connection via `PgPool`, `sqlx::query_as`, `anyhow`
//! results) so the crate builds without a live database. All pure brewing
//! logic lives in the library crate (`models`, `recipe`, `validation`) and is
//! unit tested there; this service owns only the SQL and the transaction
//! orchestration, which is exercised by the `#[ignore]`d DB integration tests
//! under `backend/tests/`. Those tests require a live Postgres named by
//! `DATABASE_URL`/`TEST_DATABASE_URL`; they are `#[ignore]`d so a plain
//! `cargo test` without a database stays green, and are run against a real
//! Postgres by `make coverage-backend` and the backend-coverage CI job.

use anyhow::{Context, Result};
use sqlx::PgPool;
use uuid::Uuid;

use crate::models::{
    apply_notes_to_session, BrewResultRequest, BrewingSession, CreateBrewingSessionRequest,
    Grinder, SessionFilter, SessionListItem,
};
use crate::recipe;
use crate::session_query::{self, QueryBind, SESSION_COLUMNS};
use crate::validation::{validate_rating, ValidationErrorType};

/// Why a save failed. The API layer maps each case to an HTTP status and an
/// `ErrorResponse`, so the variants carry everything the client needs.
#[derive(Debug)]
pub enum SaveError {
    /// The selected grinder does not exist, so the grind-setting range cannot
    /// be validated.
    GrinderNotFound,
    /// The selected bean does not exist (or is inactive).
    BeanNotFound,
    /// The session to duplicate does not exist.
    SessionNotFound,
    /// A per-method recipe rule (or the grind-vs-grinder range) was violated.
    Recipe(ValidationErrorType),
    /// The tracked bean does not have enough coffee for this brew. Carries the
    /// available and required grams so the message is actionable; the whole
    /// save is rolled back (never a silent clamp).
    InsufficientQuantity { available: f32, required: f32 },
    /// Any underlying database/transaction failure.
    Database(anyhow::Error),
}

/// Service for persisting brewing sessions.
pub struct SessionService<'a> {
    pool: &'a PgPool,
}

impl<'a> SessionService<'a> {
    pub fn new(pool: &'a PgPool) -> Self {
        Self { pool }
    }

    /// Logs a brew ATOMICALLY: the session insert and the bean-inventory
    /// decrement happen inside ONE transaction.
    ///
    /// LOCKING POLICY (ticket #168): lock order is bean then grinder. The
    /// grinder is locked `FOR UPDATE` INSIDE the transaction (after the bean)
    /// to close the TOCTOU window where a concurrent grinder-range update could
    /// invalidate a setting that was validated against a stale pre-transaction
    /// read. All validation uses the row that is current and locked at commit
    /// time.
    ///
    /// Steps, in order:
    /// 1. `BEGIN` a transaction (FIRST, before any reads).
    /// 2. `SELECT ... FOR UPDATE` the bean row to lock it (first lock in the
    ///    consistent lock order: bean, then grinder).
    /// 3. If the bean does not exist (or is inactive), roll back and return
    ///    `BeanNotFound`.
    /// 4. `SELECT ... FOR UPDATE` the grinder row INSIDE the same transaction
    ///    (second lock). Only active grinders (`is_active = true`) can back new
    ///    brews; a retired grinder returns `GrinderNotFound`.
    /// 5. Route the request through `recipe::validate` using the LOCKED grinder
    ///    row, so validation sees the range that is current at commit time.
    /// 6. Build the persistable session and attach the free-text notes.
    /// 7. If the bean tracks quantity (`remaining_grams IS NOT NULL`) and has
    ///    less than the required dose, roll back and fail with the available and
    ///    required grams. Untracked beans (`NULL`) never block.
    /// 8. Insert the session.
    /// 9. Decrement `remaining_grams` by the coffee dose (only when tracked);
    ///    no `GREATEST(0, ...)` clamp, because step 7 already guaranteed
    ///    sufficiency.
    /// 10. `COMMIT`. Any failure after `BEGIN` rolls the whole thing back.
    pub async fn log_brew(
        &self,
        request: CreateBrewingSessionRequest,
    ) -> std::result::Result<BrewingSession, SaveError> {
        if let Some(rating) = request.second_rating {
            validate_rating(rating).map_err(SaveError::Recipe)?;
        }

        // Capture ids before the mutable borrow on tx.
        let bean_id = request.bean_id;
        let grinder_id = request.grinder_id;

        // (1) Begin the transaction FIRST so every read and lock below is
        // covered by the same atomic scope.
        let mut tx = begin_tx(self.pool).await?;

        // (2) Lock the bean row for the life of the transaction. A missing row
        // means the bean does not exist (or is inactive); roll back.
        let bean: Option<(Option<f32>, bool)> = sqlx::query_as(
            r#"SELECT remaining_grams, pre_ground FROM coffee_beans
               WHERE id = $1 AND is_active = true
               FOR UPDATE"#,
        )
        .bind(bean_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| db_error(e, "Failed to lock bean row"))?;

        // (3) Bean existence check.
        let (remaining, pre_ground) = match bean {
            Some(bean) => bean,
            None => {
                // Explicit rollback; dropping `tx` would also roll back, but
                // being explicit documents the intent.
                let _ = tx.rollback().await;
                return Err(SaveError::BeanNotFound);
            }
        };

        // (4) Lock the grinder row INSIDE the same transaction. Using the same
        // column list as `get_grinder` to satisfy `Grinder`'s `FromRow` mapping.
        // The `is_active = true` filter ensures retired grinders (issue #165)
        // cannot back new brews.
        // Coffee that was bought ground has no grinder to lock.
        if pre_ground == grinder_id.is_some() {
            let _ = tx.rollback().await;
            let message = if pre_ground {
                "This coffee is already ground, so it takes no grinder"
            } else {
                "Choose a grinder and a grind setting"
            };
            return Err(SaveError::Recipe(ValidationErrorType::Validation(
                message.to_string(),
            )));
        }
        let grinder = sqlx::query_as::<_, Grinder>(
            r#"SELECT
                   id, brand, model, grinder_type,
                   min_setting, max_setting, clicks_per_number, scale_type, description,
                   is_active, created_at, updated_at
               FROM grinders
               WHERE id = $1 AND is_active = true
               FOR UPDATE"#,
        )
        .bind(grinder_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| db_error(e, "Failed to lock grinder row"))?;

        if grinder_id.is_some() && grinder.is_none() {
            let _ = tx.rollback().await;
            return Err(SaveError::GrinderNotFound);
        }

        // (5) Validate through the recipe module (per-method + grinder range)
        // using the LOCKED grinder row, then build the session and attach notes.
        let validated = recipe::validate(request.to_brew_params(), grinder.as_ref())
            .map_err(SaveError::Recipe)?;
        let coffee_required = validated.params().coffee_grams;

        // (6) Build the session and attach free-text notes/feedback/suggestions.
        let session = validated.into_session(Uuid::new_v4(), chrono::Utc::now());
        let session = apply_notes_to_session(session, &request);

        // (7) Sufficiency check. Untracked beans (NULL) never block; tracked
        // beans must have at least the required dose or the WHOLE save fails.
        if let Some(available) = remaining {
            if available < coffee_required {
                let _ = tx.rollback().await;
                return Err(SaveError::InsufficientQuantity {
                    available,
                    required: coffee_required,
                });
            }
        }

        // (8) Insert the session inside the transaction. `coffee_ratio` is a
        // GENERATED column, so it is not written here.
        let insert = format!(
            "INSERT INTO brewing_sessions (
                id, bean_id, grinder_id, brewing_method, grind_setting,
                water_temp_celsius, brew_time_seconds, coffee_grams, water_grams,
                rating, tasting_notes, feedback, suggestions, is_template,
                in_progress, brewed_by, second_rating, created_at, updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
            RETURNING {SESSION_COLUMNS}"
        );
        let inserted = sqlx::query_as::<_, BrewingSession>(&insert)
            .bind(session.id)
            .bind(session.bean_id)
            .bind(session.grinder_id)
            .bind(&session.brewing_method)
            .bind(session.grind_setting)
            .bind(session.water_temp_celsius)
            .bind(session.brew_time_seconds)
            .bind(session.coffee_grams)
            .bind(session.water_grams)
            .bind(session.rating)
            .bind(&session.tasting_notes)
            .bind(&session.feedback)
            .bind(&session.suggestions)
            .bind(session.is_template)
            .bind(session.in_progress)
            .bind(&session.brewed_by)
            .bind(session.second_rating)
            .bind(session.created_at)
            .bind(session.updated_at)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| db_error(e, "Failed to insert session"))?;

        // (9) Decrement the tracked inventory. No GREATEST clamp: step (7)
        // proved there is enough, so an exact subtraction is correct and a
        // negative result would indicate a logic error rather than be hidden.
        if remaining.is_some() {
            sqlx::query(
                r#"UPDATE coffee_beans
                   SET remaining_grams = remaining_grams - $2,
                       updated_at = $3
                   WHERE id = $1"#,
            )
            .bind(session.bean_id)
            .bind(coffee_required)
            .bind(chrono::Utc::now())
            .execute(&mut *tx)
            .await
            .map_err(|e| db_error(e, "Failed to decrement bean quantity"))?;
        }

        // (10) Commit: the session and the decrement land together or not at all.
        tx.commit()
            .await
            .map_err(|e| db_error(e, "Failed to commit transaction"))?;

        Ok(inserted)
    }

    /// Loads a single brewing session by id.
    pub async fn get_session(&self, id: Uuid) -> Result<Option<BrewingSession>> {
        let select = format!("SELECT {SESSION_COLUMNS} FROM brewing_sessions WHERE id = $1");
        let session = sqlx::query_as::<_, BrewingSession>(&select)
            .bind(id)
            .fetch_optional(self.pool)
            .await
            .context("Failed to fetch session")?;

        Ok(session)
    }

    /// Records the result of a brew and closes it if it was in progress.
    ///
    /// The recipe and the bean inventory were settled when the brew was logged,
    /// so this never touches either.
    pub async fn record_result(
        &self,
        id: Uuid,
        result: BrewResultRequest,
    ) -> std::result::Result<BrewingSession, SaveError> {
        let session = self
            .get_session(id)
            .await
            .map_err(SaveError::Database)?
            .ok_or(SaveError::SessionNotFound)?;
        recipe::validate_result(&session.brewing_method, &result).map_err(SaveError::Recipe)?;

        let update = format!(
            "UPDATE brewing_sessions
             SET water_temp_celsius = $2, brew_time_seconds = $3, rating = $4,
                 second_rating = $5, tasting_notes = $6, feedback = $7,
                 suggestions = $8, in_progress = false, updated_at = $9
             WHERE id = $1
             RETURNING {SESSION_COLUMNS}"
        );
        sqlx::query_as::<_, BrewingSession>(&update)
            .bind(id)
            .bind(result.water_temp_celsius)
            .bind(result.brew_time_seconds)
            .bind(result.rating)
            .bind(result.second_rating)
            .bind(result.tasting_notes)
            .bind(result.feedback)
            .bind(result.suggestions)
            .bind(chrono::Utc::now())
            .fetch_optional(self.pool)
            .await
            .map_err(|e| db_error(e, "Failed to record brew result"))?
            .ok_or(SaveError::SessionNotFound)
    }

    /// Deletes a brew and returns its coffee to the bean, atomically.
    ///
    /// Used to undo a save and to discard a brew in progress. Deleting the row
    /// first makes a repeated call find nothing, so the grams are returned once.
    pub async fn delete(&self, id: Uuid) -> std::result::Result<(), SaveError> {
        let mut tx = begin_tx(self.pool).await?;
        let (bean_id, coffee_grams): (Uuid, f32) = sqlx::query_as(
            "DELETE FROM brewing_sessions WHERE id = $1 RETURNING bean_id, coffee_grams",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| db_error(e, "Failed to delete session"))?
        .ok_or(SaveError::SessionNotFound)?;

        // Untracked beans hold NULL, and NULL plus the dose stays NULL.
        sqlx::query(
            "UPDATE coffee_beans
             SET remaining_grams = remaining_grams + $2, updated_at = $3
             WHERE id = $1",
        )
        .bind(bean_id)
        .bind(coffee_grams)
        .bind(chrono::Utc::now())
        .execute(&mut *tx)
        .await
        .map_err(|e| db_error(e, "Failed to return coffee to the bean"))?;

        tx.commit()
            .await
            .map_err(|e| db_error(e, "Failed to commit transaction"))
    }

    /// Duplicates an existing session (ticket #146).
    ///
    /// The duplicate re-brews the SAME recipe, so it goes through the EXACT
    /// same path as a brand new brew: load the original, build a
    /// [`CreateBrewingSessionRequest`] from its PARAMETERS ONLY (dropping
    /// rating, tasting notes, feedback, suggestions and the template flag via
    /// [`BrewingSession::to_duplicate_request`]), then hand it to
    /// [`Self::log_brew`]. That means duplicating also runs `recipe::validate`
    /// and the transactional inventory decrement, and can fail with
    /// [`SaveError::InsufficientQuantity`] exactly like a new brew. The
    /// original row is never copy-inserted directly.
    pub async fn duplicate(&self, id: Uuid) -> std::result::Result<BrewingSession, SaveError> {
        let original = self
            .get_session(id)
            .await
            .map_err(SaveError::Database)?
            .ok_or(SaveError::SessionNotFound)?;

        let request = original.to_duplicate_request();
        self.log_brew(request).await
    }

    /// Lists brewing sessions newest-first with paging, applying the given
    /// filters and optional case-insensitive text search (ticket #146).
    ///
    /// The SQL text, placeholder numbering and pagination clamping are built by
    /// the pure [`crate::session_query`] helpers (unit tested without a DB);
    /// this method only binds the parameters and runs the queries. Every user
    /// value travels as a bound parameter, so there is no SQL injection
    /// surface. Returns the page of sessions plus the TOTAL match count.
    pub async fn list_filtered(
        &self,
        filter: &SessionFilter,
        search: Option<&str>,
    ) -> Result<(Vec<SessionListItem>, i64)> {
        // The COUNT(*) is read through `query_as` into a one-column tuple so it
        // shares the single `bind_all` binder with the list query below (rather
        // than a second, near-identical `query_scalar` binder whose extra bind
        // arms the count query - which never carries limit/offset - could never
        // exercise).
        let count_query = session_query::count_sessions_sql(filter, search);
        let count_builder = sqlx::query_as::<_, (i64,)>(&count_query.sql);
        let count_builder = bind_all(count_builder, &count_query.binds);
        let (total,) = count_builder
            .fetch_one(self.pool)
            .await
            .context("Failed to count filtered sessions")?;

        let list_query = session_query::list_sessions_sql(filter, search);
        let list_builder = sqlx::query_as::<_, SessionListItem>(&list_query.sql);
        let list_builder = bind_all(list_builder, &list_query.binds);
        let sessions = list_builder
            .fetch_all(self.pool)
            .await
            .context("Failed to fetch filtered sessions")?;

        Ok((sessions, total))
    }
}

/// Wraps a sqlx error as [`SaveError::Database`] with a human-readable context.
///
/// Shared by the transactional save path so every DB failure is mapped the same
/// way. The reachable call sites (bean lock, session insert, inventory
/// decrement, commit) are exercised by the DB integration tests.
fn db_error(e: sqlx::Error, context: &'static str) -> SaveError {
    SaveError::Database(anyhow::Error::new(e).context(context))
}

// coverage: defensive wiring - opening a transaction only fails if the pool /
// connection is already dead (process/infra failure), which cannot be provoked
// by construction once we hold a live pool. Excluded per docs/coverage.md
// (defensive, genuinely-unreachable branch). The happy path returns the tx.
#[cfg_attr(coverage_nightly, coverage(off))]
async fn begin_tx(
    pool: &PgPool,
) -> std::result::Result<sqlx::Transaction<'_, sqlx::Postgres>, SaveError> {
    pool.begin()
        .await
        .map_err(|e| db_error(e, "Failed to begin transaction"))
}

/// Binds every [`QueryBind`], in order, to a `query_as` builder.
///
/// `QueryBind` keeps each value typed, so the driver encodes it as a real bind
/// parameter (no string interpolation). The match is exhaustive over the enum,
/// so adding a new bind kind forces an update here.
fn bind_all<'q, O>(
    query: sqlx::query::QueryAs<'q, sqlx::Postgres, O, sqlx::postgres::PgArguments>,
    binds: &'q [QueryBind],
) -> sqlx::query::QueryAs<'q, sqlx::Postgres, O, sqlx::postgres::PgArguments> {
    let mut query = query;
    for bind in binds {
        query = match bind {
            QueryBind::Text(value) => query.bind(value),
            QueryBind::Date(value) => query.bind(value),
            QueryBind::Grinder(value) => query.bind(value),
            QueryBind::Method(value) => query.bind(value),
            QueryBind::Float(value) => query.bind(value),
            QueryBind::Pattern(value) => query.bind(value),
            QueryBind::Id(value) => query.bind(value),
            QueryBind::Instant(value) => query.bind(value),
            QueryBind::Flag(value) => query.bind(value),
            QueryBind::Int(value) => query.bind(value),
        };
    }
    query
}
