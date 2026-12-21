import { brand } from "../../ui/brand";
import {
  enhancePasswordInputs,
  resetPasswordVisibility,
} from "../../ui/password";
import { vaultAction, safeError, resetChallenge } from "../../ipc/client";
import type { VaultStatus, VaultRequest } from "../../ipc/contracts";
export type VaultMode = "create" | "unlock" | "change_password" | "reset" | "migrate_system" | "use_password";
const titles = {
  create: "Um lugar seguro para suas conexões.",
  unlock: "Seu espaço, protegido.",
  change_password: "Trocar senha mestra",
  reset: "Redefinir o cofre",
  migrate_system: "Usar proteção do sistema",
  use_password: "Criar senha mestra",
};
export function systemVaultForm(
  container: HTMLElement,
  mode: "create_system" | "unlock_system",
  done: (status: VaultStatus) => void,
) {
  const creating = mode === "create_system";
  container.innerHTML = `<div class="vault-mark">${brand("full")}</div><h1>${creating ? "Proteja suas conexões" : "Abra seu ambiente de trabalho"}</h1>
    <p class="muted">${creating ? "O UnnySSH usa o cofre do sistema para proteger seus dados sem uma senha mestra adicional." : "O desbloqueio usa o cofre do sistema. Sua sessão do sistema pode autorizar a abertura automaticamente."}</p>
    <form class="vault-form"><p class="form-error" role="alert"></p>
    <button class="primary" type="submit">${creating ? "Usar proteção do sistema" : "Desbloquear com proteção do sistema"}</button>
    ${creating ? '<button class="text-button" type="button">Usar senha mestra</button>' : ""}</form>`;
  const form = container.querySelector("form")!;
  const buttons = form.querySelectorAll("button");
  const fallback = form.querySelector<HTMLButtonElement>('[type="button"]');
  if (fallback) fallback.onclick = () => {
    vaultForm(container, "create", done);
    const back = document.createElement("button");
    back.className = "text-button";
    back.textContent = "Voltar para proteção do sistema";
    back.onclick = () => {
      if (container.querySelector('[aria-busy="true"]')) return;
      systemVaultForm(container, mode, done);
      container.querySelector("button")?.focus();
    };
    container.append(back);
    container.querySelector("input")?.focus();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (form.hasAttribute("aria-busy")) return;
    const error = form.querySelector<HTMLElement>(".form-error")!;
    error.textContent = "";
    form.setAttribute("aria-busy", "true");
    buttons.forEach((button) => (button.disabled = true));
    try {
      done(await vaultAction({ action: mode }));
    } catch (e) {
      error.textContent = safeError(e);
    } finally {
      form.removeAttribute("aria-busy");
      buttons.forEach((button) => (button.disabled = false));
    }
  };
}
export function vaultForm(
  container: HTMLElement,
  mode: VaultMode,
  done: (status: VaultStatus) => void,
  generation = 0,
) {
  const currentPassword = mode === "unlock" || mode === "migrate_system";
  const description = mode === "reset"
    ? "Todos os perfis, credenciais e rascunhos serão perdidos. Essa ação não pode ser desfeita."
    : mode === "migrate_system"
      ? "Confirme a senha atual para transferir a proteção para o cofre do sistema. Sua sessão do sistema poderá autorizar o desbloqueio automaticamente."
      : mode === "unlock"
        ? "Digite a senha mestra para abrir seu ambiente de trabalho."
        : "Sua senha protege os dados neste computador. Não há recuperação de senha mestra.";
  container.innerHTML = `<div class="vault-mark">${brand("full")}</div><p class="eyebrow">UNNY SSH / COFRE LOCAL</p><h1>${titles[mode]}</h1>
    <p class="muted">${description}</p>
    <form class="vault-form">
    ${mode === "change_password" ? '<label>Senha atual<input name="old" type="password" autocomplete="current-password" required maxlength="1024"></label>' : ""}
    <label>${currentPassword ? "Senha mestra" : "Nova senha mestra"}<input name="password" type="password" autocomplete="${currentPassword ? "current-password" : "new-password"}" required ${currentPassword ? "" : 'minlength="12"'} maxlength="1024"></label>
    ${!currentPassword ? '<label>Confirme a senha<input name="repeat" type="password" autocomplete="new-password" required maxlength="1024"></label><small>Use pelo menos 12 caracteres.</small>' : ""}
    ${mode === "reset" ? '<label>Digite APAGAR MEU COFRE<input name="confirmation" autocomplete="off" required pattern="APAGAR MEU COFRE"></label>' : ""}
    <p class="form-error" role="alert"></p><button class="primary" type="submit">${mode === "unlock" ? "Desbloquear cofre" : mode === "create" ? "Criar cofre" : mode === "reset" ? "Apagar dados e criar cofre" : mode === "migrate_system" ? "Ativar proteção do sistema" : "Salvar nova senha"}<span aria-hidden="true"> →</span></button>
    </form><p class="privacy-note">Argon2id · Criptografia autenticada · Somente neste dispositivo</p>`;
  const form = container.querySelector<HTMLFormElement>("form")!;
  enhancePasswordInputs(form);
  const error = container.querySelector<HTMLElement>(".form-error")!;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (form.hasAttribute("aria-busy")) return;
    const field = (name: string) =>
      form.elements.namedItem(name) as HTMLInputElement;
    const password = field("password").value;
    if (!currentPassword && password !== field("repeat").value) {
      error.textContent = "As senhas não coincidem.";
      field("repeat").focus();
      return;
    }
    const request: VaultRequest =
      mode === "change_password"
        ? {
            action: mode,
            old_password: field("old").value,
            new_password: password,
          }
        : mode === "reset"
          ? {
              action: mode,
              password,
              confirmation: field("confirmation").value,
              confirmation_token: "",
            }
          : mode === "migrate_system" || mode === "use_password"
            ? { action: mode, generation, password }
            : { action: mode, password };
    resetPasswordVisibility(form);
    form.reset();
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    button.disabled = true;
    form.setAttribute("aria-busy", "true");
    error.textContent = "Protegendo seus dados…";
    try {
      if (request.action === "reset")
        request.confirmation_token = await resetChallenge();
      done(await vaultAction(request));
    } catch (e) {
      error.textContent = safeError(e);
      field(mode === "change_password" ? "old" : "password").focus();
    } finally {
      if ("password" in request) request.password = "";
      if ("old_password" in request) {
        request.old_password = "";
        request.new_password = "";
      }
      button.disabled = false;
      form.removeAttribute("aria-busy");
    }
  };
}
