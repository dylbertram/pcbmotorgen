# Correct results, faster editing, shared UI components

## Why
The board check can say "clear" when there is a short, the default design cannot
be exported or used in Move & power, and some force numbers are wrong. Moving
the mover slider redraws all copper. The UI is busy and misaligned because each
panel styles its own controls.

## Goals
- A "clear" board check means every trace, arc and spline was checked.
- The default design passes its own rules, exports, and runs in Move & power.
- Force results use the winding's real alignment and currents a star can carry.
- Slider and import work do not repeat calculations that have not changed.
- One set of controls in `app/desktop/src/lib/components/ui`.

## Not goals
- No separate UI package, no new visual theme, no file format change.
- No loosening of design rules to make a design pass.
- Safety and model-limit warnings stay visible.

## Approaches considered for the components
- **A. Expand `components/ui` (chosen).** Eight components already live there;
  panels move over one at a time.
- B. Separate package. Extra setup that only pays off with a second app.
- C. shadcn-svelte. Quick start, but needs restyling and changes the look more.

## Stage 1: results
1. Board check: compare nearby copper with a sorted sweep instead of a pair
   limit; include arcs and splines; do not report the declared star junction.
2. Default via spacing: keep the rules and change the default design.
3. Move & power: raise the node and filament limits, with accurate messages.
4. Max thrust: always align to the winding, at points relative to the sweep.
   Every three-phase star uses balanced 120 degree currents.
5. Travel limits: the physical array edges meet the copper edges, the same
   limits the force sweep uses.
6. Plugins: atomic list writes, refuse to overwrite a damaged list, no shared
   file names, correct unload order.
7. Smaller fixes: arc bounds, DXF layer cap, project save flush, KiCad commit
   always closed.

Item 4 changes numbers in existing projects: most rise, stars with "Reference
terminations" fall.

## Stage 2: speed
- Do not rebuild copper meshes when only the mover position changes.
- Do not cancel a running coil field job when the mover moves.
- Index vias and pads by position in the import check and copper mesh.

## Stage 3: components
Row grammar: one label column, one control column, unit always after the
control in a fixed slot. Compact controls are 28 px high; no text under 11 px;
one visible focus ring.

Shared parts: Button, IconButton, Select, Checkbox, Field (label, help, control,
unit), TextInput, Dialog, Tabs, PanelHeader, Notice, Disclosure, Stat. Existing
NumberField, HelpTag, Slider, ScrollArea, Separator and StatusBanner stay.
Panels move in this order: design panels, simulation, dialogs, preview, sensor.
Accessible names and roles used by the browser tests stay the same.

## Checks
Each fix starts with a failing test. After each stage: Rust tests, type check,
unit tests, and browser tests at both window sizes.
