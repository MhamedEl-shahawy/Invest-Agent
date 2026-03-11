/**
 * Financial Agent Platform - REST API entry point.
 * POST /v1/analyze -> structured investment thesis.
 */

import "dotenv/config";
import { app } from "./app.js";
import { runServer } from "./server.js";

if (!process.env.FMP_API_KEY) {
  console.error("Missing required env: FMP_API_KEY");
  process.exit(1);
}
if (!process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY) {
  console.error("Missing required env: GEMINI_API_KEY or GOOGLE_API_KEY");
  process.exit(1);
}

const PORT = Number(process.env.PORT) || 3000;
runServer(PORT);

export { app };
