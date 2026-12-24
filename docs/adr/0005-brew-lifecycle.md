# 0005: Store brews in progress as sessions

- Status: Proposed
- Date: 2026-12-24
- Related: [ADR 0004](0004-serve-recipe-limits.md), [Instruction log](../instruction-log.md), 2026-12-24 design review

## Context

A brew existed only in the browser until it was rated and saved. A reload lost it, it could not be rated after tasting, a mistaken save could not be undone, and no other screen could show it.

## Options considered

- Keep a draft in browser storage. Survives a reload, but only on one device.
- Add a separate drafts table and endpoint. Duplicates the session's fields and validation.
- Save the session when the water goes on, marked as in progress.

## Decision

`brewing_sessions.in_progress` marks a started brew. `POST /sessions` validates it and takes the coffee from the bean as before. `PUT /sessions/:id/result` records time, temperature, ratings and notes and closes it, and can be repeated to rate later. `DELETE /sessions/:id` removes a brew and returns its coffee in one transaction. `brewed_by` and `second_rating` are plain fields; there are no accounts. Undo after saving reopens the same brew rather than deleting it, so a mistaken tap loses nothing.

## Consequences

Resume, undo, late rating and the kitchen board share one record. Starting a brew needs the network. An abandoned brew stays in history until it is finished or discarded. Deleting a brew adds its dose to the bean's current amount, even if that amount was edited by hand since.

## Verification

`backend/tests/brew_lifecycle_db.rs` drives each step through the router, including a repeated delete and database failures.
