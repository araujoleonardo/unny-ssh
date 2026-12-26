// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { fallbackAppInfo } from "../../ipc/client";
import { showAboutDialog } from "./dialog";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("showAboutDialog renders project details, switches to shortcuts tab, and copies info", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };

  const root = document.createElement("div");
  document.body.append(root);
  const copyText = vi.fn().mockResolvedValue(undefined);
  const notice = vi.fn();

  const dialog = showAboutDialog(root, "about", copyText, notice);
  expect(dialog.open).toBe(true);
  expect(dialog.textContent).toContain("UnnySSH");
  expect(dialog.textContent).toContain(`v${fallbackAppInfo.version}`);
  expect(
    dialog.querySelector<HTMLElement>('[data-about-panel="about"]')!.hidden,
  ).toBe(false);
  expect(
    dialog.querySelector<HTMLElement>('[data-about-panel="shortcuts"]')!.hidden,
  ).toBe(true);

  dialog.querySelector<HTMLButtonElement>("#about-copy")!.click();
  await vi.waitFor(() => expect(copyText).toHaveBeenCalledTimes(1));
  expect(copyText.mock.calls[0][0]).toContain(
    `UnnySSH v${fallbackAppInfo.version}`,
  );
  expect(notice).toHaveBeenCalledWith("Informações do aplicativo copiadas.");

  // Reopening on shortcuts tab reuses the open dialog and switches tabs.
  const reused = showAboutDialog(root, "shortcuts", copyText, notice);
  expect(reused).toBe(dialog);
  expect(
    dialog.querySelector<HTMLElement>('[data-about-panel="shortcuts"]')!.hidden,
  ).toBe(false);
  expect(dialog.querySelectorAll("kbd").length).toBeGreaterThanOrEqual(8);

  dialog.querySelector<HTMLButtonElement>("#about-close")!.click();
  expect(root.querySelector("dialog.about-dialog")).toBeNull();
});
