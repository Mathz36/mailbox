import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const fileLocks = new Map<string, Promise<unknown>>();

export class JsonDatabase<T> {
  constructor(
    private readonly filePath: string,
    private readonly fallback: T
  ) {}

  async read(): Promise<T> {
    await this.ensureFile();

    const content = await readFile(this.filePath, "utf8");
    if (!content.trim()) {
      return structuredClone(this.fallback);
    }

    try {
      return JSON.parse(content) as T;
    } catch {
      return structuredClone(this.fallback);
    }
  }

  async write(data: T): Promise<void> {
    await this.enqueue(async () => {
      await this.writeAtomically(data);
    });
  }

  async update(updater: (current: T) => T | Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const current = await this.read();
      const next = await updater(current);
      await this.writeAtomically(next);
      return next;
    });
  }

  private enqueue<R>(operation: () => Promise<R>): Promise<R> {
    const previous = fileLocks.get(this.filePath) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(operation);
    const tracked = next.finally(() => {
      if (fileLocks.get(this.filePath) === tracked) {
        fileLocks.delete(this.filePath);
      }
    });
    fileLocks.set(this.filePath, tracked);
    return next;
  }

  private async writeAtomically(data: T): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
      await rename(tempPath, this.filePath);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
  }

  private async ensureFile(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });

    try {
      await readFile(this.filePath, "utf8");
    } catch {
      await this.writeAtomically(this.fallback);
    }
  }
}
