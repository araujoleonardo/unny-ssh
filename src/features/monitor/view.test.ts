// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

vi.mock("../../ipc/monitor", () => ({
  snapshot: vi.fn(),
}));

import * as api from "../../ipc/monitor";
import type { SessionInfo } from "../../ipc/contracts";
import {
  MonitorPanel,
  formatBytes,
  formatUptime,
  usageTone,
} from "./view";

const connectedSession: SessionInfo = {
  id: "sess-1",
  generation: 1,
  profile: {
    id: "prof-1",
    name: "Prod API",
    host: "10.0.0.10",
    port: 22,
    username: "ops",
    authMode: "agent",
    initialDirectory: null,
  },
  state: "connected",
  errorCode: null,
  errorMessage: null,
  challenge: null,
  sftp: true,
};

const sampleSnapshot: api.SystemSnapshot = {
  collectedAtMs: 1700000000000,
  hostname: "prod-api-01",
  os: "Linux 6.8.0 x86_64",
  uptimeSeconds: 93780,
  cpu: {
    model: "AMD EPYC 7763",
    cores: 8,
    usagePercent: 42.5,
    userPercent: 30.0,
    systemPercent: 12.5,
    iowaitPercent: 1.2,
    loadAverage: [1.1, 0.9, 0.7],
  },
  memory: {
    totalBytes: 16 * 1024 ** 3,
    usedBytes: 12 * 1024 ** 3,
    availableBytes: 4 * 1024 ** 3,
    freeBytes: 1 * 1024 ** 3,
    cachedBytes: 3 * 1024 ** 3,
    usagePercent: 75.0,
    swapTotalBytes: 2 * 1024 ** 3,
    swapUsedBytes: 512 * 1024 ** 2,
    swapUsagePercent: 25.0,
  },
  storage: {
    totalBytes: 200 * 1024 ** 3,
    usedBytes: 184 * 1024 ** 3,
    availableBytes: 16 * 1024 ** 3,
    usagePercent: 92.0,
    disks: [
      {
        filesystem: "/dev/nvme0n1p1",
        mountPoint: "/",
        totalBytes: 100 * 1024 ** 3,
        usedBytes: 92 * 1024 ** 3,
        availableBytes: 8 * 1024 ** 3,
        usagePercent: 92.0,
      },
      {
        filesystem: "/dev/nvme1n1",
        mountPoint: "/mnt/data",
        totalBytes: 100 * 1024 ** 3,
        usedBytes: 92 * 1024 ** 3,
        availableBytes: 8 * 1024 ** 3,
        usagePercent: 92.0,
      },
    ],
  },
};

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

test("formatting helpers and usage tones", () => {
  expect(formatBytes(0)).toBe("0 B");
  expect(formatBytes(1536)).toBe("1.50 KiB");
  expect(formatBytes(16 * 1024 ** 3)).toBe("16.0 GiB");
  expect(formatUptime(93780)).toBe("1d 2h 3m");
  expect(formatUptime(null)).toBe("Indisponível");
  expect(usageTone(40)).toBe("running");
  expect(usageTone(75)).toBe("warning");
  expect(usageTone(92)).toBe("stopped");
  expect(usageTone(null)).toBe("neutral");
});

test("MonitorPanel loads snapshot and switches between overview, cpu, memory and storage views", async () => {
  vi.mocked(api.snapshot).mockResolvedValue(sampleSnapshot);
  const host = document.createElement("div");
  const panel = new MonitorPanel(1, host, vi.fn());
  panel.show(connectedSession, true);

  await vi.waitFor(() =>
    expect(host.querySelectorAll(".monitor-card")).toHaveLength(3),
  );

  expect(api.snapshot).toHaveBeenCalledWith(1, "sess-1");
  expect(host.textContent).toContain("prod-api-01");
  expect(host.textContent).toContain("42.5%");
  expect(host.textContent).toContain("75.0%");
  expect(host.textContent).toContain("92.0%");

  host.querySelector<HTMLButtonElement>('[data-section="cpu"]')!.click();
  expect(host.textContent).toContain("AMD EPYC 7763");
  expect(host.querySelector(".monitor-sparkline svg")).not.toBeNull();

  host.querySelector<HTMLButtonElement>('[data-section="memory"]')!.click();
  expect(host.textContent).toContain("Memória Swap");

  host.querySelector<HTMLButtonElement>('[data-section="storage"]')!.click();
  expect(host.querySelectorAll(".monitor-disk-card")).toHaveLength(2);

  const filter = host.querySelector<HTMLInputElement>(".monitor-filter")!;
  expect(filter.hidden).toBe(false);
  filter.value = "/mnt/data";
  filter.dispatchEvent(new Event("input"));
  expect(host.querySelectorAll(".monitor-disk-card")).toHaveLength(1);

  panel.dispose();
});
