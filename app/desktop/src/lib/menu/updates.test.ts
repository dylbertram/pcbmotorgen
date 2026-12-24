import { beforeEach, describe, expect, it, vi } from "vitest";
import { check } from "@tauri-apps/plugin-updater";
import { UpdateController, type UpdateState } from "./updates";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));

type MockUpdate = {
  currentVersion: string;
  version: string;
  download: ReturnType<typeof vi.fn>;
  install: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
};

function makeUpdate(overrides: Partial<MockUpdate> = {}): MockUpdate {
  return {
    currentVersion: "0.1.0",
    version: "0.2.0",
    download: vi.fn(async () => undefined),
    install: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    ...overrides,
  };
}

function makeController(canClose = vi.fn(async () => true)) {
  const workspace = { canClose, busy: false };
  const states: UpdateState[] = [];
  const controller = new UpdateController(workspace, state => states.push(state));
  return { controller, workspace, states, canClose };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("UpdateController", () => {
  it("reports up-to-date when no update is available", async () => {
    vi.mocked(check).mockResolvedValueOnce(null);
    const { controller, states } = makeController();

    await controller.check();

    expect(states).toEqual([{ phase: "checking" }, { phase: "up-to-date" }]);
    await controller.close();
    expect(controller.state).toEqual({ phase: "idle" });
  });

  it("shows available versions and closes the handle when dismissed with Later", async () => {
    const update = makeUpdate();
    vi.mocked(check).mockResolvedValueOnce(update as never);
    const { controller, states } = makeController();

    await controller.check();

    expect(states).toEqual([
      { phase: "checking" },
      { phase: "available", currentVersion: "0.1.0", version: "0.2.0" },
    ]);
    expect(update.close).not.toHaveBeenCalled();

    await controller.close();
    expect(update.close).toHaveBeenCalledOnce();
    expect(controller.state).toEqual({ phase: "idle" });
  });

  it.each([false, true])("checks unsaved work after downloading (approved: %s)", async approved => {
    const update = makeUpdate();
    let busyDuringInstall = false;
    update.install.mockImplementation(async () => {
      busyDuringInstall = workspace.busy;
    });
    vi.mocked(check).mockResolvedValueOnce(update as never);
    const { controller, workspace, states, canClose } = makeController(vi.fn(async () => approved));

    await controller.check();
    await controller.install();

    expect(update.download).toHaveBeenCalledBefore(canClose);
    expect(update.install).toHaveBeenCalledTimes(approved ? 1 : 0);
    expect(update.close).toHaveBeenCalledOnce();
    expect(workspace.busy).toBe(false);
    if (approved) {
      expect(busyDuringInstall).toBe(true);
      expect(states).toEqual([
        { phase: "checking" },
        { phase: "available", currentVersion: "0.1.0", version: "0.2.0" },
        { phase: "downloading", version: "0.2.0" },
        { phase: "installing", version: "0.2.0" },
        { phase: "installed", version: "0.2.0" },
      ]);
    } else {
      expect(states).toEqual([
        { phase: "checking" },
        { phase: "available", currentVersion: "0.1.0", version: "0.2.0" },
        { phase: "downloading", version: "0.2.0" },
        { phase: "idle" },
      ]);
    }
  });

  it("reports check, download, and install failures and closes handles", async () => {
    vi.mocked(check).mockRejectedValueOnce(new Error("Network offline"));
    const { controller } = makeController();

    await controller.check();
    expect(controller.state).toEqual({ phase: "failed", message: "Network offline" });

    const failingDownload = makeUpdate({
      download: vi.fn(async () => { throw new Error("Checksum mismatch"); }),
    });
    vi.mocked(check).mockResolvedValueOnce(failingDownload as never);
    await controller.check();
    await controller.install();
    expect(controller.state).toEqual({ phase: "failed", message: "Checksum mismatch" });
    expect(failingDownload.close).toHaveBeenCalledOnce();

    const failingInstall = makeUpdate({
      install: vi.fn(async () => { throw new Error("Permission denied"); }),
    });
    vi.mocked(check).mockResolvedValueOnce(failingInstall as never);
    await controller.check();
    await controller.install();
    expect(controller.state).toEqual({ phase: "failed", message: "Permission denied" });
    expect(failingInstall.close).toHaveBeenCalledOnce();
  });

  it("allows only one check at a time across checking, available, and downloading", async () => {
    let resolveCheck!: (value: unknown) => void;
    vi.mocked(check).mockImplementationOnce(() => new Promise(resolve => { resolveCheck = resolve; }) as never);
    const { controller } = makeController();

    const first = controller.check();
    await controller.check();
    expect(check).toHaveBeenCalledTimes(1);

    const update = makeUpdate();
    resolveCheck(update);
    await first;
    expect(controller.state.phase).toBe("available");

    await controller.check();
    expect(check).toHaveBeenCalledTimes(1);

    let resolveDownload!: () => void;
    update.download.mockImplementationOnce(() => new Promise<void>(resolve => { resolveDownload = resolve; }));
    const installing = controller.install();
    await controller.check();
    await controller.close();
    expect(controller.state.phase).toBe("downloading");
    expect(check).toHaveBeenCalledTimes(1);

    resolveDownload();
    await installing;
    expect(controller.state.phase).toBe("installed");
  });

  it("closing while checking does not reopen the popup, closes any resolved handle, and allows later checks", async () => {
    let resolveCheck!: (value: unknown) => void;
    vi.mocked(check).mockImplementationOnce(() => new Promise(resolve => { resolveCheck = resolve; }) as never);
    const { controller, states } = makeController();

    const pending = controller.check();
    expect(controller.state).toEqual({ phase: "checking" });

    await controller.close();
    expect(controller.state).toEqual({ phase: "idle" });

    const update = makeUpdate();
    resolveCheck(update);
    await pending;

    expect(controller.state).toEqual({ phase: "idle" });
    expect(update.close).toHaveBeenCalledOnce();
    expect(states).toEqual([{ phase: "checking" }, { phase: "idle" }]);

    // Next check works cleanly (never left stuck).
    vi.mocked(check).mockResolvedValueOnce(null);
    await controller.check();
    expect(controller.state).toEqual({ phase: "up-to-date" });
  });

  it("re-requesting an update check while dismissed in flight re-shows checking without a duplicate call", async () => {
    let resolveCheck!: (value: unknown) => void;
    vi.mocked(check).mockImplementationOnce(() => new Promise(resolve => { resolveCheck = resolve; }) as never);
    const { controller } = makeController();

    const pending = controller.check();
    await controller.close();
    expect(controller.state).toEqual({ phase: "idle" });

    await controller.check();
    expect(check).toHaveBeenCalledTimes(1);
    expect(controller.state).toEqual({ phase: "checking" });

    resolveCheck(null);
    await pending;
    expect(controller.state).toEqual({ phase: "up-to-date" });
  });
});
