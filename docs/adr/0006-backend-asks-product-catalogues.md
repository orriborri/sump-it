# 0006: The backend asks product catalogues

- Status: Proposed
- Date: 2026-12-27
- Related: [Instruction log](../instruction-log.md), 2026-12-27 more barcode catalogues

## Context

Open Food Facts, which the browser asks directly, has no name or weight for many Finnish and small-roaster coffees. Other catalogues know them but do not allow calls from another site's page.

## Options considered

- Crema.fi's public product search. Exact EANs, weight and grind; no key; only what the shop sells.
- UPCitemdb. Broad, no key, 100 lookups a day; titles come from marketplaces and can be wrong.
- K-Ruoka and S-kaupat. Both refuse automated requests.

## Decision

`GET /catalogue/:barcode` asks Crema.fi, then UPCitemdb. The browser asks it alongside Open Food Facts and uses it to fill gaps. This adds `reqwest` to the backend.

## Consequences

The backend now makes outbound HTTPS requests, sending only the barcode. A failed catalogue is skipped after at most four seconds, and the details can always be typed.

## Verification

`backend/tests/catalogue.rs` runs the lookup against a fake catalogue server.
