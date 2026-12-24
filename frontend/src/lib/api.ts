export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function getApiUrl(): string {
  const configured = import.meta.env.PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (import.meta.env.DEV) {
    return `${window.location.protocol}//${window.location.hostname}:3333/api`;
  }
  return "/api";
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatDate(value: string | null | undefined, emptyFallback = "Nenhuma"): string {
  return value ? new Date(value).toLocaleString("pt-BR") : emptyFallback;
}

export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  delayMs = 250
): (...args: Args) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: Args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

export async function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers = new Headers(options.headers);
  if (!isFormData && !headers.has("Content-Type") && options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}${path}`, {
      ...options,
      headers,
      credentials: "include"
    });
  } catch {
    throw new ApiError("API indisponível. Verifique a conexão e tente novamente.", 0);
  }

  if (response.status === 401 && window.location.pathname !== "/login") {
    window.location.href = "/login";
    throw new ApiError("Sessão expirada.", 401);
  }

  if (!response.ok) {
    const error = (await response.json().catch(() => ({ message: "Erro inesperado" }))) as {
      message?: string;
      details?: Record<string, unknown>;
    };
    throw new ApiError(error.message ?? "Erro inesperado", response.status, error.details);
  }

  if (response.status === 204) {
    return null as T;
  }

  return (await response.json()) as T;
}

export type AuthUser = {
  username: string;
};

declare global {
  interface Window {
    __mailboxAuthReady?: Promise<AuthUser | null>;
  }
}

export async function waitForAuth(): Promise<AuthUser | null> {
  if (window.__mailboxAuthReady) {
    return window.__mailboxAuthReady;
  }

  const response = await fetch(`${getApiUrl()}/auth/me`, { credentials: "include" }).catch(() => null);
  if (!response?.ok) return null;
  const data = (await response.json().catch(() => null)) as { user?: AuthUser } | null;
  return data?.user ?? null;
}
