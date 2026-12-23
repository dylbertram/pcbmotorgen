//! Persistence of installed routing-pattern generators.
//!
//! Uploaded generators (native `cdylib` or Python runners) are copied into the
//! app's data directory under `plugins/`, and a `plugins.json` manifest records
//! each installed plugin. On app startup the manifest is re-read and each
//! plugin re-registered so installed generators survive restarts.
//!
//! Metadata (author / version / description) is captured from the plugin at
//! registration time and stored alongside its file.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;

const PLUGINS_SUBDIR: &str = "plugins";
const MANIFEST_FILE: &str = "plugins.json";

/// A persistently-installed routing-pattern generator.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledPlugin {
    /// Registry id (also the stored filename stem).
    pub id: String,
    /// `"native"` (cdylib) or `"python"` (runner).
    pub kind: String,
    /// Filename inside the plugins data dir.
    pub file: String,
    pub display_name: String,
    pub author: String,
    pub version: String,
    pub description: String,
}

impl InstalledPlugin {
    /// The absolute path to the stored file.
    pub fn stored_path(&self, app: &tauri::AppHandle) -> Result<PathBuf, String> {
        Ok(plugins_dir(app)?.join(&self.file))
    }
}

/// Register a just-loaded pattern into the persistent store: copy the source
/// file into the app data dir and append its metadata to the manifest.
pub fn register_and_persist(
    app: &tauri::AppHandle,
    id: &str,
    kind: &str,
    src: &Path,
) -> Result<(), String> {
    // Fetch the runtime metadata for the freshly-registered pattern.
    let meta = pcbmotorgen_routing::pattern_metadata(id)
        .ok_or_else(|| format!("pattern {id} registered but metadata lookup failed"))?;
    install_in(&plugins_dir(app)?, id, kind, src, &meta).map(|_| ())
}

/// The app's plugins data directory (created if missing).
pub fn plugins_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("could not resolve app data dir: {e}"))?;
    let dir = base.join(PLUGINS_SUBDIR);
    std::fs::create_dir_all(&dir).map_err(|e| format!("could not create plugins dir: {e}"))?;
    Ok(dir)
}

fn manifest_path(dir: &Path) -> PathBuf {
    dir.join(MANIFEST_FILE)
}

/// Read the installed plugins. A missing list is empty; an unreadable or
/// damaged one is an error, so it is never mistaken for "nothing installed".
fn read_list(dir: &Path) -> Result<Vec<InstalledPlugin>, String> {
    let path = manifest_path(dir);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("could not read {}: {e}", path.display())),
    };
    serde_json::from_str(&text).map_err(|e| format!("the plugin list {} is damaged: {e}", path.display()))
}

/// The list to change. A damaged one is kept under a free name first.
fn list_for_update(dir: &Path) -> Result<Vec<InstalledPlugin>, String> {
    let path = manifest_path(dir);
    read_list(dir).or_else(|error| {
        if std::fs::read(&path).is_err() {
            return Err(error);
        }
        let aside = (0..)
            .map(|n| dir.join(if n == 0 { "plugins.damaged.json".into() } else { format!("plugins.damaged-{n}.json") }))
            .find(|p| !p.exists())
            .expect("an unused name exists");
        std::fs::rename(&path, &aside).map_err(|e| format!("{error}; it could not be set aside: {e}"))?;
        eprintln!("[pcbmotorgen::plugins] {error}; kept as {}", aside.display());
        Ok(Vec::new())
    })
}

fn write_list(dir: &Path, plugins: &[InstalledPlugin]) -> Result<(), String> {
    let s = serde_json::to_string_pretty(plugins).map_err(|e| format!("serialize manifest: {e}"))?;
    crate::ipc::write_file_atomic(&manifest_path(dir), s.as_bytes()).map_err(|e| format!("write manifest: {e}"))
}

/// Delete a stored plugin file unless a listed plugin still uses it.
fn delete_unused(dir: &Path, file: &str, plugins: &[InstalledPlugin]) {
    if !plugins.iter().any(|p| p.file == file) {
        let _ = std::fs::remove_file(dir.join(file));
    }
}

