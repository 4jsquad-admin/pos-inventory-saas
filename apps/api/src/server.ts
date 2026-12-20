import { serve } from "@hono/node-server";
import { createApp } from "./app.js";

const app = createApp({
  jwtSecret: process.env.SUPABASE_JWT_SECRET || undefined,
  supabaseUrl: process.env.SUPABASE_URL || undefined,
});

const port = Number(process.env.API_PORT ?? 8787);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`pos-api listening on http://localhost:${info.port}`);
});
