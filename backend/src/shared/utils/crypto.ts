import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { AppError } from "../errors/AppError.js";

const FORMAT_PREFIX = "v1";
const ALGORITHM = "aes-256-gcm";

function deriveEncryptionKey(): Buffer {
  const baseSecret = process.env.AUTH_SESSION_SECRET?.trim() || process.env.AUTH_PASSWORD?.trim();
  if (!baseSecret) {
    throw new AppError("Variavel de ambiente AUTH_SESSION_SECRET ou AUTH_PASSWORD nao configurada", 500);
  }

  return createHash("sha256").update(`mailbox-settings-aes256gcm-v1:${baseSecret}`).digest();
}

export function encryptSecret(plaintext: string): string {
  const key = deriveEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    FORMAT_PREFIX,
    iv.toString("base64"),
    authTag.toString("base64"),
    encrypted.toString("base64")
  ].join(":");
}

export function decryptSecret(payload: string): { ok: true; value: string } | { ok: false } {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== FORMAT_PREFIX) {
    return { ok: false };
  }

  try {
    const key = deriveEncryptionKey();
    const iv = Buffer.from(parts[1], "base64");
    const authTag = Buffer.from(parts[2], "base64");
    const encrypted = Buffer.from(parts[3], "base64");

    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    return { ok: true, value: decrypted };
  } catch {
    return { ok: false };
  }
}
