import { brand } from "../../ui/brand";
import { appInfo, fallbackAppInfo, type AppInfo } from "../../ipc/client";

export type AboutTab = "about" | "shortcuts";

function formatOs(os: string, arch: string): string {
  const labels: Record<string, string> = {
    macos: "macOS",
    linux: "Linux",
    windows: "Windows",
    web: "Prévia no navegador",
  };
  const label = labels[os] ?? os;
  return arch && arch !== "browser" ? `${label} (${arch})` : label;
}

export function showAboutDialog(
  root: HTMLElement,
  initialTab: AboutTab = "about",
  copyText?: (text: string) => Promise<void>,
  onNotice?: (message: string) => void,
) {
  const existing = root.querySelector<HTMLDialogElement>("dialog.about-dialog");
  if (existing?.open) {
    existing
      .querySelector<HTMLButtonElement>(`[data-about-tab="${initialTab}"]`)
      ?.click();
    return existing;
  }

  const returnFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const isMac = navigator.userAgent.includes("Mac");
  const mod = isMac ? "Cmd" : "Ctrl";

  const dialog = document.createElement("dialog");
  dialog.className = "about-dialog";
  dialog.setAttribute("aria-label", "Sobre o UnnySSH");
  dialog.innerHTML =
    '<button type="button" class="dialog-close" aria-label="Fechar diálogo">×</button>' +
    '<div class="about-header">' +
    `<div class="about-logo">${brand("compact")}</div>` +
    '<div class="about-title-group">' +
    '<div class="about-title-row"><h1 id="about-name">UnnySSH</h1><span class="about-version" id="about-version">v0.2.1</span></div>' +
    '<p class="muted" id="about-description"></p>' +
    "</div>" +
    "</div>" +
    '<nav class="about-tabs" role="tablist" aria-label="Detalhes do aplicativo">' +
    '<button type="button" role="tab" data-about-tab="about">Detalhes do projeto</button>' +
    '<button type="button" role="tab" data-about-tab="shortcuts">Atalhos de teclado</button>' +
    "</nav>" +
    '<section class="about-panel" data-about-panel="about">' +
    '<dl class="about-details" id="about-details"></dl>' +
    "</section>" +
    '<section class="about-panel" data-about-panel="shortcuts" hidden>' +
    '<dl class="shortcuts-list" id="about-shortcuts"></dl>' +
    "</section>" +
    '<div class="dialog-actions about-actions">' +
    '<button type="button" id="about-copy">Copiar informações</button>' +
    '<button type="button" class="primary" id="about-close">Fechar</button>' +
    "</div>";

  let currentInfo: AppInfo = fallbackAppInfo;

  const renderInfo = (info: AppInfo) => {
    currentInfo = info;
    dialog.querySelector("#about-name")!.textContent = info.name;
    dialog.querySelector("#about-version")!.textContent = `v${info.version}`;
    dialog.querySelector("#about-description")!.textContent = info.description;

    const dl = dialog.querySelector("#about-details")!;
    dl.replaceChildren();
    const rows: [string, string][] = [
      ["Projeto", "unny-ssh (UnnySSH)"],
      ["Versão", info.version],
      ["Plataforma", formatOs(info.os, info.arch)],
      ["Stack", `Tauri ${info.tauriVersion} · Rust + TypeScript + Vite`],
      [
        "Recursos",
        "SSH PTY, SFTP, Editor remoto, Docker/Compose e Monitor de sistema",
      ],
      [
        "Segurança",
        "Cofre local XChaCha20-Poly1305 · Argon2id / Cofre do sistema",
      ],
    ];
    for (const [label, value] of rows) {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      dl.append(dt, dd);
    }
  };

  const shortcutsList = dialog.querySelector("#about-shortcuts")!;
  const shortcuts: [string, string][] = [
    [`${mod}+K`, "Trocar ou buscar conexão"],
    [`${mod}+N`, "Nova conexão SSH"],
    [`${mod}+T`, "Novo terminal na sessão ativa"],
    [`${mod}+1`, "Ir para Início"],
    [`${mod}+2`, "Ir para Docker"],
    [`${mod}+3`, "Ir para Monitor de sistema"],
    [`${mod}+4`, "Ir para Rascunhos"],
    [`${mod}+B`, "Mostrar ou ocultar painel lateral"],
    [`${mod}+J`, "Mostrar ou ocultar terminal"],
    [`${mod}+,`, "Configurações do cofre"],
    [`${mod}+Shift+L`, "Bloquear cofre imediatamente"],
  ];
  for (const [keys, description] of shortcuts) {
    const dt = document.createElement("dt");
    const kbd = document.createElement("kbd");
    kbd.textContent = keys;
    dt.append(kbd);
    const dd = document.createElement("dd");
    dd.textContent = description;
    shortcutsList.append(dt, dd);
  }

  const selectTab = (tab: AboutTab) => {
    dialog
      .querySelectorAll<HTMLButtonElement>("[data-about-tab]")
      .forEach((b) => {
        const active = b.dataset.aboutTab === tab;
        b.setAttribute("aria-selected", String(active));
        b.setAttribute("aria-pressed", String(active));
      });
    dialog
      .querySelectorAll<HTMLElement>("[data-about-panel]")
      .forEach((panel) => {
        panel.hidden = panel.dataset.aboutPanel !== tab;
      });
  };

  dialog
    .querySelectorAll<HTMLButtonElement>("[data-about-tab]")
    .forEach((btn) => {
      btn.onclick = () => selectTab(btn.dataset.aboutTab as AboutTab);
    });

  const copyBtn = dialog.querySelector<HTMLButtonElement>("#about-copy")!;
  copyBtn.onclick = () => {
    const summary = [
      `${currentInfo.name} v${currentInfo.version}`,
      `Plataforma: ${formatOs(currentInfo.os, currentInfo.arch)}`,
      `Runtime: Tauri ${currentInfo.tauriVersion}`,
    ].join("\n");
    const run = copyText
      ? copyText(summary)
      : navigator.clipboard?.writeText
        ? navigator.clipboard.writeText(summary)
        : Promise.reject(new Error("clipboard unavailable"));
    void run
      .then(() => {
        copyBtn.textContent = "Copiado";
        onNotice?.("Informações do aplicativo copiadas.");
      })
      .catch(() => {
        onNotice?.("Não foi possível copiar as informações.");
      });
  };

  dialog.querySelector<HTMLButtonElement>(".dialog-close")!.onclick = () =>
    dialog.close();
  dialog.querySelector<HTMLButtonElement>("#about-close")!.onclick = () =>
    dialog.close();
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.onclose = () => {
    dialog.remove();
    if (returnFocus?.isConnected) returnFocus.focus();
  };

  renderInfo(fallbackAppInfo);
  selectTab(initialTab);
  root.append(dialog);
  dialog.showModal();

  void appInfo().then((info) => {
    if (dialog.isConnected) renderInfo(info);
  });

  return dialog;
}
