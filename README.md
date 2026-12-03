# pcbmotorgen

![Heavily In Progress](./imgs/in-progress-banner.svg)

A tool for generating multi-layer PCB stator layouts for linear coreless
motors.

Rather than drawing copper traces by hand, `pcbmotorgen` computes coil
geometry via extensible **routing patterns**, validates the motor force and
DFM (design-rule) constraints, and writes the complete track/arc/via layout to
an open KiCad 10 PCB file over the KiCad 10 IPC (protobuf over NNG) interface.

The user interface is a **Tauri + Svelte desktop app** (`pcbmotorgen` parent
crate) backed by four independently-buildable Rust sub-crates:
`pcbmotorgen-routing` (traces & generation), `pcbmotorgen-simulation` (all
physics), `pcbmotorgen-dfm` (design rules + DRC diagnostics, downstream of
routing), and `pcbmotorgen-export` (KiCad adapter + DXF exporter). The default
workflow runs without Python. Python routing plugins and the optional DC solver
worker require it.

---

## What it generates

Given mechanical and electrical parameters the tool produces:

- **Extensible coil geometry** — a selected _routing pattern_ (bundled
  `infinity-braid` by default, or a user-authored Rust `cdylib` / Python runner
  plugin) produces segments, arcs, and vias, each owning its `layer` and `net`.
- **DFM diagnostics downstream** — any routing is allowed in the generator;
  the `pcbmotorgen-dfm` crate applies the `DesignRules` sizing authority and
  runs overlap / via-pad DRC (`check_interference`) on the generated geometry
  afterwards, reporting violations as diagnostics (never altering geometry).
- **Multiphysics feedback** — magnetic B-field grid, Lorentz force sweep with
  ripple %, stackup, power budget, friction, and height stack, all computed in
  the simulation crate.
- **KiCad export** — the KiCad adapter consumes the generic geometry model and
  writes tracks/arcs/vias atomically (single undo step).

The result is sent directly to KiCad as one undoable commit via the IPC API.

---

## Requirements

- **KiCad 10.0+** — PCB editor open, IPC API enabled
- **Rust (stable, 1.80+)** — sub-crates + Tauri backend
- **Node.js 18+** — Svelte frontend
- macOS 12+ or Linux (Windows untested)

---

## Installation

```bash
git clone https://github.com/<your-handle>/pcbmotorgen.git
cd pcbmotorgen

# Desktop app (primary UI)
cd app/desktop
pnpm install
pnpm run tauri dev
```

---

## Frontend checks

Run the desktop frontend checks from `app/desktop` after installing its locked dependencies:

```bash
pnpm check       # Svelte and TypeScript diagnostics
pnpm test        # Frontend unit tests
pnpm build      # Production frontend build
```

`pnpm check` uses the project's pinned checker and TypeScript dependencies, not an external `npx` environment. These checks do not establish numerical qualification or native WKWebView acceptance.
The Playwright `desktop-tauri` project also runs in Chromium, using browser IPC mocks.

## Quick start

### 1. Enable the KiCad IPC API (one-time)

1. Open KiCad 10
2. **Preferences → Plugins → Enable IPC API**
3. Restart KiCad

### 2. Launch the desktop app

```bash
cd app/desktop
pnpm run tauri dev
```

Configure your motor in the UI, preview the magnetic field and force plots,
then click **Write to KiCad** when ready.

### Simulation controls and model scope

The bottom simulation dock stays open alongside the design, with **Move & power** selected first. Enter the move in millimetres, seconds and grams, check the inherited mass and friction, then choose **Calculate power**. The **min** and **max** links reset the start and end independently. One action prepares the winding analysis, builds the documented estimate and calculates the native move demand. Backplane or housing designs require an explicit analysis-only exclusion for this calculation. **Save report** writes a standalone HTML report; Markdown, time-series and reproducibility exports are under **Export data**. **Force** holds thrust over travel. Field visualization and field/loss settings live in the viewport and do not change the selected simulation tab. The restricted material-coupled DC analysis sits under **Advanced**.

File tabs support two resizable editor groups. Right-click a file tab and choose **Split right** to open another view of the same file. Drag tabs between groups, or onto the right half of a single editor to create the second group. A translucent rectangle previews the destination; cancelling a drag changes nothing. Views share the saved model and dirty state but keep independent cameras and simulation selections. Closing a view does not close the file while another view remains. File → Close file, Save and simulation menu actions target the focused group. DRC and calculation status sit in each drawing's editing toolbar.

