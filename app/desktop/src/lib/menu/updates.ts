import { ask } from "@tauri-apps/plugin-dialog";
import { check } from "@tauri-apps/plugin-updater";
import type { WorkspaceStore } from "../stores/workspace.svelte";
import { errorMessage } from "../utils/errorMessage";

let checking = false;

export async function checkForUpdates(workspace: Pick<WorkspaceStore, "canClose" | "busy" | "notice" | "error">) {
  if (checking) return;
  checking = true;
  workspace.notice = "Checking for updates…";
  try {
    const update = await check({ timeout: 15000 });
    workspace.notice = null;
    if (!update) {
      workspace.notice = "pcbmotorgen is up to date.";
      return;
    }
    try {
      if (!await ask(`Update pcbmotorgen from ${update.currentVersion} to ${update.version}? The installer may close the app.`, {
        title: "Update available", okLabel: "Download and install", cancelLabel: "Later",
      })) return;
      workspace.notice = `Downloading pcbmotorgen ${update.version}…`;
      await update.download(undefined, { timeout: 300000 });
      workspace.notice = null;
      // Windows exits immediately on install. Check for edits made during download.
      if (!await workspace.canClose()) return;
      workspace.busy = true;
      try {
        await update.install();
        workspace.notice = `Installed pcbmotorgen ${update.version}. Quit and reopen the app to use it.`;
      } finally {
        workspace.busy = false;
      }
    } finally {
      await update.close();
    }
  } catch (error) {
    workspace.notice = null;
    workspace.error = `Update failed: ${errorMessage(error)}`;
  } finally {
    checking = false;
  }
}
