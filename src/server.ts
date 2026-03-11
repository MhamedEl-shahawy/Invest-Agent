import { serve } from "@hono/node-server";
import { app } from "./app.js";

export function runServer(port: number): void {
  serve(
    { fetch: app.fetch, port },
    (info) => {
      console.log(`Listening on http://localhost:${info.port}`);
    }
  );
}
