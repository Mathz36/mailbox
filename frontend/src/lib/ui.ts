import { escapeHtml } from "./api";

export { runJobProgressModal, type SyncJobItemResult, type SyncJobSnapshot } from "./jobProgressModal";

export type ToastVariant = "success" | "error" | "warning" | "info";

const SPINNER_SVG = `<svg class="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path></svg>`;

export function setButtonLoading(button: HTMLButtonElement | null, loading: boolean, loadingLabel?: string): void {
  if (!button) return;

  if (loading) {
    if (!button.dataset.originalHtml) {
      button.dataset.originalHtml = button.innerHTML;
    }
    button.disabled = true;
    button.innerHTML = `${SPINNER_SVG}<span>${escapeHtml(loadingLabel ?? "Processando...")}</span>`;
    return;
  }

  button.disabled = false;
  if (button.dataset.originalHtml) {
    button.innerHTML = button.dataset.originalHtml;
    delete button.dataset.originalHtml;
  }
}

export function toast(message: string, variant: ToastVariant = "info", durationMs = 5000): void {
  let container = document.querySelector<HTMLDivElement>("#toastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0";
    document.body.appendChild(container);
  }

  const palette: Record<ToastVariant, string> = {
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
    error: "border-red-200 bg-red-50 text-red-900",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
    info: "border-brand-200 bg-white text-brand-900"
  };

  const el = document.createElement("div");
  el.className = `flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg transition-all ${palette[variant]}`;
  el.innerHTML = `
    <p class="leading-5 font-medium">${escapeHtml(message)}</p>
    <button type="button" class="shrink-0 rounded px-1.5 py-0.5 text-xs font-bold opacity-60 hover:opacity-100" aria-label="Fechar">✕</button>
  `;

  const remove = () => {
    el.classList.add("opacity-0", "translate-y-2");
    setTimeout(() => el.remove(), 180);
  };

  el.querySelector("button")?.addEventListener("click", remove);
  container.appendChild(el);

  if (durationMs > 0) {
    setTimeout(remove, durationMs);
  }
}

export type ConfirmModalOptions = {
  title: string;
  message: string;
  detailsHtml?: string;
  confirmText?: string;
  cancelText?: string;
  variant?: "primary" | "danger" | "warning";
};

export function confirmModal(options: ConfirmModalOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "w-full max-w-lg rounded-xl border border-brand-100 bg-white p-0 shadow-2xl";

    const buttonClass =
      options.variant === "danger"
        ? "btn-danger"
        : options.variant === "warning"
          ? "btn-warning"
          : "btn-primary";

    dialog.innerHTML = `
      <div class="p-6">
        <h2 class="text-lg font-bold text-brand-900">${escapeHtml(options.title)}</h2>
        <p class="mt-2 text-sm leading-6 text-slate-600">${escapeHtml(options.message)}</p>
        ${options.detailsHtml ? `<div class="mt-4">${options.detailsHtml}</div>` : ""}
        <div class="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" data-action="cancel" class="btn-secondary">${escapeHtml(options.cancelText ?? "Cancelar")}</button>
          <button type="button" data-action="confirm" class="${buttonClass}">${escapeHtml(options.confirmText ?? "Confirmar")}</button>
        </div>
      </div>
    `;

    const finish = (accepted: boolean) => {
      dialog.close();
      dialog.remove();
      resolve(accepted);
    };

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) finish(false);
    });
    dialog.querySelector('[data-action="cancel"]')?.addEventListener("click", () => finish(false));
    dialog.querySelector('[data-action="confirm"]')?.addEventListener("click", () => finish(true));

    document.body.appendChild(dialog);
    dialog.showModal();
  });
}

export type ChoiceModalAction = {
  id: string;
  label: string;
  variant?: "primary" | "secondary" | "danger" | "warning";
};

