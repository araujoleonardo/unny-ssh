// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
const listeners = new Map<string, (event: { payload: unknown }) => void>();
vi.mock("@tauri-apps/api/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/core")>();
  return {
    ...actual,
    Channel: class {
      onmessage: unknown;
    },
  };
});
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(
    async (name: string, cb: (event: { payload: unknown }) => void) => {
      listeners.set(name, cb);
      return () => listeners.delete(name);
    },
  ),
}));
vi.mock("../../ipc/files", () => ({
  selectDestination: vi.fn().mockResolvedValue({ id: "dest", name: "a.txt" }),
  download: vi.fn(),
  selectUploads: vi.fn(),
  upload: vi.fn(),
  transferAction: vi.fn().mockResolvedValue(undefined),
}));
import * as api from "../../ipc/files";
import { TransferPanel } from "./view";

afterEach(() => {
  listeners.clear();
  vi.clearAllMocks();
});

test("supports collapsing, clearing finished transfers, and drag-enter target overlay", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const entry = {
    id: "f1",
    name: "a.txt",
    path: "/srv/a.txt",
    kind: "file" as const,
    size: 10,
    permissions: null,
    mtime: null,
    escaped: false,
  };
  const dir = { ...entry, id: "d1", name: "srv", path: "/srv", kind: "directory" as const };
  vi.mocked(api.download)
    .mockResolvedValueOnce({
      id: "t-done",
      sessionId: "s",
      generation: 1,
      kind: "download",
      state: "completed",
      name: "done.txt",
      destination: "/tmp/done.txt",
      processed: 10,
      total: 10,
      ignored: [],
      ignoredCount: 0,
      residues: [],
      message: null,
      collision: null,
      sequence: 1,
    })
    .mockResolvedValueOnce({
      id: "t-run",
      sessionId: "s",
      generation: 1,
      kind: "download",
      state: "running",
      name: "running.txt",
      destination: "/tmp/running.txt",
      processed: 4,
      total: 10,
      ignored: [],
      ignoredCount: 0,
      residues: [],
      message: null,
      collision: null,
      sequence: 1,
    });

  const panel = new TransferPanel(
    1,
    container,
    vi.fn(),
    vi.fn(),
    () => ({ session: "s", directory: dir }),
  );
  panel.show("s");
  await panel.download("s", entry);
  await panel.download("s", entry);

  expect(container.querySelectorAll(".transfer-row")).toHaveLength(2);
  const toggle = container.querySelector<HTMLButtonElement>(".toggle-transfers")!;
  toggle.click();
  expect(container.querySelector<HTMLElement>(".transfer-list")!.hidden).toBe(true);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  toggle.click();
  expect(container.querySelector<HTMLElement>(".transfer-list")!.hidden).toBe(false);

  const clear = container.querySelector<HTMLButtonElement>(".clear-transfers")!;
  expect(clear.disabled).toBe(false);
  clear.click();
  expect(container.querySelectorAll(".transfer-row")).toHaveLength(1);
  expect(container.textContent).toContain("running.txt");
  expect(clear.disabled).toBe(true);

  await vi.waitFor(() => expect(listeners.has("tauri://drag-enter")).toBe(true));
  listeners.get("tauri://drag-enter")!({ payload: {} });
  const overlay = document.querySelector<HTMLElement>(".drop-overlay")!;
  expect(overlay.hidden).toBe(false);
  expect(overlay.textContent).toContain("/srv");
  listeners.get("tauri://drag-leave")!({ payload: {} });
  expect(overlay.hidden).toBe(true);

  panel.dispose();
  container.remove();
});
