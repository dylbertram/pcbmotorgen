//! Native application menu (kata 0cgm, eap8) — the File dropdown carries
//! project actions, Open Recent, DXF export, and Send to KiCad.
//!
//! Rust owns the menu bar. Each project item's id equals the Tauri event
//! name it is forwarded as (see `on_menu_event` in `main.rs`), where
//! `bindProjectMenuActions` (`src/lib/ipc/project.ts`) forwards them to
//! frontend handlers for workspace and document actions.
//!
//! The Open Recent list is webview-owned (frontend recents store,
//! kata eap8); Rust only mirrors it. The frontend pushes the list through
//! the `set_recent_files` command, which rebuilds the submenu (muda menus
//! are built once — replace via remove-all + re-append). Entry item ids
//! are index-based and resolved against the `RecentFiles` state snapshot
//! at click time, avoiding path-encoding in menu ids.

use std::sync::Mutex;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    Manager, Wry,
};

/// Menu item id == webview event name for Open.
pub const OPEN_ID: &str = "menu:open-project";
pub const NEW_ID: &str = "menu:new-file";
pub const NEW_PROJECT_ID: &str = "menu:new-project";
pub const SAVE_WORKSPACE_ID: &str = "menu:save-workspace";
pub const SAVE_WORKSPACE_AS_ID: &str = "menu:save-workspace-as";
pub const SAVE_ALL_ID: &str = "menu:save-all";
pub const CLOSE_FILE_ID: &str = "menu:close-file";
pub const CLOSE_CALCULATOR_ID: &str = "calculator:close";
pub const EXPORT_DXF_ID: &str = "menu:export-dxf";
pub const SEND_KICAD_ID: &str = "menu:send-kicad";
/// Menu item id == webview event name for Save.
pub const SAVE_ID: &str = "menu:save-project";
/// Menu item id == webview event name for Save As.
pub const SAVE_AS_ID: &str = "menu:save-project-as";
pub const SAVE_NEW_VERSION_ID: &str = "menu:save-project-new-version";
pub const SETTINGS_ID: &str = "menu:settings";
/// Menu item id == webview event name for importing CAD geometry.
pub const IMPORT_CAD_ID: &str = "menu:import-cad";
pub const SIMULATE_EVENT: &str = "menu:simulate";
const SIMULATE_PREFIX: &str = "simulate:";

#[cfg(test)]
mod simulation_tests {
    use super::*;

    #[test]
    fn simulation_menu_routes_only_bundled_actions() {
        let entries = simulation_entries();
        assert_eq!(entries.len(), 5);
        assert!(!entries.iter().any(|item| item.id == "fields"));
        assert!(entries.iter().any(|item| item.id == "driver" && item.label == "Driver calculator…"));
        for entry in entries {
            assert_eq!(simulation_event_payload(&format!("simulate:{}", entry.id)), Some(entry.id));
        }
        assert_eq!(simulation_event_payload("simulate:unknown"), None);
        assert_eq!(simulation_event_payload("menu:save-project"), None);
    }
}

#[derive(serde::Deserialize)]
struct SimulationMenuEntry { id: String, label: String }

fn simulation_entries() -> Vec<SimulationMenuEntry> {
    serde_json::from_str(include_str!("../../src/lib/menu/simulationMenu.json"))
        .expect("bundled simulation menu must be valid JSON")
}

pub fn simulation_event_payload(id: &str) -> Option<String> {
    let action = id.strip_prefix(SIMULATE_PREFIX)?;
    simulation_entries().into_iter().find(|item| item.id == action).map(|item| item.id)
}

fn simulation_submenu(app: &tauri::AppHandle) -> tauri::Result<Submenu<Wry>> {
    let menu = Submenu::with_id(app, "simulate", "Simulate", true)?;
    for item in simulation_entries() {
        menu.append(&MenuItem::with_id(app, format!("{SIMULATE_PREFIX}{}", item.id), item.label, true, None::<&str>)?)?;
    }
    Ok(menu)
}

