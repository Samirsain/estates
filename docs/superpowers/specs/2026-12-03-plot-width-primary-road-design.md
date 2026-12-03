# Plot drawing: Width on the Primary Road (3 Dec 2026)

## Why
P-19 (PRITAM TOWN, 23' × 50', Road 30 ft on West) is drawn with its 50' side on the road.
`PlotShape` always puts Width on North/South and Length on East/West, whatever side the road
is on. Owner rule: **Width is the side on the Primary Road**, and the drawing must show it there.

## Rule
- **Primary Road** = the Plot's Road side with the widest Road width.
  Tie, or widths missing → a North/South road wins (today's drawing). No road → today's drawing.
- Primary Road on **East or West** → the drawing turns: Width runs along East and West,
  Length along North and South, and the shape's proportions follow (P-19 becomes 50' wide, 23' tall).
- Primary Road on North or South, or no road → unchanged.

## Labels
- Add / Edit Plot dialog: `Width ft` → `Width ft (Primary Road)`.
- Prepare Inventory row: Width box placeholder `Width` → `Width (Primary Road)`.
- Road-width boxes on the sides (`Width ft` placeholder for a Road side) stay as they are.

## Where
- `plotSides()` keeps each Road side's width as a number beside its label.
- `PlotShape` picks the Primary Road from those sides and turns the drawing when needed.
- Both callers (CRM Plot page, Public Portal sheet) already pass `plotSides(...)`, so both change.
- One runnable check for the pick (widest wins, tie → North/South, no road → none).

## Non-goals
- No new field, no migration. Saved Width, Length, area and PLC unchanged.
- Irregular Plot drawing (from its sides) untouched.

## Approaches
- **A — widest road is Primary (picked by owner).** No new data; corner Plots follow their wider road.
- B — a "Primary Road" dropdown on the Plot. Always exact, but one more field per Plot and a migration.
- C — corner Plots keep Width on North/South. Simplest, but a West + South corner can draw wrong.

## Known effect
Plots whose only road is on East or West will now draw turned. If staff ever typed Width as the
North–South measure on such a Plot, that Plot will look wrong until its Width/Length are swapped —
the owner rule is that Width means the Primary Road side.
