import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = dirname(fileURLToPath(import.meta.url));
export const backendRootDir = resolve(currentDir, "..", "..", "..");
export const projectRootDir = resolve(backendRootDir, "..");

export function getDatabaseFilePath(filename: string): string {
  const baseDir = process.env.MAILBOX_DATA_DIR
    ? resolve(process.env.MAILBOX_DATA_DIR)
    : join(backendRootDir, "src", "database");
  return join(baseDir, filename);
}

export function getOpenApiFilePath(): string {
  return resolve(projectRootDir, "docs", "openapi.yaml");
}

export function getFrontendDistDir(): string {
  return process.env.FRONTEND_DIST_DIR
    ? resolve(process.env.FRONTEND_DIST_DIR)
    : resolve(projectRootDir, "frontend", "dist");
}
