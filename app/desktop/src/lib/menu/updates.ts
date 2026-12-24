import { check, type Update } from "@tauri-apps/plugin-updater";
import type { WorkspaceStore } from "../stores/workspace.svelte";
import { errorMessage } from "../utils/errorMessage";

export type UpdateWorkspace = Pick<WorkspaceStore, "canClose" | "busy">;

export type UpdateState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "up-to-date" }
  | { phase: "available"; currentVersion: string; version: string }
  | { phase: "downloading"; version: string }
  | { phase: "installing"; version: string }
  | { phase: "installed"; version: string }
  | { phase: "failed"; message: string };

export class UpdateController {
  #state: UpdateState = { phase: "idle" };
  #pendingUpdate: Update | null = null;
  #checking = false;
  #installing = false;
  #dismissedWhileChecking = false;

  constructor(
    private readonly workspace: UpdateWorkspace,
    private readonly onChange: (state: UpdateState) => void = () => {},
  ) {}

  get state(): UpdateState {
    return this.#state;
  }

  #set(next: UpdateState): void {
    this.#state = next;
    this.onChange(next);
  }

  async #closePending(): Promise<void> {
    const handle = this.#pendingUpdate;
    this.#pendingUpdate = null;
    if (handle) await handle.close().catch(() => undefined);
  }

  async check(): Promise<void> {
    if (this.#installing) return;
    if (this.#checking) {
      // Re-show the in-flight check instead of launching a second request.
      if (this.#dismissedWhileChecking) {
        this.#dismissedWhileChecking = false;
        this.#set({ phase: "checking" });
      }
      return;
    }
    if (this.#state.phase === "available") return;

    this.#checking = true;
    this.#dismissedWhileChecking = false;
    this.#set({ phase: "checking" });

    try {
      await this.#closePending();
      const update = await check({ timeout: 15000 });
      if (this.#dismissedWhileChecking) {
        if (update) await update.close().catch(() => undefined);
        return;
      }
      if (!update) {
        this.#set({ phase: "up-to-date" });
        return;
      }
      this.#pendingUpdate = update;
      this.#set({
        phase: "available",
        currentVersion: update.currentVersion,
        version: update.version,
      });
    } catch (error) {
      if (this.#dismissedWhileChecking) return;
      this.#set({ phase: "failed", message: errorMessage(error) });
    } finally {
      this.#checking = false;
      this.#dismissedWhileChecking = false;
    }
  }

  async install(): Promise<void> {
    const update = this.#pendingUpdate;
    if (!update || this.#installing || this.#state.phase !== "available") return;
    this.#pendingUpdate = null;
    this.#installing = true;
    this.#set({ phase: "downloading", version: update.version });
    try {
      await update.download(undefined, { timeout: 300000 });
      // Windows exits immediately on install. Check for edits made during download.
      if (!await this.workspace.canClose()) {
        this.#set({ phase: "idle" });
        return;
      }
      this.#set({ phase: "installing", version: update.version });
      this.workspace.busy = true;
      try {
        await update.install();
      } finally {
        this.workspace.busy = false;
      }
      this.#set({ phase: "installed", version: update.version });
    } catch (error) {
      this.#set({ phase: "failed", message: errorMessage(error) });
    } finally {
      this.#installing = false;
      await update.close().catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    if (this.#installing) return;
    if (this.#checking) {
      this.#dismissedWhileChecking = true;
      this.#set({ phase: "idle" });
      return;
    }
    await this.#closePending();
    this.#set({ phase: "idle" });
  }
}