export function choiceModal(options: {
  title: string;
  message: string;
  detailsHtml?: string;
  actions: ChoiceModalAction[];
}): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "w-full max-w-lg rounded-xl border border-brand-100 bg-white p-0 shadow-2xl";

    const variantClass = (v?: ChoiceModalAction["variant"]) =>
      v === "danger" ? "btn-danger" : v === "warning" ? "btn-warning" : v === "secondary" ? "btn-secondary" : "btn-primary";

    dialog.innerHTML = `
      <div class="p-6">
        <h2 class="text-lg font-bold text-brand-900">${escapeHtml(options.title)}</h2>
        <p class="mt-2 text-sm leading-6 text-slate-600">${escapeHtml(options.message)}</p>
        ${options.detailsHtml ? `<div class="mt-4">${options.detailsHtml}</div>` : ""}
        <div class="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" data-choice="" class="btn-secondary">Cancelar</button>
          ${options.actions
            .map(
              (action) =>
                `<button type="button" data-choice="${escapeHtml(action.id)}" class="${variantClass(action.variant)}">${escapeHtml(action.label)}</button>`
            )
            .join("")}
        </div>
      </div>
    `;

    const finish = (choice: string | null) => {
      dialog.close();
      dialog.remove();
      resolve(choice);
    };

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(null);
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) finish(null);
    });
    dialog.querySelectorAll<HTMLButtonElement>("[data-choice]").forEach((btn) => {
      btn.addEventListener("click", () => finish(btn.dataset.choice || null));
    });

    document.body.appendChild(dialog);
    dialog.showModal();
  });
}

export function passwordConfirmModal(options: ConfirmModalOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "w-full max-w-lg rounded-xl border border-brand-100 bg-white p-0 shadow-2xl";

    const buttonClass =
      options.variant === "danger"
        ? "btn-danger"
        : options.variant === "warning"
          ? "btn-warning"
          : "btn-primary";

    dialog.innerHTML = `
      <form class="p-6">
        <h2 class="text-lg font-bold text-brand-900">${escapeHtml(options.title)}</h2>
        <p class="mt-2 text-sm leading-6 text-slate-600">${escapeHtml(options.message)}</p>
        ${options.detailsHtml ? `<div class="mt-4">${options.detailsHtml}</div>` : ""}
        <label class="mt-4 block space-y-1">
          <span class="label">Confirme a senha administrativa</span>
          <div class="flex gap-2">
            <input data-pwd-input class="input" type="password" autocomplete="current-password" required placeholder="Digite a senha do admin" />
            <button data-pwd-toggle type="button" class="btn-secondary shrink-0 px-3">Ver</button>
          </div>
        </label>
        <div class="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" data-action="cancel" class="btn-secondary">${escapeHtml(options.cancelText ?? "Cancelar")}</button>
          <button type="submit" class="${buttonClass}">${escapeHtml(options.confirmText ?? "Confirmar")}</button>
        </div>
      </form>
    `;

    const input = dialog.querySelector<HTMLInputElement>("[data-pwd-input]")!;
    const toggle = dialog.querySelector<HTMLButtonElement>("[data-pwd-toggle]")!;
    const form = dialog.querySelector("form")!;

    toggle.addEventListener("click", () => {
      const isPwd = input.type === "password";
      input.type = isPwd ? "text" : "password";
      toggle.textContent = isPwd ? "Ocultar" : "Ver";
    });

    const finish = (password: string | null) => {
      dialog.close();
      dialog.remove();
      resolve(password);
    };

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(null);
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) finish(null);
    });
    dialog.querySelector('[data-action="cancel"]')?.addEventListener("click", () => finish(null));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!input.value) return;
      finish(input.value);
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    input.focus();
  });
}

export function skeletonRows(columns: number, rows = 5): string {
  return Array.from({ length: rows })
    .map(
      () => `
      <tr>
        ${Array.from({ length: columns })
          .map(() => `<td class="td"><div class="h-4 w-full animate-pulse rounded bg-slate-200"></div></td>`)
          .join("")}
      </tr>
    `
    )
    .join("");
}

export function enableBackdropClose(dialog: HTMLDialogElement | null): void {
  if (!dialog) return;
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });
}