Choose **Open driver calculator** in Force or Driver settings, or **Simulate → Driver calculator…** in the native menu, to open an independent calculator window. It starts with a snapshot of the active motor's winding analysis when available. **Import active motor** explicitly replaces the calculator inputs; subsequent source edits never update them automatically. Calculator edits never write back to the motor. Without a source, enter resistance and inductance manually. Reopening an already-open calculator focuses it without replacing its inputs.

At desktop widths, calculator inputs and suitability checks scroll independently below the header. Narrow windows stack them in one scrollable page.

In the driver calculator, **Save report** writes a standalone, printable HTML report and **Export JSON** saves the current inputs, driver limits, checks and source provenance in SI units. Both include hot phase resistance, winding and external series inductance, ideal thrust, and phase and line-to-line back-EMF amplitudes at the target speed. Force uses the entered force constant and phase-current amplitude; back-EMF uses the balanced-star convention. Missing constants remain unevaluated. Invalid or unsupported inputs export their validation errors rather than calculated results.

The **Back-EMF at target speed** assessment compares open-circuit line-to-line peak EMF and loaded voltage demand with the usable bus voltage. It shows signed voltage margins, line-to-line RMS EMF, a back-EMF-only speed ceiling and the voltage-limited speed at the target current. Enter a measured phase-to-neutral peak Ke in V·s/m to override the estimate Ke = ⅔ × Kf. For sinusoidal line-to-line RMS measurements, convert using Ke = √(2/3) × volts / speed in m/s. The loaded checks also need the electrical period. Reports include these inputs and results. These are motoring-voltage checks, not regeneration protection checks; braking and back-driving still require separate bus-clamp and supply-energy assessment.

The calculator uses constant hot phase resistance and synchronous inductance for balanced three-phase star screening: bus-voltage headroom, at-speed voltage when motor constants are supplied, RL PWM ripple, peak current, approximate phase RMS and an optional entered trace-ampacity limit. It is not a geometry or thermal solver. Delta and other phase counts are explicitly unsupported; frequency-dependent backplane/housing behavior, supply-current demand, regeneration and unentered inductor/driver losses are not inferred. The motor's saved drive assumptions remain separate inputs to move-power calculations.

**Run simulations** recalculates thrust over travel and the stack geometry used by the field view. **Auto-run on edits** can be turned off for manual operation. Force does not display an assumed friction breakdown or stack-height summary.
Imported copper needs phase mapping and confirmed coil ends. Editing inputs
clears old results; late responses cannot populate another design or tab.

The **3D fields and heat** view defaults to **Coil currents, routed estimate**.
Open **Field and loss settings** from the right-hand rail. Opening it selects
**Fields** in the simulation dock and switches Top-down to 3D, while keeping an existing Front or Left
view. Opening **Coil ends** selects Top-down so its picking controls are usable.
The routed estimate does not require a previously audited design. It calculates
the routed copper's Biot-Savart contribution from signed resistor-graph branch currents,
including arc chords and vias. Set the electrical angle and phase peak current;
**Sample active geometry** reruns the field calculation. Sorted phase nets use
`I_k = I_peak cos(theta - 2 pi k/N)`, positive from input to output. This is an
imposed winding-current snapshot, not a voltage-driven delta circuit solution.

This estimate omits external leads, terminal buses and return wiring. Its
softened filament core radius is half the actual trace width, not a solved
finite copper cross-section. It has no magnetic-material reaction or FEM
accuracy claim. Optional analytical magnet vectors are added in free space.
The separate **audited finite copper** source retains its exact geometry,
placement and finite-return requirements. Neither source silently substitutes
a magnet-only field when coil calculation fails.

**Thrust vs. position** is the general Lorentz-force sweep using the configured
commutation. **Audited DC force** is a different, restricted material-coupled
calculation at one fixed current and magnet offset. It is not a holding-force
curve over travel or a closed-loop holding-stiffness calculation. Copper loss
colors show cycle-average I²R in W/m, not predicted temperature.

All generated tracks and vias appear as **one undo step** — `Ctrl+Z` rolls
back the entire layout cleanly.
