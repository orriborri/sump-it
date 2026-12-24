# 0004: Serve the recipe limits to clients

- Status: Proposed
- Date: 2026-12-24
- Related: [Instruction log](../instruction-log.md), 2026-12-24 design review

## Context

Per-method limits live only in `recipe::rules_for`. The brew form could not see them, so its defaults produced Espresso, Moka and Cold Brew recipes that were rejected at the last step.

## Options considered

- Copy the limits into TypeScript. Simple, but the two tables can drift.
- Generate a TypeScript constant from Rust. Avoids drift in the repository, but not between a deployed frontend and backend.
- Serve the table from the backend. One extra request when a brew page loads.

## Decision

`GET /methods` returns every method with the limits that `recipe::validate` enforces and a suggested starting dose. The frontend uses them for hints, defaults and gating. The backend still validates every write.

## Consequences

Changing a limit stays a one-line edit. If the table cannot be loaded, the brew page falls back to checking on save, as it did before.

## Verification

A router test reads the table over HTTP, and a unit test checks that every suggested dose satisfies its own limits.
