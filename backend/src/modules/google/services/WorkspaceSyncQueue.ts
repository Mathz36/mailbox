import { generateId } from "../../../shared/utils/generateId.js";
import { WorkspaceSettingsRepository } from "../../settings/repositories/WorkspaceSettingsRepository.js";

export type SyncJobType = "sync_contacts" | "sync_teams" | "sync_all" | "transfer_team";

export type SyncJobItemResult = {
  id: string;
  label: string;
  status: "pending" | "processing" | "success" | "error";
  message?: string;
};

export type SyncJobSnapshot = {
  id: string;
  type: SyncJobType;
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
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
};

export function getSyncDelayMs(): number {
  if (process.env.NODE_ENV === "test" || process.env.WORKSPACE_SYNC_DELAY_MS === "0") {
    return 0;
  }

  try {
    const config = new WorkspaceSettingsRepository().getResolvedConfig();
    if (config.source === "database") {
      return config.syncDelayMs;
    }
  } catch {
    // Fallback to env/default
  }

  const raw = process.env.WORKSPACE_SYNC_DELAY_MS;
  if (raw !== undefined && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return 1000;
}

export function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    code?: number;
    status?: number;
    statusCode?: number;
    message?: string;
    response?: { status?: number; data?: unknown };
  };
  const status = candidate.code ?? candidate.status ?? candidate.response?.status;
  if (status === 429 || status === 503) return true;

  const text = `${candidate.message ?? ""} ${JSON.stringify(candidate.response?.data ?? "")}`.toLowerCase();
  return (
    text.includes("ratelimitexceeded") ||
    text.includes("userratelimitexceeded") ||
    text.includes("quotaexceeded") ||
    text.includes("too many requests") ||
    text.includes("backend error")
  );
}

export async function withRateLimitRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? (process.env.NODE_ENV === "test" ? 5 : 1000);

  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isRateLimitError(error)) {
        throw error;
      }
      const jitter = Math.floor(Math.random() * 150);
      await sleep(baseDelayMs * Math.pow(2, attempt - 1) + jitter);
    }
  }
}

let queueTail: Promise<unknown> = Promise.resolve();
const jobs = new Map<string, SyncJobSnapshot>();
const MAX_STORED_JOBS = 30;

function trimStoredJobs(): void {
  if (jobs.size <= MAX_STORED_JOBS) return;
  const keys = [...jobs.keys()];
  for (const key of keys.slice(0, keys.length - MAX_STORED_JOBS)) {
    const job = jobs.get(key);
    if (job && (job.status === "completed" || job.status === "failed")) {
      jobs.delete(key);
    }
  }
}

export function enqueueWorkspaceOperation<T>(task: () => Promise<T>): Promise<T> {
  const next = queueTail.catch(() => undefined).then(task);
  queueTail = next;
  return next;
}

export function createSyncJob(
  type: SyncJobType,
  title: string,
  items: Array<{ id: string; label: string }>,
  runner: (job: SyncJobSnapshot) => Promise<Record<string, unknown> | void>
): SyncJobSnapshot {
  const job: SyncJobSnapshot = {
    id: generateId(),
    type,
    title,
    status: "queued",
    total: items.length,
    processed: 0,
    succeeded: 0,
    failed: 0,
    items: items.map((item) => ({ ...item, status: "pending" })),
    createdAt: new Date().toISOString()
  };

  jobs.set(job.id, job);
  trimStoredJobs();

  void enqueueWorkspaceOperation(async () => {
    job.status = "running";
    job.startedAt = new Date().toISOString();
    try {
      const summary = await runner(job);
      if (summary) job.summary = summary;
      job.status = "completed";
    } catch (error) {
      job.status = "failed";
      job.error = error instanceof Error ? error.message : "Erro inesperado na execucao da fila";
    } finally {
      job.currentItem = undefined;
      job.finishedAt = new Date().toISOString();
    }
  });

  return job;
}

export function getSyncJob(jobId: string): SyncJobSnapshot | undefined {
  return jobs.get(jobId);
}

export function listSyncJobs(): SyncJobSnapshot[] {
  return [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
