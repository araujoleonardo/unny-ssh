import { brand } from "../ui/brand";
import {
  ConnectionPicker,
  createConnectionBadge,
} from "../features/connections/picker";
import { icon } from "../ui/icons";
import { Popup } from "../ui/popup";
import { ToastCenter } from "../ui/toast";
import { DockerPanel } from "../features/docker/view";
import { MonitorPanel } from "../features/monitor/view";
import { showAboutDialog, type AboutTab } from "../features/about/dialog";
import {
  draftsList,
  draftRemove,
  draftRead,
  type DraftInfo,
} from "../ipc/lifecycle";
import { lockMinutes } from "./lifecycle";
import { FileBrowser } from "../features/files/browser";
import type { EditorPool } from "../features/editor/live";
import { TransferPanel } from "../features/transfers/view";
import { choose } from "../features/files/dialogs";
import * as api from "../ipc/connections";
import { safeError } from "../ipc/client";
import type { Profile, SessionInfo, CredentialInput } from "../ipc/contracts";
import {
  editProfile,
  showProfileDetails,
  transientCredential,
  removeProfile,
  hostConfirmation,
} from "../features/connections/dialogs";
import { readLayout, saveLayout, bindDivider, defaults } from "./layout";
import type { TerminalPool } from "../features/terminal/live";
const states: Record<SessionInfo["state"], string> = {
  connecting: "Conectando",
  host_pending: "Confirmar identidade",
  connected: "Conectado",
  disconnected: "Desconectado",
  error: "Erro",
};
export function mountWorkspace(
  root: HTMLElement,
  generation: number,
  onVault: () => void,
  onLock: () => void,
  onAbout?: (tab?: AboutTab) => void,
) {
  let alive = true,
    profiles: Profile[] = [],
    sessions: SessionInfo[] = [],
    selected: string | undefined,
    active: string | undefined,
    polling = false;
  let pool: TerminalPool | undefined;
  const automatic = new Set<string>(),
    challenges = new Set<string>();
  let currentView = "overview";
  let sidebarMode: "files" | "connections" = "connections";
  const isMac = navigator.userAgent.includes("Mac");
  const mod = isMac ? "Cmd" : "Ctrl";
  root.innerHTML = `<div class="workspace live-workspace">
    <header class="topbar" data-tauri-drag-region><div class="connection-picker"><button id="connection-switcher" class="connection-switcher" aria-haspopup="menu" aria-expanded="false" aria-controls="connection-popover">${brand("mark", true)}<span id="active-name">Conexões</span></button><div id="connection-popover" role="menu" aria-label="Selecionar conexão" hidden></div></div><span class="server-badge" id="active-address" data-tauri-drag-region></span><label class="idle-setting" title="Bloquear após inatividade">${icon("lock")}<select id="lock-minutes" aria-label="Minutos de inatividade"><option>1</option><option>5</option><option>15</option><option>30</option><option>60</option><option>120</option><option>240</option></select><span>min</span></label><button id="vault-menu" title="Configurações do cofre e bloqueio" aria-label="Configurações do cofre">${icon("settings")}</button><button id="lock" title="Bloquear cofre (${mod}+Shift+L)">${icon("lock")}<span>Bloquear</span></button></header>
    <nav class="rail" aria-label="Ferramentas"><button id="connections-tool" aria-label="Mostrar ou ocultar conexões" title="Conexões (${mod}+B)" aria-pressed="true">${icon("folder")}</button><button id="overview-tool" aria-label="Visão geral" title="Início (${mod}+1)" aria-pressed="true">${icon("home")}</button><button id="docker-tool" aria-label="Docker" title="Docker (${mod}+2)" aria-pressed="false">${icon("docker")}</button><button id="monitor-tool" aria-label="Monitor de sistema" title="Monitor de sistema (${mod}+3)" aria-pressed="false">${icon("monitor")}</button><div class="rail-bottom"><button id="terminal-tool" aria-label="Mostrar ou ocultar terminal" title="Terminal (${mod}+J)" aria-pressed="true">${icon("terminal")}</button><button id="restore" aria-label="Restaurar layout" title="Restaurar layout">${icon("restore")}</button></div></nav>
    <aside class="sidebar island" aria-label="Conexões e arquivos"><section id="connections-panel" class="side-panel"><div class="panel-heading"><h2>Conexões</h2><span class="count" id="profile-count">0</span><button id="show-files" aria-label="Voltar aos arquivos" title="Voltar aos arquivos">${icon("folder")}</button><button id="new-profile" aria-label="Nova conexão" title="Nova conexão (${mod}+N)">${icon("plus")}</button></div><label class="search">${icon("search")}<input id="search" placeholder="Pesquisar conexões" aria-label="Pesquisar conexões"></label><div class="profile-backup-actions"><button id="import-profiles">${icon("upload")}Importar JSON</button><button id="export-profiles">${icon("download")}Exportar JSON</button></div><div id="connection-list" role="group" aria-label="Conexões salvas"></div><p id="profiles-empty" class="empty" role="status">Carregando conexões…</p></section><section id="files-panel" class="side-panel" hidden><div class="files-heading"><h2>Arquivos</h2><span class="context-label" id="files-context">Sem sessão</span><button id="show-connections" aria-label="Mostrar conexões salvas" title="Conexões salvas">${icon("connection")}</button></div><div id="file-browser"></div></section></aside>
    <div id="sidebar-divider" class="divider vertical" role="separator" tabindex="0" aria-label="Largura do painel lateral" aria-orientation="vertical" aria-valuemin="190" aria-valuemax="420"></div>
    <main class="center"><section class="editor-island island" aria-label="Área de trabalho"><div class="editor-tabs"><div id="document-tabs"></div><div class="workspace-tools"><button id="drafts-tab">Rascunhos</button></div><span class="context-label" id="editor-context" hidden>Sem sessão</span></div><div class="session-overview" id="overview"><div class="welcome-brand">${brand("compact")}</div><h1 id="session-title">Abra uma conexão.</h1><p class="muted" id="session-detail">Cadastre um servidor e abra uma sessão SSH para trabalhar no terminal.</p><p id="session-error" role="alert"></p><div class="overview-actions"><button class="primary" id="connect-selected">Nova conexão</button><button id="disconnect" disabled>Desconectar</button><button id="close-session" hidden>Fechar sessão</button></div><div class="overview-quick-actions" id="overview-quick-actions" hidden><button type="button" id="quick-terminal">${icon("terminal")}<span><strong>Terminal</strong><small>Abrir nova aba PTY</small></span></button><button type="button" id="quick-docker">${icon("docker")}<span><strong>Docker</strong><small>Containers e Compose</small></span></button><button type="button" id="quick-monitor">${icon("monitor")}<span><strong>Monitor de sistema</strong><small>CPU, RAM e discos</small></span></button><button type="button" id="quick-shortcuts">${icon("info")}<span><strong>Sobre e atalhos</strong><small>Detalhes do UnnySSH</small></span></button></div></div><div id="documents-view" hidden><div id="document-editor"></div></div><div id="transfer-panel" hidden></div><div id="drafts-view" class="session-overview" hidden><p class="eyebrow">TRABALHO PROTEGIDO</p><h1>Rascunhos recuperáveis.</h1><p class="muted">Conecte o perfil original para recuperar em uma aba. Nada é gravado no servidor automaticamente.</p><div id="draft-list"></div></div><div id="docker-view" class="docker-live" hidden></div><div id="monitor-view" class="monitor-live" hidden></div></section></main>
    <div id="terminal-divider" class="divider horizontal" role="separator" tabindex="0" aria-label="Altura do terminal" aria-orientation="horizontal" aria-valuemin="140" aria-valuemax="460"></div>
    <section class="terminal-island island" aria-label="Terminal"><div class="panel-heading"><h2>Terminal <span class="muted" id="terminal-context">/ sem sessão</span></h2><div class="terminal-actions"><button id="new-terminal" disabled>+ Terminal</button><button id="copy-terminal" title="Copiar seleção (${isMac ? "Cmd+C" : "Ctrl+Shift+C"})" disabled>Copiar</button><button id="paste-terminal" title="Colar no servidor ativo (${mod}+V)" disabled>Colar</button><button id="interrupt-terminal" title="Enviar Ctrl+C ao servidor ativo" disabled>Ctrl+C</button><button id="hide-terminal" aria-label="Recolher terminal" title="Recolher terminal (${mod}+J)">−</button></div></div><div id="terminal-tabs" class="terminal-tabs" role="group" aria-label="Abas de terminal"></div><div id="terminal-surface" class="terminal-surface terminal-empty"></div></section>
    <footer class="statusbar"><span id="session-status">Sem conexão SSH</span><button type="button" id="notice" class="status-notice" role="status" title="Cofre local protegido">Cofre local protegido</button><button type="button" id="about-button" class="status-about" title="Sobre o UnnySSH e atalhos">SSH / UTF-8 / UnnySSH</button></footer></div>
    <div id="profile-menu" class="profile-context-menu" role="menu" aria-label="Ações da conexão" hidden>
      <button type="button" role="menuitem" data-profile-action="connect">${icon("connection")}Conectar</button>
      <button type="button" role="menuitem" data-profile-action="details">${icon("info")}Ver detalhes</button>
      <button type="button" role="menuitem" data-profile-action="edit">${icon("edit")}Editar</button>
      <button type="button" role="menuitem" data-profile-action="duplicate">${icon("copy")}Duplicar</button>
      <button type="button" role="menuitem" data-profile-action="remove" class="danger">${icon("trash")}Excluir</button>
    </div>`;
  const element = <T extends HTMLElement>(selector: string) =>
    root.querySelector<T>(selector)!;
  const profileMenu = new Popup(element("#profile-menu"));
  const profileList = element("#connection-list");
  profileList.onscroll = () => profileMenu.close(false);
  const copyText = async (text: string) => {
    try {
      await api.clipboardWrite(generation, text);
    } catch {
      if (navigator.clipboard?.writeText)
        await navigator.clipboard.writeText(text);
      else throw new Error("clipboard unavailable");
    }
  };
  const toasts = new ToastCenter(root, copyText);
  let lastNotice = "Cofre local protegido";
  const report = (message: string) => {
    if (!alive) return;
    lastNotice = message;
    const notice = element("#notice");
    notice.textContent = message;
    notice.title = message;
    toasts.show(message);
  };
  element("#notice").onclick = () => {
    if (lastNotice) toasts.show(lastNotice);
  };
  const invoke = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      report(safeError(error));
    }
  };
  const current = () => sessions.find((s) => s.id === active);
  const docker = new DockerPanel(
    generation,
    element("#docker-view"),
    report,
    (session, resource) => {
      layout.terminalHidden = false;
      apply();
      void pool?.open(session, resource);
    },
  );
  const monitor = new MonitorPanel(
    generation,
    element("#monitor-view"),
    report,
  );
  const transfers = new TransferPanel(
    generation,
    element("#transfer-panel"),
    report,
    (s) => void browser.refresh(s),
    () => browser.target(),
  );
  let editor: EditorPool | undefined;
  const editorReady = import("../features/editor/live")
    .then((module) => {
      if (!alive) return;
      editor = new module.EditorPool(
        generation,
        element("#document-tabs"),
        element("#document-editor"),
        report,
        () => view("documents"),
        (s, e) => void transfers.download(s, e),
        () => {
          if (currentView === "documents") view("overview");
        },
      );
      editor?.setActiveView?.(currentView === "documents");
      editor?.show(active);
      return editor;
    })
    .catch((error) => {
      report(safeError(error));
      return undefined;
    });
  const browser = new FileBrowser(
    generation,
    element("#file-browser"),
    (s, e) => void editorReady.then((pool) => pool?.open(s, e)),
    (s, e) => void transfers.download(s, e),
    (s, e) => void transfers.pickUploads(s, e),
    report,
    (session, entry) => {
      layout.terminalHidden = false;
      apply();
      if (pool) void pool.open(session, undefined, entry);
      else report("Aguarde o terminal carregar.");
    },
  );
  const guard = async (session?: string, allowDrafts = false) => {
    if (transfers.hasActive(session)) {
      if (
        (await choose(
          "Transferências em andamento",
          "Continuar cancela as transferências deste contexto. Arquivos parciais serão identificados como incompletos.",
          [
            { label: "Cancelar saída", value: "stay" },
            {
              label: "Cancelar transferências e continuar",
              value: "leave",
              danger: true,
            },
          ],
        )) !== "leave"
      )
        return false;
    }
    if (editor && !(await editor.guard(session, allowDrafts))) return false;
    await transfers.cancelAll(session);
    return true;
  };

  let drafts: DraftInfo[] = [];
  const drawDrafts = () => {
    const list = element("#draft-list");
    list.replaceChildren();
    element("#drafts-tab").textContent = `Rascunhos (${drafts.length})`;
    for (const draft of drafts) {
      const row = document.createElement("article");
      row.className = "draft-card";
      const title = document.createElement("strong"),
        path = document.createElement("p"),
        actions = document.createElement("div"),
        restore = document.createElement("button"),
        remove = document.createElement("button");
      actions.className = "draft-actions";
      title.textContent = draft.name;
      path.textContent = `${draft.server} · ${draft.path}`;
      const canRestore =
        current()?.state === "connected" &&
        current()?.profile.id === draft.profileId;
      const matchingSession = sessions.find(
        (s) => s.state === "connected" && s.profile.id === draft.profileId,
      );
      const matchingProfile = profiles.find((p) => p.id === draft.profileId);
      restore.textContent = "Recuperar na sessão ativa";
      restore.disabled = !canRestore;
      restore.onclick = () => {
        if (active)
          void editorReady.then((pool) => pool?.restore(active!, draft.id));
      };
      remove.textContent = "Excluir rascunho";
      remove.onclick = () =>
        void invoke(async () => {
          if (
            (await choose(
              "Excluir rascunho protegido",
              `${draft.path}\nO arquivo remoto não será alterado.`,
              [
                { label: "Cancelar", value: "cancel" },
                { label: "Excluir rascunho", value: "remove", danger: true },
              ],
            )) === "remove"
          ) {
            await draftRemove(generation, draft.id);
            drafts = await draftsList(generation);
            if (alive) drawDrafts();
          }
        });
      const preview = document.createElement("button");
      preview.textContent = "Ver conteúdo";
      preview.onclick = () =>
        void invoke(async () => {
          const data = await draftRead(generation, draft.id);
          if (!alive) return;
          const modal = document.createElement("dialog");
          modal.className = "connection-dialog";
          const heading = document.createElement("h1"),
            body = document.createElement("textarea"),
            modalActions = document.createElement("div"),
            copyBtn = document.createElement("button"),
            close = document.createElement("button");
          heading.textContent = draft.name;
          body.value = data.text;
          body.readOnly = true;
          body.className = "draft-preview";
          body.setAttribute("aria-label", "Conteúdo do rascunho");
          modalActions.className = "dialog-actions";
          copyBtn.type = "button";
          copyBtn.textContent = "Copiar conteúdo";
          copyBtn.onclick = () => {
            void copyText(data.text)
              .then(() => {
                copyBtn.textContent = "Copiado";
                report("Conteúdo do rascunho copiado.");
              })
              .catch(() =>
                report("Não foi possível copiar o conteúdo do rascunho."),
              );
          };
          close.type = "button";
          close.textContent = "Fechar";
          close.onclick = () => modal.close();
          modal.onclose = () => {
            body.value = "";
            modal.remove();
          };
          modalActions.append(copyBtn, close);
          modal.append(heading, body, modalActions);
          root.append(modal);
          modal.showModal();
        });
      actions.append(preview, restore);
      if (!canRestore && matchingSession) {
        const switchBtn = document.createElement("button");
        switchBtn.className = "primary";
        switchBtn.textContent = `Ir para ${matchingSession.profile.name}`;
        switchBtn.onclick = () => {
          active = matchingSession.id;
          drawContext();
        };
        actions.append(switchBtn);
      } else if (!canRestore && matchingProfile) {
        const connectBtn = document.createElement("button");
        connectBtn.className = "primary";
        connectBtn.textContent = `Conectar a ${matchingProfile.name}`;
        connectBtn.onclick = () => connectProfile(matchingProfile);
        actions.append(connectBtn);
      }
      actions.append(remove);
      row.append(title, path);
      if (!canRestore) {
        const hint = document.createElement("small");
        hint.className = "draft-hint";
        hint.textContent = matchingSession
          ? `Selecione a sessão conectada de ${matchingSession.profile.name} para recuperar.`
          : matchingProfile
            ? `Conecte a ${matchingProfile.name} para habilitar a recuperação.`
            : "O perfil original não está mais salvo no cofre. Você ainda pode ver e copiar o conteúdo.";
        row.append(hint);
      }
      row.append(actions);
      list.append(row);
    }
    if (!drafts.length) list.textContent = "Nenhum rascunho pendente.";
  };
  void draftsList(generation)
    .then((items) => {
      if (alive) {
        drafts = items;
        drawDrafts();
        if (items.length) view("drafts");
      }
    })
    .catch((error) => report(safeError(error)));
  element<HTMLSelectElement>("#lock-minutes").value = String(lockMinutes());
  element<HTMLSelectElement>("#lock-minutes").onchange = () => {
    localStorage.setItem(
      "unny.lock-minutes",
      element<HTMLSelectElement>("#lock-minutes").value,
    );
  };
  const profile = () => profiles.find((p) => p.id === selected);
  const layout = readLayout();
  const workspace = element(".workspace");
  workspace.classList.toggle("macos", isMac);
  const updateRail = () => {
    const filesVisible = !!current() && sidebarMode === "files";
    const sideButton = element<HTMLButtonElement>("#connections-tool");
    const sideLabel = filesVisible
      ? "Mostrar ou ocultar arquivos"
      : "Mostrar ou ocultar conexões";
    sideButton.setAttribute("aria-label", sideLabel);
    sideButton.title = `${filesVisible ? "Arquivos" : "Conexões"} (${mod}+B)`;
    sideButton.setAttribute("aria-pressed", String(!layout.sidebarHidden));
    element("#overview-tool").setAttribute(
      "aria-pressed",
      String(currentView === "overview"),
    );
    element("#docker-tool").setAttribute(
      "aria-pressed",
      String(currentView === "docker"),
    );
    element("#monitor-tool").setAttribute(
      "aria-pressed",
      String(currentView === "monitor"),
    );
    element("#terminal-tool").setAttribute(
      "aria-pressed",
      String(!layout.terminalHidden),
    );
  };
  const apply = () => {
    if (layout.sidebarHidden) profileMenu.close(false);
    workspace.style.setProperty("--sidebar", `${layout.sidebar}px`);
    workspace.style.setProperty(
      "--terminal",
      `${Math.min(layout.terminal, Math.max(140, window.innerHeight - 390))}px`,
    );
    workspace.classList.toggle("sidebar-hidden", layout.sidebarHidden);
    workspace.classList.toggle("terminal-hidden", layout.terminalHidden);
    element("#sidebar-divider").setAttribute(
      "aria-valuenow",
      String(layout.sidebar),
    );
    element("#terminal-divider").setAttribute(
      "aria-valuenow",
      String(layout.terminal),
    );
    updateRail();
    saveLayout(layout);
  };
  apply();
  bindDivider(
    element("#sidebar-divider"),
    "x",
    () => layout.sidebar,
    (n) => {
      layout.sidebar = Math.min(420, Math.max(190, n));
      apply();
    },
  );
  bindDivider(
    element("#terminal-divider"),
    "y",
    () => layout.terminal,
    (n) => {
      layout.terminal = Math.min(460, Math.max(140, n));
      apply();
    },
  );
  const toggleSide = () => {
    layout.sidebarHidden = !layout.sidebarHidden;
    apply();
  };
  const toggleTerminal = () => {
    layout.terminalHidden = !layout.terminalHidden;
    apply();
  };
  element<HTMLButtonElement>("#connections-tool").onclick = toggleSide;
  element<HTMLButtonElement>("#terminal-tool").onclick = toggleTerminal;
  element<HTMLButtonElement>("#hide-terminal").onclick = () => {
    toggleTerminal();
    element("#terminal-tool").focus();
  };
  element<HTMLButtonElement>("#restore").onclick = () => {
    Object.assign(layout, defaults);
    apply();
  };
  const openAbout = (tab: AboutTab = "about") => {
    if (onAbout) onAbout(tab);
    else showAboutDialog(root, tab, copyText, report);
  };
  element<HTMLButtonElement>("#about-button").onclick = () => openAbout("about");
  element<HTMLButtonElement>("#vault-menu").onclick = onVault;
  element<HTMLButtonElement>("#lock").onclick = onLock;
  const refreshProfiles = async () => {
    const result = await api.profilesList(generation);
    if (!alive) return;
    profiles = result;
    if (!selected || !profiles.some((p) => p.id === selected))
      selected = profiles[0]?.id ?? undefined;
    drawProfiles();
    drawContext();
  };
  let backupBusy = false;
  const transferProfiles = async (action: "import" | "export") => {
    if (backupBusy) return;
    backupBusy = true;
    for (const id of ["import-profiles", "export-profiles"])
      element<HTMLButtonElement>(`#${id}`).disabled = true;
    try {
      if (action === "import") {
        const result = await api.profilesImport(generation);
        if (!alive) return;
        if (result) {
          sidebarMode = "connections";
          layout.sidebarHidden = false;
          apply();
          await refreshProfiles();
          report(
            `${result.imported} conexões importadas · ${result.skipped} já existentes ignoradas. Credenciais devem ser informadas ao conectar.`,
          );
        }
      } else {
        const count = await api.profilesExport(generation);
        if (alive && count !== null)
          report(
            `${count} conexões exportadas sem senhas, passphrases ou chaves privadas.`,
          );
      }
    } catch (error) {
      report(safeError(error));
    } finally {
      backupBusy = false;
      if (alive)
        for (const id of ["import-profiles", "export-profiles"])
          element<HTMLButtonElement>(`#${id}`).disabled = false;
    }
  };
  element<HTMLButtonElement>("#import-profiles").onclick = () =>
    void transferProfiles("import");
  element<HTMLButtonElement>("#export-profiles").onclick = () =>
    void transferProfiles("export");
  const newProfile = () =>
    editProfile(generation, undefined, () => void invoke(refreshProfiles));
  element<HTMLButtonElement>("#new-profile").onclick = newProfile;
  const connect = async (p: Profile, credential?: CredentialInput) => {
    const session = await api.sessionConnect(generation, p.id!, credential);
    if (!alive) return;
    active = session.id;
    sidebarMode = "files";
    layout.sidebarHidden = false;
    apply();
    sessions.push(session);
    drawSessions();
    drawContext();
  };
  const selectProfile = (p: Profile) => {
    selected = p.id!;
    for (const item of profileList.querySelectorAll<HTMLButtonElement>(
      ".profile-select",
    )) {
      item.classList.toggle("selected", item.dataset.profileId === selected);
    }
  };
  const connectProfile = (p: Profile) => {
    selectProfile(p);
    if (p.authMode !== "agent" && !p.hasSavedSecret)
      transientCredential(generation, p, (credential) =>
        connect(p, credential),
      );
    else void invoke(() => connect(p));
  };
  const profileActions = {
    connect: connectProfile,
    details: showProfileDetails,
    edit: (p: Profile) =>
      editProfile(generation, p, () => void invoke(refreshProfiles)),
    duplicate: (p: Profile) =>
      void invoke(async () => {
        const copy = await api.profileDuplicate(generation, p.id!);
        selected = copy.id!;
        report("Conexão duplicada sem copiar a credencial.");
        await refreshProfiles();
      }),
    remove: (p: Profile) =>
      void invoke(() =>
        removeProfile(generation, p, () => void invoke(refreshProfiles)),
      ),
  };
  for (const [action, run] of Object.entries(profileActions)) {
    const button = element<HTMLButtonElement>(
      `[data-profile-action="${action}"]`,
    );
    button.onclick = () => {
      const p = profile();
      profileMenu.close();
      if (p) run(p);
    };
  }
  function drawProfiles() {
    profileMenu.close(false);
    profileList.replaceChildren();
    const query =
      element<HTMLInputElement>("#search").value.toLocaleLowerCase();
    let count = 0;
    for (const p of profiles) {
      if (
        !`${p.name} ${p.host} ${p.username}`.toLocaleLowerCase().includes(query)
      )
        continue;
      count++;
      const select = document.createElement("button");
      select.className = "profile-select";
      select.dataset.profileId = p.id!;
      select.type = "button";
      select.classList.toggle("selected", p.id === selected);
      select.setAttribute("aria-haspopup", "menu");
      select.setAttribute("aria-controls", "profile-menu");
      select.setAttribute("aria-expanded", "false");
      const name = document.createElement("strong");
      name.textContent = p.name;
      select.title = p.name;
      select.append(createConnectionBadge(p.name), name);
      select.onclick = (event) => {
        if (event.detail > 1) return;
        profileMenu.close();
        connectProfile(p);
      };
      const openMenu = (x?: number, y?: number) => {
        profileMenu.close(false);
        selectProfile(p);
        drawContext();
        profileMenu.show(select, x, y);
      };
      select.oncontextmenu = (event) => {
        event.preventDefault();
        openMenu(event.clientX, event.clientY);
      };
      select.onkeydown = (event) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        ) {
          event.preventDefault();
          openMenu();
        }
      };
      profileList.append(select);
    }
    element("#profile-count").textContent = String(profiles.length);
    const empty = element("#profiles-empty");
    empty.hidden = count > 0;
    empty.textContent = profiles.length
      ? "Nenhuma conexão encontrada."
      : "Nenhuma conexão salva. Use + para cadastrar seu primeiro servidor.";
  }
  element<HTMLInputElement>("#search").oninput = drawProfiles;
  function closeSession(id: string) {
    void invoke(async () => {
      const session = sessions.find((s) => s.id === id);
      if (!session || !(await guard(session.id))) return;
      docker.closeSession(session.id);
      monitor.closeSession(session.id);
      editor?.closeSession(session.id);
      browser.closeSession(session.id);
      await api.closeSession(generation, session.id);
      pool?.closeSession(session.id);
      sessions = sessions.filter((s) => s.id !== session.id);
      if (active === session.id) active = sessions[0]?.id;
      drawSessions();
      drawContext();
    });
  }
  function drawSessions() {
    picker.update(profiles, sessions, active);
  }
  function drawContext() {
    const session = current();
    if (!session && layout.sidebarHidden) {
      layout.sidebarHidden = false;
      apply();
    }
    const name = session?.profile.name ?? "Nenhuma sessão";
    const address = session
      ? `${session.profile.username}@${session.profile.host}:${session.profile.port}`
      : "";
    picker.update(profiles, sessions, active);
    element("#connections-panel").hidden =
      !!session && sidebarMode !== "connections";
    if (element("#connections-panel").hidden) profileMenu.close(false);
    element("#files-panel").hidden = !session || sidebarMode !== "files";
    element("#show-files").hidden = !session;
    element("#active-address").textContent = address;
    element("#files-context").textContent = name;
    element("#editor-context").textContent = name;
    element("#terminal-context").textContent = `/ ${name}`;

    element("#session-status").textContent = session
      ? `${session.profile.name} · ${states[session.state]}`
      : "Sem conexão SSH";
    element("#session-title").textContent = session
      ? `${states[session.state]} · ${session.profile.name}`
      : "Abra uma conexão.";
    element("#session-detail").textContent = session
      ? `${address}${session.profile.initialDirectory ? ` · ${session.profile.initialDirectory}` : ""}`
      : "Escolha uma conexão salva na lateral ou adicione um servidor para começar.";
    element("#session-error").textContent = session?.errorMessage ?? "";
    drawDrafts();
    docker.show(session, currentView === "docker");
    monitor.show(session, currentView === "monitor");
    browser.show(session);
    editor?.show(active);
    if (currentView === "documents" && !(editor?.hasTabs?.(active) ?? false))
      view("overview");
    transfers.show(active);
    const connectButton = element<HTMLButtonElement>("#connect-selected");
    const sessionProfile = session
      ? profiles.find((p) => p.id === session.profile.id)
      : undefined;
    if (session?.state === "connected") {
      connectButton.textContent = "Explorar arquivos";
      connectButton.disabled = false;
      connectButton.onclick = () => {
        sidebarMode = "files";
        layout.sidebarHidden = false;
        apply();
        drawContext();
        element(".file-viewport").focus();
      };
    } else if (
      session?.state === "connecting" ||
      session?.state === "host_pending"
    ) {
      connectButton.textContent =
        session.state === "connecting"
          ? "Conectando…"
          : "Aguardando confirmação…";
      connectButton.disabled = true;
      connectButton.onclick = null;
    } else if (session) {
      connectButton.textContent = sessionProfile
        ? `Reconectar a ${sessionProfile.name}`
        : "Perfil removido";
      connectButton.disabled = !sessionProfile;
      connectButton.onclick = () => {
        if (sessionProfile) connectProfile(sessionProfile);
      };
    } else {
      const p = profile();
      connectButton.textContent = p ? `Conectar a ${p.name}` : "Nova conexão";
      connectButton.disabled = false;
      connectButton.onclick = () => {
        const currentProfile = profile();
        if (currentProfile) connectProfile(currentProfile);
        else newProfile();
      };
    }
    element<HTMLButtonElement>("#disconnect").disabled =
      !session ||
      !["connected", "connecting", "host_pending"].includes(session.state);
    const closeButton = element<HTMLButtonElement>("#close-session");
    closeButton.hidden = !session;
    closeButton.disabled = !session;
    element<HTMLButtonElement>("#new-terminal").disabled =
      session?.state !== "connected" || !pool;
    element("#overview-quick-actions").hidden = session?.state !== "connected";
    updateRail();
    pool?.show(active);
  }
  element<HTMLButtonElement>("#disconnect").onclick = () =>
    void invoke(async () => {
      if (active) {
        await api.disconnect(generation, active);
        await poll();
      }
    });
  element<HTMLButtonElement>("#close-session").onclick = () => {
    if (active) closeSession(active);
  };
  element<HTMLButtonElement>("#new-terminal").onclick = () => {
    if (active && pool) {
      layout.terminalHidden = false;
      apply();
      void pool.open(active);
    }
  };
  element<HTMLButtonElement>("#quick-terminal").onclick = () => {
    if (active && pool && current()?.state === "connected") {
      layout.terminalHidden = false;
      apply();
      void pool.open(active);
    } else {
      report("Conecte uma sessão SSH para abrir um terminal.");
    }
  };
  element<HTMLButtonElement>("#quick-docker").onclick = () => view("docker");
  element<HTMLButtonElement>("#quick-monitor").onclick = () => view("monitor");
  element<HTMLButtonElement>("#quick-shortcuts").onclick = () =>
    openAbout("about");
  element<HTMLButtonElement>("#copy-terminal").onclick = () => pool?.copy();
  element<HTMLButtonElement>("#paste-terminal").onclick = () =>
    void pool?.paste();
  element<HTMLButtonElement>("#interrupt-terminal").onclick = () =>
    pool?.interrupt();
  const view = (name: string) => {
    currentView = name;
    editor?.setActiveView?.(name === "documents");
    docker.show(current(), name === "docker");
    monitor.show(current(), name === "monitor");
    element("#overview").hidden = name !== "overview";
    element("#docker-view").hidden = name !== "docker";
    element("#monitor-view").hidden = name !== "monitor";
    element("#documents-view").hidden = name !== "documents";
    element("#drafts-view").hidden = name !== "drafts";
    element("#drafts-tab").classList.toggle("tab-active", name === "drafts");
    updateRail();
  };
  element<HTMLButtonElement>("#overview-tool").onclick = () => view("overview");
  element<HTMLButtonElement>("#docker-tool").onclick = () => view("docker");
  element<HTMLButtonElement>("#monitor-tool").onclick = () => view("monitor");
  const picker = new ConnectionPicker(
    element<HTMLButtonElement>("#connection-switcher"),
    element("#connection-popover"),
    {
      create: newProfile,
      import: () => void transferProfiles("import"),
      export: () => void transferProfiles("export"),
      manage: () => {
        sidebarMode = "connections";
        layout.sidebarHidden = false;
        apply();
        drawContext();
        element<HTMLInputElement>("#search").focus();
      },
      select: (id) => {
        active = id;
        sidebarMode = "files";
        layout.sidebarHidden = false;
        apply();
        drawContext();
      },
      close: closeSession,
      connect: (p, newSession) => {
        const existing =
          !newSession &&
          sessions.find(
            (s) =>
              s.profile.id === p.id &&
              ["connected", "connecting", "host_pending"].includes(s.state),
          );
        if (existing) {
          active = existing.id;
          sidebarMode = "files";
          drawContext();
        } else connectProfile(p);
      },
    },
  );
  element<HTMLButtonElement>("#show-connections").onclick = () => {
    sidebarMode = "connections";
    drawContext();
  };
  element<HTMLButtonElement>("#show-files").onclick = () => {
    sidebarMode = "files";
    drawContext();
  };
  element<HTMLButtonElement>("#drafts-tab").onclick = () => view("drafts");
  view(currentView);
  let signature = "";
  async function poll() {
    if (!alive || polling) return;
    polling = true;
    try {
      const result = await api.sessionsList(generation);
      if (!alive) return;
      sessions = result;
      const next = JSON.stringify(sessions);
      if (signature !== next) {
        signature = next;
        if (!active || !sessions.some((s) => s.id === active))
          active = sessions[0]?.id;
        drawSessions();
        drawContext();
      }
      for (const session of sessions) {
        if (
          session.state === "connected" &&
          pool &&
          !automatic.has(session.id)
        ) {
          automatic.add(session.id);
          void pool.open(session.id);
        }
        if (session.challenge && !challenges.has(session.challenge.id)) {
          challenges.add(session.challenge.id);
          hostConfirmation(generation, session, () => void poll());
        }
      }
      pool?.refresh();
    } catch (error) {
      report(safeError(error));
    } finally {
      polling = false;
    }
  }
  const updateTerminalActions = (state: {
    hasActive: boolean;
    hasSelection: boolean;
  }) => {
    if (!alive) return;
    element<HTMLButtonElement>("#copy-terminal").disabled = !state.hasSelection;
    element<HTMLButtonElement>("#paste-terminal").disabled = !state.hasActive;
    element<HTMLButtonElement>("#interrupt-terminal").disabled =
      !state.hasActive;
  };
  void import("../features/terminal/live")
    .then((module) => {
      if (!alive) return;
      pool = new module.TerminalPool(
        generation,
        element("#terminal-tabs"),
        element("#terminal-surface"),
        report,
        updateTerminalActions,
      );
      pool.show(active);
      drawContext();
      void poll();
    })
    .catch((error) => report(safeError(error)));
  void invoke(refreshProfiles);
  void poll();
  const timer = setInterval(() => void poll(), 1000);
  const handleMenuAction = (action: string) => {
    if (!alive) return;
    const hasOpenModal = !!root.querySelector("dialog[open]");
    switch (action) {
      case "about":
        openAbout("about");
        break;
      case "shortcuts":
        openAbout("shortcuts");
        break;
      case "new-connection":
        if (!hasOpenModal) newProfile();
        break;
      case "switch-connection":
        if (!hasOpenModal)
          element<HTMLButtonElement>("#connection-switcher").click();
        break;
      case "new-terminal":
        if (active && pool && current()?.state === "connected") {
          layout.terminalHidden = false;
          apply();
          void pool.open(active);
        } else {
          report("Conecte uma sessão SSH para abrir um terminal.");
        }
        break;
      case "import-profiles":
        void transferProfiles("import");
        break;
      case "export-profiles":
        void transferProfiles("export");
        break;
      case "view-overview":
        view("overview");
        break;
      case "view-docker":
        view("docker");
        break;
      case "view-monitor":
        view("monitor");
        break;
      case "view-drafts":
        view("drafts");
        break;
      case "toggle-sidebar":
        toggleSide();
        break;
      case "toggle-terminal":
        toggleTerminal();
        break;
      case "restore-layout":
        Object.assign(layout, defaults);
        apply();
        break;
    }
  };
  const shortcut = (event: KeyboardEvent) => {
    if (
      !event.metaKey &&
      event.target instanceof Element &&
      event.target.closest(".xterm")
    )
      return;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
      return;
    const hasOpenModal = !!root.querySelector("dialog[open]");
    const key = event.key.toLowerCase();
    if (key === "b") {
      event.preventDefault();
      toggleSide();
    } else if (key === "j") {
      event.preventDefault();
      toggleTerminal();
    } else if (key === "k" && !hasOpenModal) {
      event.preventDefault();
      element<HTMLButtonElement>("#connection-switcher").click();
    } else if (key === "n" && !hasOpenModal) {
      event.preventDefault();
      newProfile();
    } else if (key === "t" && !hasOpenModal) {
      event.preventDefault();
      handleMenuAction("new-terminal");
    } else if (key === "," && !hasOpenModal) {
      event.preventDefault();
      onVault();
    } else if (key === "1" && !hasOpenModal) {
      event.preventDefault();
      view("overview");
    } else if (key === "2" && !hasOpenModal) {
      event.preventDefault();
      view("docker");
    } else if (key === "3" && !hasOpenModal) {
      event.preventDefault();
      view("monitor");
    } else if (key === "4" && !hasOpenModal) {
      event.preventDefault();
      view("drafts");
    }
  };
  window.addEventListener("keydown", shortcut);
  window.addEventListener("resize", apply);
  const dispose = () => {
    alive = false;
    toasts.dispose();
    picker.dispose();
    profileMenu.dispose();
    docker.dispose();
    monitor.dispose();
    browser.dispose();
    editor?.dispose();
    transfers.dispose();
    clearInterval(timer);
    window.removeEventListener("keydown", shortcut);
    window.removeEventListener("resize", apply);
    root.querySelectorAll("dialog").forEach((d) => {
      for (const input of d.querySelectorAll<HTMLInputElement>(
        'input[type="password"]',
      ))
        input.value = "";
      if (d.open) d.close();
      d.remove();
    });
    pool?.dispose();
  };
  return Object.assign(dispose, {
    beforeLeave: () => guard(),
    beforeExit: () => guard(undefined, true),
    handleMenuAction,
    capture: async () => {
      await editorReady;
      return editor?.capture() ?? [];
    },
  });
}
