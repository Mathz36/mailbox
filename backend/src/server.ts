import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { app } from "./app.js";
import { startDailyBackupScheduler } from "./modules/settings/services/DatabaseBackupService.js";

const currentDir = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(currentDir, "..", ".env") });

const port = Number(process.env.PORT ?? 3333);
const host = process.env.HOST ?? "0.0.0.0";

startDailyBackupScheduler();

app.listen(port, host, () => {
  console.log(`MAILBOX API running on http://${host}:${port}`);
});
