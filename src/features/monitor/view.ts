import * as api from "../../ipc/monitor";
import type { SessionInfo } from "../../ipc/contracts";
import { safeError } from "../../ipc/client";
import { icon } from "../../ui/icons";

export type MonitorSection = "overview" | "cpu" | "memory" | "storage";

export function usageTone(
  percent: number | null | undefined,
): "running" | "warning" | "stopped" | "neutral" {
  if (percent === null || percent === undefined || !Number.isFinite(percent))
    return "neutral";
  if (percent >= 90) return "stopped";
  if (percent >= 75) return "warning";
  return "running";
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  const decimals = index === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[index]}`;
}

export function formatUptime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0)
    return "Indisponível";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return parts.join(" ");
}

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "—";
  return `${value.toFixed(1)}%`;
}

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

type Context = {
  section: MonitorSection;
  snapshot?: api.SystemSnapshot;
  cpuHistory: number[];
  memHistory: number[];
  query: string;
  message: string;
  busy: boolean;
};

const MAX_HISTORY = 24;

export class MonitorPanel {
  private session?: SessionInfo;
  private alive = true;
  private visible = false;
  private intervalMs = 5000;
  private timer?: ReturnType<typeof setInterval>;
  private contexts = new Map<string, Context>();

  constructor(
    private generation: number,
    private host: HTMLElement,
    private report: (s: string) => void,
  ) {
    host.innerHTML =
      '<div class="docker-intro monitor-intro"><p class="eyebrow">MONITOR DE SISTEMA</p><p class="muted monitor-owner"></p></div>' +
      '<nav class="docker-nav monitor-nav" aria-label="Seções do monitor">' +
      '<button type="button" data-section="overview">Visão geral</button>' +
      '<button type="button" data-section="cpu">CPU</button>' +
      '<button type="button" data-section="memory">Memória RAM</button>' +
      '<button type="button" data-section="storage">Armazenamento</button>' +
      "</nav>" +
      '<div class="docker-toolbar monitor-toolbar">' +
      '<input class="monitor-filter" aria-label="Filtrar pontos de montagem" placeholder="Filtrar partição ou ponto de montagem" hidden>' +
      '<label class="monitor-interval"><span>Atualização:</span><select aria-label="Intervalo de atualização"><option value="0">Manual</option><option value="3000">3s</option><option value="5000" selected>5s</option><option value="10000">10s</option></select></label>' +
      '<button type="button" class="refresh">Atualizar</button>' +
      "</div>" +
      '<p class="docker-message monitor-message" role="status"></p>' +
      '<div class="monitor-content"></div>';

    host
      .querySelectorAll<HTMLButtonElement>("[data-section]")
      .forEach((button) => {
        button.onclick = () => {
          const ctx = this.current();
          if (!ctx) return;
          ctx.section = button.dataset.section as MonitorSection;
          this.draw();
        };
      });

    host.querySelector<HTMLInputElement>(".monitor-filter")!.oninput = (e) => {
      const ctx = this.current();
      if (!ctx) return;
      ctx.query = (e.target as HTMLInputElement).value;
      this.drawContent(ctx);
    };

    host.querySelector<HTMLSelectElement>(".monitor-interval select")!.onchange =
      (e) => {
        this.intervalMs = Number((e.target as HTMLSelectElement).value) || 0;
        this.syncTimer();
      };

    host.querySelector<HTMLButtonElement>(".refresh")!.onclick = () =>
      void this.refresh(true);
  }

  private current() {
    return this.session && this.contexts.get(this.session.id);
  }

  private syncTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (
      !this.alive ||
      !this.visible ||
      this.intervalMs <= 0 ||
      this.session?.state !== "connected"
    )
      return;
    this.timer = setInterval(() => {
      if (this.alive && this.visible && this.session?.state === "connected") {
        void this.refresh(false);
      }
    }, this.intervalMs);
  }

  show(session?: SessionInfo, visible = this.visible) {
    const changedVisibility = this.visible !== visible;
    const changedSession = this.session?.id !== session?.id;
    const becameConnected =
      this.session?.state !== "connected" && session?.state === "connected";
    this.session = session;
    this.visible = visible;
    if (session && !this.contexts.has(session.id)) {
      this.contexts.set(session.id, {
        section: "overview",
        cpuHistory: [],
        memHistory: [],
        query: "",
        message: "",
        busy: false,
      });
    }
    this.draw();
    this.syncTimer();
    const ctx = this.current();
    if (
      visible &&
      session?.state === "connected" &&
      ctx &&
      !ctx.busy &&
      (!ctx.snapshot || changedVisibility || changedSession || becameConnected)
    ) {
      void this.refresh(false);
    }
  }

  async refresh(notifyError = true) {
    const session = this.session;
    if (!this.alive || session?.state !== "connected") return;
    const ctx = this.contexts.get(session.id);
    if (!ctx || ctx.busy) return;
    ctx.busy = true;
    this.draw();
    try {
      const data = await api.snapshot(this.generation, session.id);
      if (!this.alive) return;
      const target = this.contexts.get(session.id);
      if (!target) return;
      target.snapshot = data;
      if (data.cpu.usagePercent !== null) {
        target.cpuHistory.push(data.cpu.usagePercent);
        if (target.cpuHistory.length > MAX_HISTORY) target.cpuHistory.shift();
      }
      if (data.memory.totalBytes > 0) {
        target.memHistory.push(data.memory.usagePercent);
        if (target.memHistory.length > MAX_HISTORY) target.memHistory.shift();
      }
      target.message = `Atualizado às ${formatTime(data.collectedAtMs)} · ${data.hostname} · ${data.os}`;
    } catch (error) {
      if (!this.alive) return;
      const target = this.contexts.get(session.id);
      const message = safeError(error);
      if (target) target.message = message;
      if (notifyError) this.report(message);
    } finally {
      const target = this.contexts.get(session.id);
      if (target) target.busy = false;
      this.draw();
    }
  }

  private draw() {
    if (!this.alive) return;
    const ctx = this.current();
    const connected = this.session?.state === "connected";

    this.host.querySelector(".monitor-owner")!.textContent = this.session
      ? `${this.session.profile.name} · ${this.session.profile.username}@${this.session.profile.host}:${this.session.profile.port}`
      : "Conecte uma sessão SSH para monitorar CPU, memória RAM e armazenamento.";

    this.host.querySelector(".monitor-message")!.textContent = !this.session
      ? "Nenhuma sessão SSH selecionada."
      : !connected
        ? "Sessão desconectada. Reconecte para atualizar as métricas do servidor."
        : ctx?.busy && !ctx.snapshot
          ? "Coletando métricas do servidor…"
          : (ctx?.message ?? "");

    const filterInput =
      this.host.querySelector<HTMLInputElement>(".monitor-filter")!;
    filterInput.hidden = ctx?.section !== "storage";
    if (ctx && filterInput.value !== ctx.query) filterInput.value = ctx.query;

    const refreshBtn = this.host.querySelector<HTMLButtonElement>(".refresh")!;
    refreshBtn.disabled = !connected || !!ctx?.busy;

    const intervalSelect = this.host.querySelector<HTMLSelectElement>(
      ".monitor-interval select",
    )!;
    intervalSelect.disabled = !connected;

    this.host
      .querySelectorAll<HTMLButtonElement>("[data-section]")
      .forEach((b) => {
        b.disabled = !this.session;
        b.setAttribute("aria-pressed", String(b.dataset.section === ctx?.section));
      });

    if (ctx) this.drawContent(ctx);
    else this.host.querySelector(".monitor-content")!.replaceChildren();
  }

  private drawContent(ctx: Context) {
    const container = this.host.querySelector(".monitor-content")!;
    container.replaceChildren();
    if (!this.session) return;

    const snap = ctx.snapshot;
    if (!snap) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent =
        this.session.state === "connected"
          ? ctx.busy
            ? "Aguardando dados do servidor…"
            : "Use Atualizar para coletar as métricas deste servidor."
          : "Conecte este servidor para visualizar CPU, RAM e armazenamento.";
      container.append(empty);
      return;
    }

    if (ctx.section === "overview") {
      container.append(this.buildHostStrip(snap));
      const grid = document.createElement("div");
      grid.className = "monitor-cards";
      grid.append(
        this.buildCpuOverviewCard(snap, () => {
          ctx.section = "cpu";
          this.draw();
        }),
        this.buildMemoryOverviewCard(snap, () => {
          ctx.section = "memory";
          this.draw();
        }),
        this.buildStorageOverviewCard(snap, () => {
          ctx.section = "storage";
          this.draw();
        }),
      );
      container.append(grid);
    } else if (ctx.section === "cpu") {
      container.append(this.buildCpuDetail(snap, ctx.cpuHistory));
    } else if (ctx.section === "memory") {
      container.append(this.buildMemoryDetail(snap, ctx.memHistory));
    } else if (ctx.section === "storage") {
      container.append(this.buildStorageDetail(snap, ctx.query));
    }
  }

  private buildHostStrip(snap: api.SystemSnapshot): HTMLElement {
    const strip = document.createElement("div");
    strip.className = "monitor-strip";
    const items: [string, string][] = [
      ["Host", snap.hostname],
      ["Sistema", snap.os],
      ["Tempo ativo", formatUptime(snap.uptimeSeconds)],
      [
        "Carga média",
        snap.cpu.loadAverage
          ? snap.cpu.loadAverage.map((v) => v.toFixed(2)).join(" · ")
          : "—",
      ],
    ];
    for (const [label, value] of items) {
      const cell = document.createElement("div");
      cell.className = "monitor-strip-item";
      const k = document.createElement("span");
      k.className = "monitor-label";
      k.textContent = label;
      const v = document.createElement("strong");
      v.textContent = value;
      cell.append(k, v);
      strip.append(cell);
    }
    return strip;
  }

  private createProgressBar(percent: number | null): HTMLElement {
    const track = document.createElement("div");
    track.className = "monitor-bar";
    const fill = document.createElement("div");
    const clamped =
      percent !== null && Number.isFinite(percent)
        ? Math.min(100, Math.max(0, percent))
        : 0;
    fill.className = `monitor-bar-fill tone-${usageTone(percent)}`;
    fill.style.width = `${clamped}%`;
    track.append(fill);
    return track;
  }

  private createSparkline(history: number[], label: string): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "monitor-sparkline";
    const caption = document.createElement("div");
    caption.className = "monitor-sparkline-header";
    const title = document.createElement("span");
    title.textContent = label;
    const count = document.createElement("small");
    count.textContent = `${history.length} amostras`;
    caption.append(title, count);

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 240 48");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");

    if (history.length > 0) {
      const step = history.length > 1 ? 240 / (history.length - 1) : 240;
      const points = history
        .map((val, idx) => {
          const x = history.length === 1 ? 0 : idx * step;
          const y = 46 - (Math.min(100, Math.max(0, val)) / 100) * 42;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");

      const area = document.createElementNS(svgNS, "polygon");
      const lastX = history.length === 1 ? 240 : 240;
      const areaPoints =
        history.length === 1
          ? `0,${46 - (Math.min(100, Math.max(0, history[0])) / 100) * 42} 240,${46 - (Math.min(100, Math.max(0, history[0])) / 100) * 42} 240,48 0,48`
          : `${points} ${lastX},48 0,48`;
      area.setAttribute("points", areaPoints);
      area.setAttribute("class", "sparkline-area");

      const polyline = document.createElementNS(svgNS, "polyline");
      polyline.setAttribute(
        "points",
        history.length === 1
          ? `0,${46 - (Math.min(100, Math.max(0, history[0])) / 100) * 42} 240,${46 - (Math.min(100, Math.max(0, history[0])) / 100) * 42}`
          : points,
      );
      polyline.setAttribute("class", "sparkline-line");
      svg.append(area, polyline);
    }

    wrapper.append(caption, svg);
    return wrapper;
  }

  private createCardHeader(
    iconName: string,
    titleText: string,
    badgeText: string,
    tone: ReturnType<typeof usageTone>,
  ): HTMLElement {
    const heading = document.createElement("div");
    heading.className = "docker-resource-heading monitor-card-heading";
    const left = document.createElement("div");
    left.className = "monitor-card-title";
    left.innerHTML = icon(iconName);
    const h2 = document.createElement("h2");
    h2.textContent = titleText;
    left.append(h2);

    const badge = document.createElement("span");
    badge.className = `resource-state state-${tone}`;
    badge.textContent = badgeText;
    heading.append(left, badge);
    return heading;
  }

  private createMetricList(rows: [string, string][]): HTMLElement {
    const dl = document.createElement("dl");
    dl.className = "monitor-kv";
    for (const [label, value] of rows) {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      dl.append(dt, dd);
    }
    return dl;
  }

  private buildCpuOverviewCard(
    snap: api.SystemSnapshot,
    onOpen: () => void,
  ): HTMLElement {
    const card = document.createElement("article");
    card.className = "docker-resource monitor-card";
    const { cpu } = snap;
    card.append(
      this.createCardHeader(
        "cpu",
        "CPU",
        formatPercent(cpu.usagePercent),
        usageTone(cpu.usagePercent),
      ),
      this.createProgressBar(cpu.usagePercent),
      this.createMetricList([
        ["Núcleos", cpu.cores ? `${cpu.cores} vCPU` : "—"],
        [
          "Carga (1/5/15m)",
          cpu.loadAverage
            ? cpu.loadAverage.map((v) => v.toFixed(2)).join(" / ")
            : "—",
        ],
        ["Usuário / Sistema", `${formatPercent(cpu.userPercent)} / ${formatPercent(cpu.systemPercent)}`],
        ["Modelo", cpu.model ?? "—"],
      ]),
    );
    const footer = document.createElement("div");
    footer.className = "docker-actions";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Ver detalhes de CPU";
    btn.onclick = onOpen;
    footer.append(btn);
    card.append(footer);
    return card;
  }

  private buildMemoryOverviewCard(
    snap: api.SystemSnapshot,
    onOpen: () => void,
  ): HTMLElement {
    const card = document.createElement("article");
    card.className = "docker-resource monitor-card";
    const { memory } = snap;
    const pct = memory.totalBytes > 0 ? memory.usagePercent : null;
    card.append(
      this.createCardHeader(
        "memory",
        "Memória RAM",
        formatPercent(pct),
        usageTone(pct),
      ),
      this.createProgressBar(pct),
      this.createMetricList([
        [
          "Em uso",
          memory.totalBytes > 0
            ? `${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}`
            : "Indisponível",
        ],
        ["Disponível", formatBytes(memory.availableBytes)],
        ["Cache / Buffers", formatBytes(memory.cachedBytes)],
        [
          "Swap",
          memory.swapTotalBytes > 0
            ? `${formatBytes(memory.swapUsedBytes)} / ${formatBytes(memory.swapTotalBytes)} (${formatPercent(memory.swapUsagePercent)})`
            : "Desativado",
        ],
      ]),
    );
    const footer = document.createElement("div");
    footer.className = "docker-actions";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Ver detalhes de RAM";
    btn.onclick = onOpen;
    footer.append(btn);
    card.append(footer);
    return card;
  }

  private buildStorageOverviewCard(
    snap: api.SystemSnapshot,
    onOpen: () => void,
  ): HTMLElement {
    const card = document.createElement("article");
    card.className = "docker-resource monitor-card";
    const { storage } = snap;
    const pct = storage.totalBytes > 0 ? storage.usagePercent : null;
    const rootDisk = storage.disks.find((d) => d.mountPoint === "/") ?? storage.disks[0];
    card.append(
      this.createCardHeader(
        "storage",
        "Armazenamento",
        formatPercent(pct),
        usageTone(pct),
      ),
      this.createProgressBar(pct),
      this.createMetricList([
        [
          "Total usado",
          storage.totalBytes > 0
            ? `${formatBytes(storage.usedBytes)} / ${formatBytes(storage.totalBytes)}`
            : "Indisponível",
        ],
        ["Disponível", formatBytes(storage.availableBytes)],
        ["Partições montadas", String(storage.disks.length)],
        [
          "Raiz / principal",
          rootDisk
            ? `${rootDisk.mountPoint} (${formatPercent(rootDisk.usagePercent)})`
            : "—",
        ],
      ]),
    );
    const footer = document.createElement("div");
    footer.className = "docker-actions";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Ver discos e partições";
    btn.onclick = onOpen;
    footer.append(btn);
    card.append(footer);
    return card;
  }

  private buildCpuDetail(
    snap: api.SystemSnapshot,
    history: number[],
  ): HTMLElement {
    const frag = document.createDocumentFragment();
    const { cpu } = snap;
    const card = document.createElement("article");
    card.className = "docker-resource monitor-detail-card";
    card.append(
      this.createCardHeader(
        "cpu",
        "Processador (CPU)",
        formatPercent(cpu.usagePercent),
        usageTone(cpu.usagePercent),
      ),
      this.createProgressBar(cpu.usagePercent),
      this.createSparkline(history, "Histórico recente de uso de CPU (%)"),
      this.createMetricList([
        ["Modelo", cpu.model ?? "Não informado"],
        ["Núcleos lógicos", cpu.cores ? String(cpu.cores) : "—"],
        ["Usuário", formatPercent(cpu.userPercent)],
        ["Sistema (kernel)", formatPercent(cpu.systemPercent)],
        ["I/O Wait", formatPercent(cpu.iowaitPercent)],
        [
          "Load Average (1m / 5m / 15m)",
          cpu.loadAverage
            ? cpu.loadAverage.map((v) => v.toFixed(2)).join(" · ")
            : "—",
        ],
      ]),
    );
    frag.append(card);
    const wrapper = document.createElement("div");
    wrapper.append(frag);
    return wrapper;
  }

  private buildMemoryDetail(
    snap: api.SystemSnapshot,
    history: number[],
  ): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "monitor-stack";
    const { memory } = snap;
    const ramPct = memory.totalBytes > 0 ? memory.usagePercent : null;

    const ramCard = document.createElement("article");
    ramCard.className = "docker-resource monitor-detail-card";
    ramCard.append(
      this.createCardHeader(
        "memory",
        "Memória RAM",
        formatPercent(ramPct),
        usageTone(ramPct),
      ),
      this.createProgressBar(ramPct),
      this.createSparkline(history, "Histórico recente de uso de RAM (%)"),
      this.createMetricList([
        ["Total instalado", formatBytes(memory.totalBytes)],
        ["Em uso", formatBytes(memory.usedBytes)],
        ["Disponível", formatBytes(memory.availableBytes)],
        ["Livre (MemFree)", formatBytes(memory.freeBytes)],
        ["Cache / Buffers", formatBytes(memory.cachedBytes)],
      ]),
    );

    const swapCard = document.createElement("article");
    swapCard.className = "docker-resource monitor-detail-card";
    const swapPct =
      memory.swapTotalBytes > 0 ? memory.swapUsagePercent : null;
    swapCard.append(
      this.createCardHeader(
        "memory",
        "Memória Swap",
        memory.swapTotalBytes > 0 ? formatPercent(swapPct) : "Desativado",
        usageTone(swapPct),
      ),
      this.createProgressBar(swapPct),
      this.createMetricList([
        ["Total de Swap", formatBytes(memory.swapTotalBytes)],
        ["Swap em uso", formatBytes(memory.swapUsedBytes)],
        [
          "Swap livre",
          formatBytes(
            Math.max(0, memory.swapTotalBytes - memory.swapUsedBytes),
          ),
        ],
      ]),
    );

    wrapper.append(ramCard, swapCard);
    return wrapper;
  }

  private buildStorageDetail(
    snap: api.SystemSnapshot,
    query: string,
  ): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "monitor-stack";
    const { storage } = snap;
    const pct = storage.totalBytes > 0 ? storage.usagePercent : null;

    const summary = document.createElement("article");
    summary.className = "docker-resource monitor-detail-card";
    summary.append(
      this.createCardHeader(
        "storage",
        "Resumo de armazenamento",
        formatPercent(pct),
        usageTone(pct),
      ),
      this.createProgressBar(pct),
      this.createMetricList([
        ["Capacidade total", formatBytes(storage.totalBytes)],
        ["Espaço usado", formatBytes(storage.usedBytes)],
        ["Espaço disponível", formatBytes(storage.availableBytes)],
        ["Volumes / partições", String(storage.disks.length)],
      ]),
    );
    wrapper.append(summary);

    const normalized = query.trim().toLocaleLowerCase();
    const filtered = storage.disks.filter(
      (d) =>
        !normalized ||
        `${d.mountPoint} ${d.filesystem}`
          .toLocaleLowerCase()
          .includes(normalized),
    );

    if (!filtered.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = storage.disks.length
        ? "Nenhuma partição corresponde ao filtro."
        : "Nenhuma partição física encontrada.";
      wrapper.append(empty);
      return wrapper;
    }

    const list = document.createElement("div");
    list.className = "monitor-disk-list";
    for (const disk of filtered) {
      const row = document.createElement("article");
      row.className = "docker-resource monitor-disk-card";
      const heading = document.createElement("div");
      heading.className = "docker-resource-heading";
      const title = document.createElement("h2");
      title.textContent = disk.mountPoint;
      const badge = document.createElement("span");
      badge.className = `resource-state state-${usageTone(disk.usagePercent)}`;
      badge.textContent = formatPercent(disk.usagePercent);
      heading.append(title, badge);

      const fs = document.createElement("code");
      fs.textContent = disk.filesystem;

      const meta = document.createElement("p");
      meta.textContent = `${formatBytes(disk.usedBytes)} usados de ${formatBytes(disk.totalBytes)} · ${formatBytes(disk.availableBytes)} disponíveis`;

      row.append(heading, fs, this.createProgressBar(disk.usagePercent), meta);
      list.append(row);
    }
    wrapper.append(list);
    return wrapper;
  }

  closeSession(sessionId: string) {
    this.contexts.delete(sessionId);
    if (this.session?.id === sessionId) {
      this.session = undefined;
      this.syncTimer();
      this.draw();
    }
  }

  dispose() {
    this.alive = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