/// Submenu id of the "Open Recent" container inside the File menu. Purely
/// internal — the container itself never fires an event.
pub const RECENT_SUBMENU_ID: &str = "file:open-recent";
/// Tauri event emitted to the webview when an Open Recent entry is clicked.
/// Payload = the file path captured when the submenu was last rebuilt.
pub const OPEN_RECENT_EVENT: &str = "menu:open-project-recent";
/// Menu item id == webview event name for "Clear Recent Files".
pub const CLEAR_RECENT_ID: &str = "menu:clear-recent-files";
/// Prefix of per-entry item ids: `menu:open-recent:<index>`, where index
/// addresses the [`RecentFiles`] state snapshot taken at the last rebuild.
/// Distinct from [`OPEN_RECENT_EVENT`] (mind the `projec` vs `rece` split).
pub const OPEN_RECENT_ITEM_PREFIX: &str = "menu:open-recent:";
/// Placeholder id shown while the list is empty (never fires an event: it
/// does not carry the [`OPEN_RECENT_ITEM_PREFIX`] colon and is disabled).
pub const RECENT_EMPTY_ID: &str = "menu:open-recent-empty";

/// Managed mirror of the webview-owned recents list, as last pushed by
/// `set_recent_files`. Only read from the menu-event handler on the main
/// thread; the command mutates it there too (sync command), so a plain
/// `Mutex` suffices.
#[derive(Default)]
pub struct RecentFiles(pub Mutex<Vec<String>>);

/// Resolve a clicked entry id (`menu:open-recent:<index>`) to the path
/// captured at the last submenu rebuild. `None` for any other menu id
/// (placeholders, accelerators, predefined items).
pub fn recent_event_payload(state: &RecentFiles, id: &str) -> Option<String> {
    let index: usize = id.strip_prefix(OPEN_RECENT_ITEM_PREFIX)?.parse().ok()?;
    state.0.lock().ok()?.get(index).cloned()
}

/// File name shown as an entry label; falls back to the full path when the
/// path has no recognizable file-name component. Native tooltips do not
/// exist in the muda menu API, so the label is all the user sees — the
/// webview keeps full paths in its recents store.
fn file_label(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(path)
        .to_string()
}

pub struct WorkspaceMenu(pub Menu<Wry>);

pub const UPDATE_ID: &str = "menu:check-updates";

fn update_item(app: &tauri::AppHandle) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, UPDATE_ID, "Check for Updates…", true, None::<&str>)
}

#[cfg(target_os = "macos")]
struct CalculatorMenu(Menu<Wry>);

#[derive(Debug, PartialEq, Eq)]
pub enum MenuActionTarget {
    Workspace,
    CloseCalculator,
    Ignore,
}

pub fn menu_action_target(calculator_focused: bool, id: &str) -> MenuActionTarget {
    match (calculator_focused, id) {
        (true, CLOSE_CALCULATOR_ID) => MenuActionTarget::CloseCalculator,
        (_, CLOSE_CALCULATOR_ID) | (true, _) => MenuActionTarget::Ignore,
        (false, _) => MenuActionTarget::Workspace,
    }
}

/// Keep the workspace menu alive when the calculator owns the macOS menu bar
/// so updates to recent files and viewport checkmarks still reach it.
pub fn install(app: &tauri::AppHandle) -> tauri::Result<()> {
    let file = file_submenu(app)?;
    let edit = edit_submenu(app)?;
    let view = crate::view_menu::submenu(app)?;
    let simulate = simulation_submenu(app)?;

    #[cfg(target_os = "macos")]
    let menu = {
        let app_menu = app_submenu(app, true)?;
        Menu::with_items(app, &[&app_menu, &file, &edit, &view, &simulate])?
    };
    #[cfg(not(target_os = "macos"))]
    let menu = {
        let settings = MenuItem::with_id(app, SETTINGS_ID, "Settings…", true, Some("CmdOrCtrl+,"))?;
        let app_menu = Submenu::with_id_and_items(app, "app", "pcbmotorgen", true, &[&settings, &update_item(app)?])?;
        Menu::with_items(app, &[&app_menu, &file, &edit, &view, &simulate])?
    };

    app.set_menu(menu.clone())?;
    app.manage(WorkspaceMenu(menu));
    #[cfg(target_os = "macos")]
    app.manage(CalculatorMenu(calculator_menu(app)?));
    Ok(())
}

