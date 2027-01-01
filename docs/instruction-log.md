# Instruction log

This is the authoritative record of instructions and decisions for Sumpit
from 7 November 2026 onward. Add an entry for each request and subsequent
clarification, including requests from issues or conversations. Preserve the
original wording when practical; otherwise include an accurate summary and a
link to the source. Record the date, decisions, and links to the resulting work.
Append later changes rather than rewriting the original request, so superseded
decisions remain auditable. The latest explicit clarification governs when
instructions conflict.

This repository is public. Never commit credentials or private information;
redact them and link to an appropriately accessible source when available.
Older requests are not reconstructed here: consult their original issues,
pull requests, and commits. Record older instructions only when their source is
available; do not invent missing history.

## 2026-11-07 — Development practices

**Source:** User request and attached screenshot in this conversation.

**Request:** “Look at sumpit can make sure we follow these practices”

The screenshot asks for:

> Apply Kent Beck’s Canon TDD. And to keep in mind that you have to see the test
> fail the way you expect, then the code has to fix it, and not to forget to
> refactor. And, as in agile, tests verify features and behaviors, not code.
>
> Organize folders by feature, with no cycles (Robert C. Martin). Ideally,
> removing a feature means just deleting its folder.
>
> One commit per step. I used to do this to undo things when the AI got
> something wrong. (And now to audit.)
>
> And an instruction log, recording everything that has been asked for: the
> source of truth for everything.

**Implementation:** See [engineering practices](engineering-practices.md), the
[frontend dependency rules](../frontend/.dependency-cruiser.cjs), and the
[CI workflow](../.github/workflows/contract.yml), as well as the pull request
containing this entry.

## 2026-11-07 — ADR workflow

**Source:** User requests in this conversation.

**Requests:** “Should we document changes in adr under a docs adr? Is there any
good standards” and “Add this as a skill and somehow enforce it”.

**Implementation:** Use a reusable architecture-decision skill and the
[ADR workflow](adr/README.md), with a pull-request assessment checked in CI.
The first proposed decision records [feature-oriented modules and acyclic
dependencies](adr/0001-feature-modules-and-acyclic-dependencies.md).

## 2026-11-17 — Dependabot ADR assessment

**Source:** Independent review of this pull request.

**Finding:** Dependabot PRs generally do not include an `ADR:` line, so the ADR
workflow would fail them even when they do not modify architecture decisions.

**Decision:** Skip only the PR-body assessment for Dependabot PRs that make no
ADR changes. Preserve ADR path/numbering validation and require the normal
assessment whenever an ADR file changes.

**Implementation:** Updated the ADR workflow in this pull request.

## 2026-11-18 — Bean and grinder service validation

