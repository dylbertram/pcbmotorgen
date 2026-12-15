import { expect, it, vi } from "vitest";
import { check } from "@tauri-apps/plugin-updater";
import { checkForUpdates } from "./updates";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: async () => true }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));

it.each([false, true])("checks unsaved work after downloading (approved: %s)", async approved => {
  const update = { download: vi.fn(), install: vi.fn(), close: vi.fn() };
  vi.mocked(check).mockResolvedValueOnce(update as unknown as Awaited<ReturnType<typeof check>>);
  const canClose = vi.fn(async () => approved);
  const workspace = { canClose, busy: false, notice: null, error: null };
  await checkForUpdates(workspace);
  expect(update.download).toHaveBeenCalledBefore(canClose);
  expect(update.install).toHaveBeenCalledTimes(approved ? 1 : 0);
  expect(update.close).toHaveBeenCalledOnce();
  expect(workspace.busy).toBe(false);
  expect(workspace.error).toBeNull();
});
