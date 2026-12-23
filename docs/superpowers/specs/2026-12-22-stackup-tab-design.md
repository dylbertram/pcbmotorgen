# Stackup tab: only the stack

## Why
The tab mixes building the stack, about 20 result numbers and two on-demand
studies. With a backplane and housing, most of it is not settings.

## Goals
- One compact row per part, top to bottom, under the drawing.
- Rare settings (permeability, saturation, order, removal) behind one button per layer.
- Results, housing motion and the periodic reference in the dock's Advanced tab.
- A saturated part still shows a one-line warning in Stackup, with a link to the results.

## Not goals
- No change to calculations, limits, file format or the wording of model limits.

## Approaches
- **A. Only the stack stays (chosen).** The tab does one job.
- B. Keep everything, collapsed. Less work, but still three jobs in one tab.
- C. Split into PCB and Backplane panels. One more side icon, no view of the whole stack.

## Decisions left to the builder
- Housing is one menu with "Off" first. An empty stack is saved as no backplane.
- The individual-layer list opens by itself when a design uses it. Its errors show even when closed.
- In Advanced, the backplane section comes first and only appears when there is a backplane or housing.