**Source:** [Issue #166](https://github.com/orriborri/sump-it/issues/166) and
[PR #208](https://github.com/orriborri/sump-it/pull/208).

**Request:** Enforce existing bean and grinder validation for all create and
update callers, not just HTTP callers. Preserve the API's validation status
codes and error messages; leave recipe and session validation unchanged.

**Implementation:** The services validate before database access using the
existing rules. HTTP adapters translate service errors into the existing
responses. Direct service tests cover invalid requests; database tests still
check the grinder constraints independently of the service.

**CI follow-up:** Addressed DeepSource documentation and test-style findings
without changing validation or weakening the test assertions.

## 2026-11-18 — Homelab deployment

**Request:** Run Sump-it in the homelab cluster.

**Implementation:** Build the current frontend and Rust API as separate
commit-tagged images in the existing public Sump-it package. Route browser
API requests under `/api` on the frontend origin. See
[ADR 0003](adr/0003-publish-frontend-and-backend-images.md).

## 2026-11-18 — Type-safe brewing method selection

**Source:** [Issue #169](https://github.com/orriborri/sump-it/issues/169) and
[PR #197](https://github.com/orriborri/sump-it/pull/197).

**Request:** Share one frontend brewing-method options list, restrict the form
field to a generated method or an unselected state, and remove the unchecked
cast in session request conversion. Leave backend recipe rules unchanged.

**Integration:** Resolve the stale branch against `main`, keeping its current
frontend dependencies, app shell, and unrelated documentation. Keep the
method metadata shared by brew selection and session history, and include it
in frontend coverage.

## 2026-11-18 — Brew layout Grid2 migration

**Source:** [Issue #174](https://github.com/orriborri/sump-it/issues/174) and
[PR #201](https://github.com/orriborri/sump-it/pull/201).

**Request:** Migrate brew equipment, parameters, and feedback to the current
Grid API without changing responsive breakpoints or the brewing workflow.

**Integration:** Keep the installed Material UI version and the lockfile from
`main`. Use `Grid2` sizing with the same column spans and breakpoints. Keep the
rating field's layout wrapper at the call site to address JSX nesting feedback.

## 2026-11-18 — Grinder soft-delete to protect session history

**Source:** [Issue #165](https://github.com/orriborri/sump-it/issues/165).

**Request:** Deleting a grinder cascade-deletes all historical brewing sessions
that referenced it, destroying bean inventory history along with them.

**Decision:** Retire grinders with a soft-delete (`is_active = false`) mirroring
the existing `coffee_beans` policy. The grinder row is preserved, so all
historical sessions and bean inventory adjustments remain intact. The FK on
`brewing_sessions.grinder_id` is changed from `ON DELETE CASCADE` to
`ON DELETE RESTRICT` as defense-in-depth, so a grinder with active sessions
can never be hard-deleted by accident.

**Implementation:**
- `backend/migrations/0004_grinder_soft_delete_restrict_fk.sql`: adds `is_active`
  column to `grinders` (default true), adds `idx_grinders_active` index, and
  replaces the CASCADE FK with RESTRICT.
- `backend/src/models/mod.rs`: adds `is_active: bool` field to `Grinder` struct.
- `backend/src/services/grinders.rs`: `delete_grinder` becomes a soft-delete
  (`UPDATE is_active = false`); `list_grinders` and `get_grinder` filter
  `WHERE is_active = true`.
- `frontend/lib/generated/Grinder.ts`: adds `isActive: boolean` to the
  generated TypeScript type.
- `backend/tests/grinder_session_history_db.rs`: DB integration test that pins
  the invariant: retiring a grinder does not cascade-delete its sessions.

**ADR:** none - this is a data-preservation fix, not an architecture decision.
The soft-delete pattern is already established by `coffee_beans`; applying it
to grinders is a consistent extension of existing policy.

## 2026-11-18 — Brew transaction grinder-range TOCTOU fix

**Source:** [Issue #168](https://github.com/orriborri/sump-it/issues/168).

**Request:** `log_brew` loaded the grinder BEFORE beginning the transaction.
A concurrent `UPDATE grinders SET max_setting = ...` arriving between the
pre-transaction grinder read and the session INSERT could produce a session
whose grind setting no longer satisfies the grinder's current range.

**Decision:** Begin the transaction FIRST, then lock both the bean and the
grinder `FOR UPDATE` INSIDE the same transaction before any validation. Lock
order is bean then grinder (consistent ordering prevents deadlocks). Validation
uses the row that is current and held at commit time, closing the TOCTOU window.

**Implementation:**
- `backend/src/services/sessions.rs`: `log_brew` now begins the transaction
  before any reads. After locking the bean `FOR UPDATE`, it locks the grinder
  `FOR UPDATE` inside the same transaction using the full column list (including
  `is_active`) to match `Grinder`'s `FromRow` mapping. The `is_active = true`
  filter enforces that retired grinders (issue #165) cannot back new brews.
  Validation, session build, sufficiency check, insert, and decrement follow in
  the same transaction. The private `get_grinder` helper (which was only called
  by `log_brew`) is removed; grinder HTTP GET routes use `GrinderService`. The
  doc comment describes the new locking policy referencing ticket #168.
- `backend/tests/session_grinder_toctou_db.rs`: new `#[ignore]`d DB integration
  test. Verifies that after narrowing a grinder's range from 10-30 to 10-20, a
  request with grind_setting=25 that previously succeeded now fails with
  `SaveError::Recipe`. Also verifies that a retired grinder cannot back a new
  brew (`SaveError::GrinderNotFound`).

**ADR:** none - this is a concurrency correctness fix within the existing
transactional pattern. No new architectural pattern is introduced.

## 2026-12-24 — Design review ideas

**Source:** User request in a coding session.

**Request:** Implement all 20 ideas from a design review of the brew, beans,
grinders and history pages.

**Clarifications and decisions:** The vertical stepper stays the default; brewing
in one sentence is an optional view. Overlapping ideas share one control. The
work builds on the grinder soft delete in
[PR #213](https://github.com/orriborri/sump-it/pull/213). See
[ADR 0004](adr/0004-serve-recipe-limits.md) and
[ADR 0005](adr/0005-brew-lifecycle.md).

## 2026-12-24 — Scan bean barcodes

**Source:** User request in a coding session.

**Request:** Add and select coffee beans by scanning EAN codes.

**Clarifications and decisions:** Each bean is one bag, so bags of the same
coffee share a barcode. Scanning on the brew page chooses the oldest open bag.
Scanning on the beans page fills in a new bag from the last one, or from Open
Food Facts, which the browser asks directly. Reading uses the browser's own
barcode detector; other browsers take the number typed.

## 2026-12-24 — Brew pre-ground coffee

**Source:** User request in a coding session.

**Request:** Make coffee from pre-ground beans.

**Clarifications and decisions:** Being pre-ground is a property of the bag. Its
brews have no grinder and no grind setting; brews of whole beans need both, and
the backend enforces it. Scanning marks ground coffee when Open Food Facts lists
it as such. The grind chart leaves these brews out.

**Follow-up:** Make the roast date optional, because ground supermarket coffee
usually shows only a best-before date. Without one, no freshness is shown.

## 2026-12-27 — More barcode catalogues

**Source:** User request in a coding session.

**Request:** Add more sources for scanned beans.

**Clarifications and decisions:** Crema.fi's public product search is asked
first, then UPCitemdb. Neither can be called from a browser, so the backend asks
them; they fill in what Open Food Facts leaves out. K-Ruoka and S-kaupat refuse
automated requests and are not used.

## 2026-11-xx — #220 fix(backend): prevent integer overflow in Pagination::from_offset; make fields private

**Source:** GitHub issue #220.
**Request:** Fix integer overflow in `Pagination::from_offset` when `offset = i32::MAX` and `limit = 1`. Make struct fields private; add `offset()` accessor alongside existing `page()` and `page_size()`.
**Changes:** `backend/src/pagination.rs` — fields privatised, `offset()` and `limit()` accessors added, page calculation cast to i64 to prevent overflow; five API/service files updated to use accessors.
**Verification:** `CARGO_HOME=/tmp/cargo-home cargo test --lib` — all 92 tests pass including `maximum_offset_with_minimum_limit_does_not_overflow`.

## 2026-11-xx — #218 ci: enforce cargo fmt --check in contract job

**Source:** GitHub issue #218.
**Request:** Add `cargo fmt --check` to the CI contract job so formatting regressions are caught automatically. The backend already passes on main.
**Changes:** `.github/workflows/contract.yml` — added `components: rustfmt` to stable toolchain install; added `Backend formatting` step running `cargo fmt --check` in the `contract` job.
**Verification:** `CARGO_HOME=/tmp/cargo-home cargo fmt --check` exits 0 in `backend/`. No product code changes.

## 2026-11-xx — #219 fix(frontend): validate error envelope shape at the REST client boundary

**Source:** GitHub issue #219.
**Request:** Replace the unsafe `as Partial<ErrorResponse>` cast in `apiFetch` with explicit runtime narrowing. Malformed error bodies (null, arrays, non-string error field, non-string-array details) fall back to the HTTP status message.
**Changes:** `frontend/lib/trpc/client.ts` — `as Partial<ErrorResponse>` replaced with `isPlainObject` narrowing; `ErrorResponse` import removed if unused. `frontend/lib/trpc/client.test.ts` — 9 new parameterised tests added.
**Verification:** `npx vitest run` — all tests pass including 9 new ones. `npx tsc --noEmit` and `npm run check:dependencies` clean.
