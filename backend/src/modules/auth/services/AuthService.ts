import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { AppError } from "../../../shared/errors/AppError.js";

const cookieName = "mailbox_session";
const sessionMaxAgeSeconds = 60 * 60 * 8;

type SessionPayload = {
  username: string;
  exp: number;
};

export class AuthService {
  login(username: string, password: string, response: Response): SessionPayload {
    if (username !== this.required("AUTH_USERNAME") || password !== this.required("AUTH_PASSWORD")) {
      throw new AppError("Usuario ou senha invalidos", 401);
    }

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

  logout(response: Response): void {
    response.setHeader(
      "Set-Cookie",
      `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${this.secureCookieFlag()}`
    );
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
    return process.env.AUTH_SESSION_SECRET || this.required("AUTH_PASSWORD");
  }

  private secureCookieFlag(): string {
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