pub fn calculator_menu(app: &tauri::AppHandle) -> tauri::Result<Menu<Wry>> {
    let close = MenuItem::with_id(
        app,
        CLOSE_CALCULATOR_ID,
        "Close Window",
        true,
        Some("CmdOrCtrl+W"),
    )?;
    let file = Submenu::with_id_and_items(app, "calculator:file", "File", true, &[&close])?;
    let edit = edit_submenu(app)?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = app_submenu(app, false)?;
        let fullscreen = PredefinedMenuItem::fullscreen(app, None)?;
        let view = Submenu::with_id_and_items(app, "calculator:view", "View", true, &[&fullscreen])?;
        Menu::with_id_and_items(app, "calculator:menu", &[&app_menu, &file, &edit, &view])
    }
    #[cfg(not(target_os = "macos"))]
    Menu::with_id_and_items(app, "calculator:menu", &[&file, &edit])
}

#[cfg(target_os = "macos")]
pub fn select_mac_menu(app: &tauri::AppHandle, calculator_focused: bool) -> tauri::Result<()> {
    let menu = if calculator_focused {
        app.try_state::<CalculatorMenu>().map(|menu| menu.0.clone())
    } else {
        app.try_state::<WorkspaceMenu>().map(|menu| menu.0.clone())
    };
    let Some(menu) = menu else { return Ok(()) };
    if !app.menu().is_some_and(|current| current.id() == menu.id()) {
        app.set_menu(menu)?;
    }
    Ok(())
}

