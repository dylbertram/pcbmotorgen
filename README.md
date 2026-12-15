# pcbmotorgen

Design multilayer PCB stators for coreless linear motors. Choose a winding
pattern, preview the copper and magnet travel, then estimate thrust and power
before exporting the layout to DXF or KiCad 10.

![Motor workspace with winding settings, a top-down preview and move inputs](imgs/workspace.png)

*Browser preview with example geometry. The desktop app runs the Rust solvers.*

## Install

Choose the file for your computer from [GitHub Releases](https://github.com/dylbertram/pcbmotorgen/releases).
The first release is **0.1.0**.

| Platform | Download | Installation |
| --- | --- | --- |
| Windows x64 | `windows-x86_64.exe` | Run the installer. |
| macOS, Apple silicon | `darwin-aarch64.dmg` | Drag pcbmotorgen into Applications. |
| macOS, Intel | `darwin-x86_64.dmg` | Drag pcbmotorgen into Applications. |
| Linux x64 | `linux-x86_64.AppImage` | Make the file executable and run it from a writable folder. |

These are filename endings. The `.sig`, `.app.tar.gz` and `latest.json` files
are for the updater. Windows and macOS may warn about an unverified publisher.

Choose **pcbmotorgen → Check for Updates…** to check the latest published
release. The app asks before downloading, verifies the signature and prompts
you about unsaved files before installation. Windows may close the app during
installation. On macOS and Linux, quit and reopen it to use the new version.

## First design

1. Choose **New coil file → Motor coil**. Start with the Infinity Braid winding or select another routing pattern.
2. Set the copper layer count, travel and active area. Move the position slider to inspect the magnet strip at each end of travel. Review the design-rule diagnostics before exporting.
3. In **Move & power**, enter the move distance, time and mass, then choose **Calculate power**. Use **Force** to inspect thrust over travel.
4. Export DXF, or open a board in KiCad 10 with its IPC API enabled and send the layout directly. KiCad adds the tracks, arcs and vias in one undoable operation.

KiCad is only required for direct board export. The bundled routing pattern
and standard simulations run without Python. Python routing plugins and the
optional DC solver worker need a Python environment.

## Driver calculator

Open **Simulate → Driver calculator…** to check a winding against the supply
voltage and driver limits. Change the target speed to see how back-EMF affects
voltage headroom. The calculator works on a copy of the motor inputs.

![Driver calculator showing winding inputs, back-EMF estimates and voltage margins](imgs/driver-calculator.png)

## Build from source

Install [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/),
stable Rust, CMake, Node.js 24 and pnpm 11.

```bash
git clone https://github.com/dylbertram/pcbmotorgen.git
cd pcbmotorgen/app/desktop
pnpm install --frozen-lockfile
pnpm run tauri dev
```

Run the frontend checks from `app/desktop`:

```bash
pnpm check       # Svelte and TypeScript diagnostics
pnpm test        # Frontend unit tests
pnpm build      # Production frontend build
```

Run `cargo test --workspace --locked` at the repository root for the Rust
tests. The Tauri host uses four Rust crates for routing, simulation, design
rules and export. The Svelte frontend also runs in Chromium with mock IPC
for Playwright tests.

## Releasing

Run **Actions → Desktop release → Run workflow** to build test artifacts.
For a release, match `Cargo.toml` and `app/desktop/package.json`, refresh
`Cargo.lock`, then push a matching tag such as `v0.1.0`. GitHub Actions
builds the four packages and prepares a draft with one `latest.json`.
Test the installers before publishing the draft as the latest stable release.

Keep the original updater key backed up securely. The repository secret
`TAURI_SIGNING_PRIVATE_KEY` must match the public key in `tauri.conf.json`.
Existing installations reject updates signed with a different key.

## Simulation controls and model scope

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
