# pcbmotorgen

pcbmotorgen is a desktop app for designing multilayer PCB stators for coreless
linear motors. It routes the winding for you, so you can change the layer
count or magnet travel and see how the design fits before you lay out the
rest of the board.

Estimate thrust and power for a move, check whether your driver can supply
the voltage at speed, then export the winding to DXF or send it to KiCad 10.

![Top-down view of the magnet strip over the winding, with routing settings and move inputs](imgs/workspace.png)

*The browser preview shown here uses example geometry. The desktop app runs the simulations.*

## Install

[Download pcbmotorgen from GitHub Releases](https://github.com/dylbertram/pcbmotorgen/releases).
Match the end of the filename to your platform.

| Platform | Filename ending | Installation |
| --- | --- | --- |
| Windows x64 | `windows-x86_64.exe` | Run the installer. |
| macOS, Apple silicon | `darwin-aarch64.dmg` | Drag pcbmotorgen into Applications. |
| macOS, Intel | `darwin-x86_64.dmg` | Drag pcbmotorgen into Applications. |
| Linux x64 | `linux-x86_64.AppImage` | Make the file executable and run it from a writable folder. |

### Opening v0.1.0 for the first time

> [!IMPORTANT]
> The Windows installer has no publisher signature. The macOS app has no
> Apple Developer ID signature and hasn't been notarized. We plan to add
> publisher signing in a future release.

If you downloaded pcbmotorgen from this project's GitHub Releases page and
trust the download, you can approve it for this app alone:

- **Windows:** If SmartScreen says "Windows protected your PC", select
  **More info → Run anyway**. Confirm the installer prompt if it appears.
- **macOS:** Drag pcbmotorgen into **Applications** and try to open it.
  If macOS can't verify the developer, dismiss the alert. Go to
  **System Settings → Privacy & Security**, scroll to **Security** and
  click **Open Anyway** next to pcbmotorgen. Authenticate if asked, then
  click **Open**.

### Updates

The updater checks its own digital signature, separate from publisher signing.
You can skip the `.sig`, `.app.tar.gz` and `latest.json` files when installing
manually.

Choose **pcbmotorgen → Check for Updates…** to look for a newer version.
The app asks before downloading, verifies the signature and prompts you
to save any changes before installing. On Windows, the installer may close
the app. On macOS and Linux, quit and reopen it to use the new version.

You only need KiCad to send a layout directly to a board. The built-in
winding pattern and standard simulations run without Python. Python routing
plugins and the optional DC solver worker need a Python environment.

## Design your first motor

1. Choose **New coil file → Motor coil**. Start with **Infinity Braid** or
   pick another routing pattern.
2. Set the copper layer count and the travel you need. The board length and
   width are results: the winding grows until it covers that travel, and the
   traces are 1.5 × the magnet width unless you set a width. Drag the position
   slider from one end of travel to the other. Check where the magnets sit
   relative to the winding at both ends.
3. In **Move & power**, enter the start and end positions in millimetres and
   the travel time in seconds. Check the moving mass and friction, then
   choose **Calculate power**.
4. Open **Force** to see how thrust varies along the stroke. If you change
   the winding, run the calculation again to compare the results.

In the 3D view, the copper loss colours show average power per metre (W/m).
They don't tell you how hot the board will get. The
[simulation guide](docs/simulation.md) explains the field and force models,
how to compare two views and how to save a report.

## Check the driver at your target speed

Open **Simulate → Driver calculator…** and enter the supply voltage and
driver limits. Try increasing the target speed and watch the voltage margin.
As back-EMF rises, less voltage is available to drive current through the winding.

The calculator assumes a balanced three-phase star winding. It takes a copy
of the active motor's inputs, so you can try different values without changing
the design. Choose **Import active motor** to refresh that copy after an edit.

![Driver calculator showing winding inputs, back-EMF estimates and voltage margins](imgs/driver-calculator.png)

## Export the winding

Review the design-rule checks in the drawing toolbar before exporting.

- **File → Export as… → DXF** saves the geometry to a file.
- **File → Send to KiCad** adds tracks, arcs and vias to the board open in
  KiCad 10. Enable KiCad's IPC API first. One undo in KiCad removes the
  whole winding.

## Build from source

Install the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/),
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

Run `cargo test --workspace --locked` from the repository root to test the
Rust code. The Tauri app uses four Rust crates for routing, simulation,
design rules and export. Playwright runs the Svelte frontend in Chromium
with mock IPC.