/// Copy `src` into the plugins folder and add or replace its list entry.
fn install_in(
    dir: &Path,
    id: &str,
    kind: &str,
    src: &Path,
    meta: &pcbmotorgen_routing::PluginMetadata,
) -> Result<InstalledPlugin, String> {
    let mut all = list_for_update(dir)?;
    let plugin = InstalledPlugin {
        id: id.to_string(),
        kind: kind.to_string(),
        file: format!("{}.{}", file_stem(id), extension_for(kind)),
        display_name: if meta.display_name.is_empty() { id.to_string() } else { meta.display_name.clone() },
        author: meta.author.clone(),
        version: meta.version.clone(),
        description: meta.description.clone(),
    };
    std::fs::copy(src, dir.join(&plugin.file))
        .map_err(|e| format!("failed to copy generator into app storage: {e}"))?;
    let replaced: Vec<String> = all.iter().filter(|p| p.id == id).map(|p| p.file.clone()).collect();
    all.retain(|p| p.id != id);
    all.push(plugin.clone());
    write_list(dir, &all)?;
    for file in replaced {
        delete_unused(dir, &file, &all);
    }
    Ok(plugin)
}

fn remove_in(dir: &Path, id: &str) -> Result<(), String> {
    let mut all = list_for_update(dir)?;
    if let Some(index) = all.iter().position(|p| p.id == id) {
        let removed = all.remove(index);
        write_list(dir, &all)?;
        delete_unused(dir, &removed.file, &all);
    }
    Ok(())
}

/// Remove a plugin from the manifest and delete its stored file.
pub fn remove_plugin(app: &tauri::AppHandle, id: &str) -> Result<(), String> {
    remove_in(&plugins_dir(app)?, id)
}

/// List installed plugins (read from the manifest).
pub fn list_plugins(app: &tauri::AppHandle) -> Result<Vec<InstalledPlugin>, String> {
    read_list(&plugins_dir(app)?)
}

/// A safe lowercase filename stem. Ids that had to be changed get a short hash,
/// so `my-coil` and `my_coil` never share a file.
fn file_stem(id: &str) -> String {
    use sha2::{Digest, Sha256};
    let safe: String = id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' })
        .collect();
    if safe == id {
        return safe;
    }
    let hash = format!("{:x}", Sha256::digest(id));
    format!("{safe}-{}", &hash[..8])
}

fn extension_for(kind: &str) -> &'static str {
    match kind {
        "python" => "py",
        "native" => {
            if cfg!(target_os = "macos") {
                "dylib"
            } else if cfg!(target_os = "windows") {
                "dll"
            } else {
                "so"
            }
        }
        _ => "bin",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pcbmotorgen_plugins_{name}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn install(dir: &Path, id: &str, body: &str) -> InstalledPlugin {
        let src = dir.join("source.txt");
        std::fs::write(&src, body).unwrap();
        let meta = pcbmotorgen_routing::PluginMetadata { id: id.into(), ..Default::default() };
        install_in(dir, id, "python", &src, &meta).unwrap()
    }

    #[test]
    fn ids_that_look_alike_keep_separate_files() {
        let dir = dir("alike");
        let ids = ["my-coil", "my_coil", "My_Coil", "my coil"];
        let files: Vec<_> = ids.iter().map(|id| install(&dir, id, id).file).collect();
        for (id, file) in ids.iter().zip(&files) {
            assert_eq!(&std::fs::read_to_string(dir.join(file)).unwrap(), id);
        }
        remove_in(&dir, "my-coil").unwrap();
        assert_eq!(read_list(&dir).unwrap().len(), 3);
        assert!(dir.join(&files[1]).exists() && !dir.join(&files[0]).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reinstalling_replaces_the_entry_and_its_old_file() {
        let dir = dir("reinstall");
        std::fs::write(dir.join("my_coil.py"), "old name").unwrap();
        std::fs::write(dir.join(MANIFEST_FILE), r#"[{"id":"my-coil","kind":"python","file":"my_coil.py",
            "display_name":"","author":"","version":"","description":""}]"#).unwrap();
        let new = install(&dir, "my-coil", "new");
        let list = read_list(&dir).unwrap();
        assert_eq!((list.len(), &list[0].file), (1, &new.file));
        assert!(!dir.join("my_coil.py").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_damaged_list_is_kept_aside_not_overwritten() {
        let dir = dir("damaged");
        std::fs::write(dir.join(MANIFEST_FILE), "[{ broken").unwrap();
        assert!(read_list(&dir).unwrap_err().contains("plugins.json"));
        install(&dir, "fresh", "x");
        assert_eq!(read_list(&dir).unwrap().len(), 1);
        assert_eq!(std::fs::read_to_string(dir.join("plugins.damaged.json")).unwrap(), "[{ broken");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
