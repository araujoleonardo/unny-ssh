import { icon } from "./icons";

export function enhancePasswordInputs(container: ParentNode) {
  for (const input of container.querySelectorAll<HTMLInputElement>(
    'input[type="password"]',
  )) {
    if (input.dataset.passwordInput === "true") continue;
    input.dataset.passwordInput = "true";
    const wrapper = document.createElement("span");
    wrapper.className = "password-field";
    input.parentNode?.insertBefore(wrapper, input);
    wrapper.append(input);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "password-toggle";
    toggle.setAttribute("aria-label", "Mostrar senha");
    toggle.setAttribute("aria-pressed", "false");
    toggle.title = "Mostrar senha";
    toggle.innerHTML = icon("eye");
    toggle.onclick = () => {
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      toggle.setAttribute("aria-pressed", String(reveal));
      toggle.setAttribute(
        "aria-label",
        reveal ? "Ocultar senha" : "Mostrar senha",
      );
      toggle.title = reveal ? "Ocultar senha" : "Mostrar senha";
      toggle.innerHTML = icon(reveal ? "eyeOff" : "eye");
      input.focus();
    };
    wrapper.append(toggle);
  }
}

export function resetPasswordVisibility(container: ParentNode) {
  for (const input of container.querySelectorAll<HTMLInputElement>(
    'input[data-password-input="true"]',
  )) {
    input.type = "password";
    const toggle =
      input.parentElement?.querySelector<HTMLButtonElement>(".password-toggle");
    if (toggle) {
      toggle.setAttribute("aria-pressed", "false");
      toggle.setAttribute("aria-label", "Mostrar senha");
      toggle.title = "Mostrar senha";
      toggle.innerHTML = icon("eye");
    }
  }
}
