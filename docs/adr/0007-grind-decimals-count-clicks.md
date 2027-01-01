# 0007: Grind decimals count clicks

- Status: Accepted
- Date: 2027-01-01
- Related: [Instruction log](../instruction-log.md), 2027-01-01 "Clicks between grind numbers, and taste hints"

## Context

Grind settings were whole numbers. Some dials also click between their numbers:
a Fellow Ode goes from 1 to 11 with three clicks per number.

## Options considered

- Store a count of clicks as a whole number. No change to the sessions table,
  but every screen needs the grinder to show a setting, and history does not
  load it.
- Store the true fraction (4, 4.33, 4.67). To scale, but hard to read and type.
- Store the number with the clicks past it as the decimal (4, 4.1, 4.2, 5).

## Decision

Use the decimal as a count of clicks. A setting then reads the same everywhere
without its grinder, and existing whole settings stay valid. Each grinder has
`clicks_per_number`, from 1 to 10, so one decimal is always enough.

## Consequences

Settings sort correctly but are not to scale, so the grind chart spaces them
evenly. Arithmetic on a setting must go through `turnDial`. Lowering a grinder's
clicks leaves past brews with settings it no longer has.

## Verification

`recipe::validate` rejects settings between clicks, and the `turnDial` tests
visit all 31 positions of the Ode.
