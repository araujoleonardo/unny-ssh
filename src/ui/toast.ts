import { icon } from "./icons";

export type ToastTone = "info" | "success" | "error";

const DIAGNOSTIC = /\s+\(([A-Z0-9_]+\s+·\s+[^)]+)\)$/;

export function parseNotice(message: string): {
  text: string;
  diagnostic?: string;
  tone: ToastTone;
} {
  const match = DIAGNOSTIC.exec(message);
  if (match) {
    return {
      text: message.slice(0, match.index).trim() || message,
      diagnostic: match[1],
      tone: "error",
    };
  }
  const lower = message.toLocaleLowerCase();
  if (
    lower.includes("não foi possível") ||
    lower.includes("falhou") ||
    lower.includes("erro") ||
    lower.includes("resíduo remoto") ||
    lower.includes("excede")
  ) {
    return { text: message, tone: "error" };
  }
  if (
    lower.includes("salvo") ||
    lower.includes("concluída") ||
    lower.includes("concluído") ||
    lower.includes("importadas") ||
    lower.includes("exportadas") ||
    lower.includes("copiado")
  ) {
    return { text: message, tone: "success" };
  }
  return { text: message, tone: "info" };
}

export class ToastCenter {
  private stack: HTMLElement;
  private timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  constructor(
    host: HTMLElement,
    private copy: (text: string) => Promise<void>,
  ) {
    this.stack = document.createElement("div");
    this.stack.className = "toast-stack";
    this.stack.setAttribute("aria-live", "polite");
    this.stack.setAttribute("aria-label", "Notificações");
    host.append(this.stack);
  }

  show(
    message: string,
    options?: { tone?: ToastTone; duration?: number },
  ): HTMLElement {
    const parsed = parseNotice(message);
    const tone = options?.tone ?? parsed.tone;
    const duration = options?.duration ?? (tone === "error" ? 9000 : 5000);

    const toast = document.createElement("div");
    toast.className = `toast toast-${tone}`;
    toast.setAttribute("role", tone === "error" ? "alert" : "status");

    const glyph = document.createElement("span");
    glyph.className = "toast-icon";
    glyph.innerHTML = icon(
      tone === "error" ? "alert" : tone === "success" ? "check" : "info",
    );

    const body = document.createElement("div");
    body.className = "toast-body";
    const text = document.createElement("p");
    text.textContent = parsed.text;
    body.append(text);

    if (parsed.diagnostic) {
      const meta = document.createElement("div");
      meta.className = "toast-meta";
      const code = document.createElement("code");
      code.textContent = parsed.diagnostic;
      const copyButton = document.createElement("button");
      copyButton.type = "button";
      copyButton.className = "toast-copy";
      copyButton.textContent = "Copiar diagnóstico";
      copyButton.onclick = () => {
        void this.copy(message)
          .then(() => {
            copyButton.textContent = "Copiado";
            copyButton.disabled = true;
          })
          .catch(() => {
            copyButton.textContent = "Falha ao copiar";
          });
      };
      meta.append(code, copyButton);
      body.append(meta);
    }

    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", "Fechar notificação");
    close.innerHTML = icon("close");
    close.onclick = () => this.dismiss(toast);

    toast.append(glyph, body, close);
    this.stack.append(toast);

    while (this.stack.children.length > 3) {
      this.dismiss(this.stack.firstElementChild as HTMLElement);
    }

    const arm = () => {
      if (duration <= 0) return;
      this.clearTimer(toast);
      this.timers.set(
        toast,
        setTimeout(() => this.dismiss(toast), duration),
      );
    };
    toast.addEventListener("mouseenter", () => this.clearTimer(toast));
    toast.addEventListener("mouseleave", arm);
    toast.addEventListener("focusin", () => this.clearTimer(toast));
    toast.addEventListener("focusout", arm);
    arm();
    return toast;
  }

  private clearTimer(toast: HTMLElement) {
    const timer = this.timers.get(toast);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(toast);
    }
  }

  dismiss(toast: HTMLElement) {
    this.clearTimer(toast);
    toast.remove();
  }

  dispose() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.stack.remove();
  }
}
