import cors from "cors";
import express from "express";
import { authRoutes } from "./modules/auth/routes/authRoutes.js";
import { contactRoutes } from "./modules/contacts/routes/contactRoutes.js";
import { teamRoutes } from "./modules/teams/routes/teamRoutes.js";
import { importRoutes } from "./modules/imports/routes/importRoutes.js";
import { googleRoutes } from "./modules/google/routes/googleRoutes.js";
import { syncRoutes } from "./modules/google/routes/syncRoutes.js";
import { errorHandler } from "./shared/middlewares/errorHandler.js";
import { requireAuth } from "./shared/middlewares/requireAuth.js";

export const app = express();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use(requireAuth);
app.use("/api/contacts", contactRoutes);
app.use("/api/teams", teamRoutes);
app.use("/api/imports", importRoutes);
app.use("/api/google", googleRoutes);
app.use("/api/sync", syncRoutes);

app.use(errorHandler);
