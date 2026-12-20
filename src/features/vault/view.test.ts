// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
vi.mock("../../ipc/client", () => ({
  vaultAction: vi.fn().mockResolvedValue({ state: "unlocked", generation: 1 }),
  safeError: () => "Falha",
}));
import { vaultAction } from "../../ipc/client";
import { vaultForm } from "./view";
test("validates confirmation then clears password fields before IPC", async () => {
  const container = document.createElement("div");
  const done = vi.fn();
  vaultForm(container, "create", done);
  const inputs = container.querySelectorAll("input");
  inputs[0].value = "a long master password";
  inputs[1].value = "mismatch";
  const form = container.querySelector("form")!;
  form.dispatchEvent(new Event("submit", { cancelable: true }));
  expect(vaultAction).not.toHaveBeenCalled();
  inputs[1].value = inputs[0].value;
  form.dispatchEvent(new Event("submit", { cancelable: true }));
  expect(inputs[0].value).toBe("");
  expect(inputs[1].value).toBe("");
  await vi.waitFor(() =>
    expect(done).toHaveBeenCalledWith({ state: "unlocked", generation: 1 }),
  );
});

test("password toggle reveals and hides password input and resets before submission", async () => {
  const container = document.createElement("div");
  vaultForm(container, "unlock", vi.fn());
  const input = container.querySelector<HTMLInputElement>('input[name="password"]')!;
  const toggle = container.querySelector<HTMLButtonElement>(".password-toggle")!;
  expect(input.type).toBe("password");
  toggle.click();
  expect(input.type).toBe("text");
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  input.value = "a long master password";
  container
    .querySelector("form")!
    .dispatchEvent(new Event("submit", { cancelable: true }));
  expect(input.type).toBe("password");
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
});
