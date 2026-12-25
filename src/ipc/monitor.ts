import { invoke } from "@tauri-apps/api/core";

export interface CpuMetrics {
  model: string | null;
  cores: number | null;
  usagePercent: number | null;
  userPercent: number | null;
  systemPercent: number | null;
  iowaitPercent: number | null;
  loadAverage: [number, number, number] | null;
}

export interface MemoryMetrics {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  freeBytes: number;
  cachedBytes: number;
  usagePercent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  swapUsagePercent: number;
}

export interface DiskEntry {
  filesystem: string;
  mountPoint: string;
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number;
}

export interface StorageMetrics {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number;
  disks: DiskEntry[];
}

export interface SystemSnapshot {
  collectedAtMs: number;
  hostname: string;
  os: string;
  uptimeSeconds: number | null;
  cpu: CpuMetrics;
  memory: MemoryMetrics;
  storage: StorageMetrics;
}

export const snapshot = (generation: number, sessionId: string) =>
  invoke<SystemSnapshot>("monitor_snapshot", {
    request: { generation, sessionId },
  });
