import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import cors from "cors";
import express from "express";
import { authRoutes } from "./modules/auth/routes/authRoutes.js";
import { contactRoutes } from "./modules/contacts/routes/contactRoutes.js";
import { teamRoutes } from "./modules/teams/routes/teamRoutes.js";
import { importRoutes } from "./modules/imports/routes/importRoutes.js";
import { googleRoutes } from "./modules/google/routes/googleRoutes.js";
import { syncRoutes } from "./modules/google/routes/syncRoutes.js";
import { settingsRoutes } from "./modules/settings/routes/settingsRoutes.js";
import { errorHandler } from "./shared/middlewares/errorHandler.js";
import { requireAuth } from "./shared/middlewares/requireAuth.js";
import { getFrontendDistDir, getOpenApiFilePath } from "./shared/utils/paths.js";

export const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);

const allowedOrigins = process.env.CORS_ORIGINS
  ?.split(",")
  .map((item) => item.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true
  })
);
app.use((_request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "same-origin");
  next();
});
app.use(express.json());

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.get("/api/docs/openapi.yaml", async (_request, response, next) => {
  try {
    const content = await readFile(getOpenApiFilePath(), "utf8");
    response.type("application/yaml").send(content);
  } catch (error) {
    next(error);
  }
});

app.get("/api/docs", (_request, response) => {
  response.type("html").send(`<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>MAILBOX API Docs</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
    <style>
      body { margin: 0; background: #f8fafc; }
      .swagger-ui .topbar { display: none; }
    </style>
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: "/api/docs/openapi.yaml",
        dom_id: "#swagger-ui",
        deepLinking: true,
        persistAuthorization: true
      });
    </script>
  </body>
</html>`);
});

app.use("/api/auth", authRoutes);
app.use("/api/contacts", requireAuth, contactRoutes);
app.use("/api/teams", requireAuth, teamRoutes);
app.use("/api/imports", requireAuth, importRoutes);
app.use("/api/google", requireAuth, googleRoutes);
app.use("/api/sync", requireAuth, syncRoutes);
app.use("/api/settings", requireAuth, settingsRoutes);

const frontendDistDir = getFrontendDistDir();
const shouldServeFrontend =
  process.env.SERVE_FRONTEND === "true" ||
  (process.env.SERVE_FRONTEND !== "false" && process.env.NODE_ENV === "production" && existsSync(frontendDistDir));

if (shouldServeFrontend && existsSync(frontendDistDir)) {
  app.use(express.static(frontendDistDir, { extensions: ["html"] }));
}

app.use(errorHandler);