/// File menu with project actions, import, and a shared export block.
/// The recents list starts empty and disabled; the
/// frontend pushes the real contents through `set_recent_files`.
fn file_submenu(app: &tauri::AppHandle) -> tauri::Result<Submenu<Wry>> {
    let new = MenuItem::with_id(app, NEW_ID, "New", true, Some("CmdOrCtrl+N"))?;
    let new_project = MenuItem::with_id(app, NEW_PROJECT_ID, "New Project", true, Some("CmdOrCtrl+Alt+N"))?;
    let save_workspace = MenuItem::with_id(app, SAVE_WORKSPACE_ID, "Save Project", true, None::<&str>)?;
    let save_workspace_as = MenuItem::with_id(app, SAVE_WORKSPACE_AS_ID, "Save Project As…", true, None::<&str>)?;
    let save_all = MenuItem::with_id(app, SAVE_ALL_ID, "Save All", true, Some("CmdOrCtrl+Alt+S"))?;
    let close_file = MenuItem::with_id(app, CLOSE_FILE_ID, "Close File", true, Some("CmdOrCtrl+W"))?;
    let open = MenuItem::with_id(app, OPEN_ID, "Open…", true, Some("CmdOrCtrl+O"))?;
    let save = MenuItem::with_id(app, SAVE_ID, "Save", true, Some("CmdOrCtrl+S"))?;
    let save_as = MenuItem::with_id(app, SAVE_AS_ID, "Save As…", true, Some("CmdOrCtrl+Shift+S"))?;
    let save_new_version = MenuItem::with_id(
        app,
        SAVE_NEW_VERSION_ID,
        "Save new version…",
        true,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let import_cad = MenuItem::with_id(app, IMPORT_CAD_ID, "Import CAD…", true, None::<&str>)?;
    let sep_after_import = PredefinedMenuItem::separator(app)?;
    let dxf = MenuItem::with_id(app, EXPORT_DXF_ID, "DXF", true, None::<&str>)?;
    let export = Submenu::with_id_and_items(app, "file:export", "Export as…", true, &[&dxf])?;
    let send_kicad = MenuItem::with_id(app, SEND_KICAD_ID, "Send to KiCad", true, None::<&str>)?;

    // Placeholder until the first `set_recent_files` push — a disabled
    // item so the submenu shape is stable across rebuilds.
    let empty = MenuItem::with_id(app, RECENT_EMPTY_ID, "No Recent Files", false, None::<&str>)?;
    let recent =
        Submenu::with_id_and_items(app, RECENT_SUBMENU_ID, "Open Recent", false, &[&empty])?;

    Submenu::with_id_and_items(
        app,
        "file",
        "File",
        true,
        &[
            &new,
            &new_project,
            &open,
            &recent,
            &save,
            &save_as,
            &save_new_version,
            &save_all,
            &save_workspace,
            &save_workspace_as,
            &close_file,
            &sep,
            &import_cad,
            &sep_after_import,
            &export,
            &send_kicad,
        ],
    )
}

/// Replace the Open Recent submenu contents with `paths`
/// (most-recent-first, already capped/pruned by the frontend store).
///
/// The state snapshot MUST be updated before the items are rebuilt: entry
/// ids are index-based and resolve at click time against the snapshot.
/// Item text is the file's basename (muda has no per-item tooltip);
/// "Clear Recent Files" sits under a separator at the bottom, and the
/// whole submenu is disabled while the list is empty.
pub fn rebuild_recent_submenu(
    app: &tauri::AppHandle,
    recent: &RecentFiles,
    paths: &[String],
) -> Result<(), String> {
    // Poisoned lock is unrecoverable for this app shape; a display string is
    // enough for the command-level report.
    *recent
        .0
        .lock()
        .map_err(|e| format!("recents state poisoned: {e}"))? = paths.to_vec();

    let workspace_menu = app.state::<WorkspaceMenu>();
    let menu = &workspace_menu.0;
    // Menu::get only searches direct children. Open Recent is inside File,
    // not a top-level menu-bar item.
    let file_kind = menu
        .get("file")
        .ok_or_else(|| "File menu missing from the menu bar".to_string())?;
    let file = file_kind
        .as_submenu()
        .ok_or_else(|| "File id is not a submenu".to_string())?;
    let kind = file
        .get(RECENT_SUBMENU_ID)
        .ok_or_else(|| "Open Recent submenu missing from the File menu".to_string())?;
    let submenu = kind
        .as_submenu()
        .ok_or_else(|| "Open Recent id is not a submenu".to_string())?;
    let rebuild = |e: tauri::Error| format!("failed to rebuild Open Recent: {e}");

    // muda has no replace-children API: drop the current items from the
    // back so the surviving indexes stay stable, then append fresh.
    loop {
        let count = submenu.items().map_err(rebuild)?.len();
        if count == 0 {
            break;
        }
        submenu.remove_at(count - 1).map_err(rebuild)?;
    }

    if paths.is_empty() {
        let empty = MenuItem::with_id(app, RECENT_EMPTY_ID, "No Recent Files", false, None::<&str>)
            .map_err(rebuild)?;
        submenu.append(&empty).map_err(rebuild)?;
    } else {
        for (index, path) in paths.iter().enumerate() {
            let item = MenuItem::with_id(
                app,
                format!("{OPEN_RECENT_ITEM_PREFIX}{index}"),
                file_label(path),
                true,
                None::<&str>,
            )
            .map_err(rebuild)?;
            submenu.append(&item).map_err(rebuild)?;
        }
    }

    let sep = PredefinedMenuItem::separator(app).map_err(rebuild)?;
    submenu.append(&sep).map_err(rebuild)?;
    let clear = MenuItem::with_id(
        app,
        CLEAR_RECENT_ID,
        "Clear Recent Files",
        !paths.is_empty(),
        None::<&str>,
    )
    .map_err(rebuild)?;
    submenu.append(&clear).map_err(rebuild)?;

    // The disabled state when empty greys the whole submenu (macOS-style
    // "Open Recent" behaviour); entries become reachable with the first push.
    submenu.set_enabled(!paths.is_empty()).map_err(rebuild)?;
    Ok(())
}

/// Edit menu with the standard clipboard items.
fn edit_submenu(app: &tauri::AppHandle) -> tauri::Result<Submenu<Wry>> {
    #[cfg(target_os = "macos")]
    {
        let undo = PredefinedMenuItem::undo(app, None)?;
        let redo = PredefinedMenuItem::redo(app, None)?;
        let sep1 = PredefinedMenuItem::separator(app)?;
        let cut = PredefinedMenuItem::cut(app, None)?;
        let copy = PredefinedMenuItem::copy(app, None)?;
        let paste = PredefinedMenuItem::paste(app, None)?;
        let sep2 = PredefinedMenuItem::separator(app)?;
        let select_all = PredefinedMenuItem::select_all(app, None)?;
        Submenu::with_id_and_items(
            app,
            "edit",
            "Edit",
            true,
            &[&undo, &redo, &sep1, &cut, &copy, &paste, &sep2, &select_all],
        )
    }
    #[cfg(not(target_os = "macos"))]
    {
        let cut = PredefinedMenuItem::cut(app, None)?;
        let copy = PredefinedMenuItem::copy(app, None)?;
        let paste = PredefinedMenuItem::paste(app, None)?;
        let sep = PredefinedMenuItem::separator(app)?;
        let select_all = PredefinedMenuItem::select_all(app, None)?;
        Submenu::with_id_and_items(
            app,
            "edit",
            "Edit",
            true,
            &[&cut, &copy, &paste, &sep, &select_all],
        )
    }
}

/// macOS application submenu (About / Hide / Quit) so the custom menu keeps
/// the standard platform shape.
#[cfg(target_os = "macos")]
fn app_submenu(app: &tauri::AppHandle, workspace: bool) -> tauri::Result<Submenu<Wry>> {
    let about = PredefinedMenuItem::about(app, None, None)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let services = PredefinedMenuItem::services(app, None)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let hide = PredefinedMenuItem::hide(app, None)?;
    let hide_others = PredefinedMenuItem::hide_others(app, None)?;
    let show_all = PredefinedMenuItem::show_all(app, None)?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    let quit = PredefinedMenuItem::quit(app, None)?;
    let menu = Submenu::with_id_and_items(app, "app", "pcbmotorgen", true, &[&about, &sep1])?;
    if workspace {
        let settings = MenuItem::with_id(app, SETTINGS_ID, "Settings…", true, Some("CmdOrCtrl+,"))?;
        menu.append_items(&[&settings, &update_item(app)?, &PredefinedMenuItem::separator(app)?])?;
    }
    menu.append_items(&[&services, &sep2, &hide, &hide_others, &show_all, &sep3, &quit])?;
    Ok(menu)
}

#[cfg(test)]
#[test]
fn focused_calculator_cannot_dispatch_workspace_menu_actions() {
    use MenuActionTarget::*;

    for id in [
        CLOSE_FILE_ID,
        SAVE_ID,
        OPEN_ID,
        "view:waveform",
        "simulate:driver",
    ] {
        assert_eq!(menu_action_target(true, id), Ignore);
        assert_eq!(menu_action_target(false, id), Workspace);
    }
    assert_eq!(menu_action_target(true, CLOSE_CALCULATOR_ID), CloseCalculator);
    assert_eq!(menu_action_target(false, CLOSE_CALCULATOR_ID), Ignore);
}
