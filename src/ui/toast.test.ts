// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { ToastCenter, parseNotice } from "./toast";

test("parseNotice extracts error diagnostics and classifies messages", () => {
  expect(
    parseNotice("Permissão negada no servidor. (EACCES · corr-42)"),
  ).toEqual({
    text: "Permissão negada no servidor.",
    diagnostic: "EACCES · corr-42",
    tone: "error",
  });
  expect(parseNotice("Arquivo salvo no servidor.").tone).toBe("success");
  expect(parseNotice("Cofre local protegido").tone).toBe("info");
});

test("ToastCenter renders copyable diagnostics and dismisses on close or timeout", async () => {
  vi.useFakeTimers();
  try {
    const host = document.createElement("div");
    document.body.append(host);
    const copy = vi.fn().mockResolvedValue(undefined);
    const center = new ToastCenter(host, copy);

    center.show("Falha ao abrir arquivo. (NOT_FOUND · req-99)");
    const toast = host.querySelector(".toast-error")!;
    expect(toast).not.toBeNull();
    expect(toast.textContent).toContain("Falha ao abrir arquivo.");
    expect(toast.textContent).toContain("NOT_FOUND · req-99");

    const copyBtn = toast.querySelector<HTMLButtonElement>(".toast-copy")!;
    copyBtn.click();
    await vi.waitFor(() =>
      expect(copy).toHaveBeenCalledWith(
        "Falha ao abrir arquivo. (NOT_FOUND · req-99)",
      ),
    );
    expect(copyBtn.textContent).toBe("Copiado");

    vi.advanceTimersByTime(9000);
    expect(host.querySelector(".toast")).toBeNull();
    center.dispose();
    host.remove();
  } finally {
    vi.useRealTimers();
  }
});
