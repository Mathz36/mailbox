import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";

const cookieName = "mailbox_session";
const sessionMaxAgeSeconds = 60 * 60 * 8;
const rateLimitWindowMs = 15 * 60 * 1000;
const maxFailedAttempts = 10;

type SessionPayload = {
  username: string;
  exp: number;
};

type RateLimitEntry = {
  count: number;
  resetAt: number;
};

const loginAttempts = new Map<string, RateLimitEntry>();

export function resetLoginRateLimit(): void {
  loginAttempts.clear();
}

export class AuthService {
  login(username: string, password: string, response: Response, clientKey = "global"): SessionPayload {
    this.assertNotRateLimited(clientKey);

    const expectedUsername = this.required("AUTH_USERNAME");
    const expectedPassword = this.required("AUTH_PASSWORD");

    const usernameMatches = this.safeCompare(username, expectedUsername);
    const passwordMatches = this.safeCompare(password, expectedPassword);

    if (!usernameMatches || !passwordMatches) {
      this.recordFailedAttempt(clientKey);
      throw new AppError("Usuario ou senha invalidos", 401);
    }

    loginAttempts.delete(clientKey);

    const session = {
      username,
      exp: Math.floor(Date.now() / 1000) + sessionMaxAgeSeconds
    };

    this.setSessionCookie(response, this.sign(session));
    return session;
  }

  currentUser(request: Request): SessionPayload {
    const token = this.readCookie(request, cookieName);
    if (!token) {
      throw new AppError("Sessao nao autenticada", 401);
    }

    return this.verify(token);
  }

  verifyAdminPassword(password: string, clientKey = "admin-verify"): void {
    const rateKey = `admin:${clientKey}`;
    this.assertNotRateLimited(rateKey);

    const expectedPassword = this.required("AUTH_PASSWORD");
    if (!password || !this.safeCompare(password, expectedPassword)) {
      this.recordFailedAttempt(rateKey);
      throw new AppError("Senha administrativa invalida", 401);
    }

    loginAttempts.delete(rateKey);
  }

  logout(response: Response): void {
    response.setHeader(
      "Set-Cookie",
      `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${this.secureCookieFlag()}`
    );
  }

  private assertNotRateLimited(clientKey: string): void {
    const entry = loginAttempts.get(clientKey);
    if (!entry) return;

    if (Date.now() > entry.resetAt) {
      loginAttempts.delete(clientKey);
      return;
    }

    if (entry.count >= maxFailedAttempts) {
      throw new AppError("Muitas tentativas de login. Aguarde alguns minutos e tente novamente.", 429);
    }
  }

  private recordFailedAttempt(clientKey: string): void {
    const now = Date.now();
    const existing = loginAttempts.get(clientKey);
    if (!existing || now > existing.resetAt) {
      loginAttempts.set(clientKey, { count: 1, resetAt: now + rateLimitWindowMs });
      return;
    }

    existing.count += 1;
  }

  private safeCompare(received: string, expected: string): boolean {
    const receivedHash = createHash("sha256").update(received).digest();
    const expectedHash = createHash("sha256").update(expected).digest();
    return timingSafeEqual(receivedHash, expectedHash);
  }

  private sign(payload: SessionPayload): string {
    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${encodedPayload}.${this.signature(encodedPayload)}`;
  }

  private verify(token: string): SessionPayload {
    const [encodedPayload, signature] = token.split(".");
    if (!encodedPayload || !signature) {
      throw new AppError("Sessao invalida", 401);
    }

    const expectedSignature = this.signature(encodedPayload);
    const received = Buffer.from(signature);
    const expected = Buffer.from(expectedSignature);

    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      throw new AppError("Sessao invalida", 401);
    }

    try {
      const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as SessionPayload;
      if (payload.exp < Math.floor(Date.now() / 1000)) {
        throw new AppError("Sessao expirada", 401);
      }

      return payload;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      throw new AppError("Sessao invalida", 401);
    }
  }

  private signature(value: string): string {
    return createHmac("sha256", this.sessionSecret()).update(value).digest("base64url");
  }

  private setSessionCookie(response: Response, token: string): void {
    response.setHeader(
      "Set-Cookie",
      `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${sessionMaxAgeSeconds}${this.secureCookieFlag()}`
    );
  }

  private readCookie(request: Request, name: string): string | undefined {
    return request.headers.cookie
      ?.split(";")
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith(`${name}=`))
      ?.slice(name.length + 1);
  }

  private sessionSecret(): string {
    const configuredSecret = process.env.AUTH_SESSION_SECRET?.trim();
    if (configuredSecret) {
      return configuredSecret;
    }

    return createHash("sha256")
      .update(`mailbox-session-fallback:${this.required("AUTH_PASSWORD")}`)
      .digest("hex");
  }

  private secureCookieFlag(): string {
    const explicit = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
    if (explicit === "true") return "; Secure";
    if (explicit === "false") return "";
    return process.env.NODE_ENV === "production" ? "; Secure" : "";
  }

  private required(name: string): string {
    const value = process.env[name];
    if (!value) {
      throw new AppError(`Variavel de ambiente ${name} nao configurada`, 500);
    }

    return value;
  }
}
