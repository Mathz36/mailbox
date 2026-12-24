import { api, escapeHtml } from "./api";

export type ToastVariant = "success" | "error" | "warning" | "info";

export type SyncJobItemResult = {
  id: string;
  label: string;
  status: "pending" | "processing" | "success" | "error";
  message?: string;
};

export type SyncJobSnapshot = {
  id: string;
  type: string;
  title: string;
  status: "queued" | "running" | "completed" | "failed";
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  currentItem?: string;
  items: SyncJobItemResult[];
  summary?: Record<string, unknown>;
  error?: string;
};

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

export function runJobProgressModal(initialJob: SyncJobSnapshot): Promise<SyncJobSnapshot> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "w-full max-w-2xl rounded-xl border border-brand-100 bg-white p-0 shadow-2xl";

    dialog.innerHTML = `
      <div class="p-6">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 id="jobTitle" class="text-lg font-bold text-brand-900">${escapeHtml(initialJob.title)}</h2>
            <p id="jobSubtitle" class="mt-1 text-sm text-slate-600">Na fila de execução...</p>
          </div>
          <span id="jobStatusBadge" class="rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-700">Em andamento</span>
        </div>

        <div class="mt-4">
          <div class="flex justify-between text-xs font-semibold text-slate-600">
            <span id="jobCurrent">Preparando...</span>
            <span id="jobCounter">0 / ${initialJob.total}</span>
          </div>
          <div class="mt-2 h-3 w-full overflow-hidden rounded-full bg-slate-100">
            <div id="jobBar" class="h-full rounded-full bg-brand-600 transition-all duration-300" style="width: 0%"></div>
          </div>
          <div id="jobStats" class="mt-2 flex flex-wrap gap-4 text-xs text-slate-600"></div>
        </div>

        <div id="jobItems" class="mt-4 max-h-64 space-y-1.5 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-3 text-xs"></div>

        <div class="mt-5 flex justify-end">
          <button id="jobCloseBtn" type="button" class="btn-primary" disabled>Aguarde finalizar...</button>
        </div>
      </div>
    `;

    const subtitleEl = dialog.querySelector<HTMLParagraphElement>("#jobSubtitle")!;
    const badgeEl = dialog.querySelector<HTMLSpanElement>("#jobStatusBadge")!;
    const currentEl = dialog.querySelector<HTMLSpanElement>("#jobCurrent")!;
    const counterEl = dialog.querySelector<HTMLSpanElement>("#jobCounter")!;
    const barEl = dialog.querySelector<HTMLDivElement>("#jobBar")!;
    const statsEl = dialog.querySelector<HTMLDivElement>("#jobStats")!;
    const itemsEl = dialog.querySelector<HTMLDivElement>("#jobItems")!;
    const closeBtn = dialog.querySelector<HTMLButtonElement>("#jobCloseBtn")!;

    let latestJob = initialJob;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;

    const statusBadge = (status: SyncJobItemResult["status"]) => {
      switch (status) {
        case "processing":
          return `<span class="inline-flex items-center gap-1 rounded bg-brand-100 px-2 py-0.5 font-semibold text-brand-700">${SPINNER_SVG} Processando</span>`;
        case "success":
          return `<span class="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-700">Concluído</span>`;
        case "error":
          return `<span class="rounded bg-red-100 px-2 py-0.5 font-semibold text-red-700">Erro</span>`;
        default:
          return `<span class="rounded bg-slate-200 px-2 py-0.5 font-medium text-slate-600">Na fila</span>`;
      }
    };

    const renderJob = (job: SyncJobSnapshot) => {
      latestJob = job;
      const pct = job.total > 0 ? Math.round((job.processed / job.total) * 100) : 100;
      barEl.style.width = `${pct}%`;
      counterEl.textContent = `${job.processed} / ${job.total} (${pct}%)`;
      currentEl.textContent =
        job.status === "queued"
          ? "Aguardando fila de sincronização..."
          : job.status === "running"
            ? job.currentItem || "Processando..."
            : job.status === "completed"
              ? "Processo concluído"
              : job.error || "Processo encerrado com falha";

      statsEl.innerHTML = `
        <span class="font-semibold text-emerald-700">Sucesso: ${job.succeeded}</span>
        <span class="font-semibold ${job.failed > 0 ? "text-red-700" : "text-slate-500"}">Falhas: ${job.failed}</span>
      `;

      itemsEl.innerHTML =
        job.items
          .map(
            (item) => `
          <div class="flex items-start justify-between gap-2 rounded bg-white px-2.5 py-2 shadow-sm">
            <div class="min-w-0">
              <p class="truncate font-medium text-brand-900">${escapeHtml(item.label)}</p>
              ${item.message ? `<p class="mt-0.5 text-[11px] ${item.status === "error" ? "text-red-600" : "text-slate-500"}">${escapeHtml(item.message)}</p>` : ""}
            </div>
            <div class="shrink-0">${statusBadge(item.status)}</div>
          </div>
        `
          )
          .join("") || `<p class="text-slate-500">Nenhum item na fila.</p>`;

      if (job.status === "completed" || job.status === "failed") {
        const hasFailures = job.status === "failed" || job.failed > 0;
        badgeEl.textContent = job.status === "failed" ? "Falhou" : hasFailures ? "Concluído com avisos" : "Concluído";
        badgeEl.className = `rounded-full px-3 py-1 text-xs font-semibold ${
          job.status === "failed"
            ? "bg-red-100 text-red-700"
            : hasFailures
              ? "bg-amber-100 text-amber-800"
              : "bg-emerald-100 text-emerald-700"
        }`;
        subtitleEl.textContent = hasFailures
          ? "Alguns itens tiveram erro. Confira os detalhes abaixo e na tela de Logs."
          : "Todos os itens foram processados com sucesso.";
        closeBtn.disabled = false;
        closeBtn.textContent = "Fechar";
      } else {
        subtitleEl.textContent =
          job.status === "queued"
            ? "Aguardando outra operação em andamento terminar..."
            : "Processando sequencialmente respeitando os limites da API do Google Workspace...";
      }
    };

    const poll = async () => {
      try {
        const updated = await api<SyncJobSnapshot>(`/sync/jobs/${initialJob.id}`);
        renderJob(updated);
        if (updated.status === "queued" || updated.status === "running") {
          pollTimer = setTimeout(() => void poll(), 500);
        }
      } catch (error) {
        subtitleEl.textContent = error instanceof Error ? error.message : "Erro ao consultar progresso.";
        closeBtn.disabled = false;
        closeBtn.textContent = "Fechar";
      }
    };

    dialog.addEventListener("cancel", (event) => {
      if (latestJob.status === "queued" || latestJob.status === "running") {
        event.preventDefault();
      }
    });

    closeBtn.addEventListener("click", () => {
      if (pollTimer) clearTimeout(pollTimer);
      dialog.close();
      dialog.remove();
      resolve(latestJob);
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    renderJob(initialJob);
    if (initialJob.status === "queued" || initialJob.status === "running") {
      pollTimer = setTimeout(() => void poll(), 400);
    }
  });
}
