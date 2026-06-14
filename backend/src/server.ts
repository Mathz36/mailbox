import "dotenv/config";
import { app } from "./app.js";

const port = Number(process.env.PORT ?? 3333);
const host = process.env.HOST ?? "0.0.0.0";

app.listen(port, host, () => {
  console.log(`Carteira de Emails API running on http://${host}:${port}`);
});
