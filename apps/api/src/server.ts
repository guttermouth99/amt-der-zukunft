import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { serveStatic } from "@hono/node-server/serve-static";
import { readdir, readFile, access } from "fs/promises";
import { join } from "path";
import { runTask, type ResearchEvent } from "./runner.js";

const PROJECT_DIR = process.env.PROJECT_DIR ?? join(process.cwd(), "../..");
const PORT = Number(process.env.PORT ?? 8080);

const app = new Hono();

app.use("/*", cors());

app.use("/public/*", serveStatic({ root: "./" }));

app.get("/", async (c) => {
  const html = await readFile(join(import.meta.dirname, "../public/index.html"), "utf-8");
  return c.html(html);
});

app.post("/ask", async (c) => {
  const body = await c.req.json<{ query: string; skill?: string }>();

  if (!body.query?.trim()) {
    return c.json({ error: "query is required" }, 400);
  }

  const query = body.query.trim();
  const skill = body.skill?.trim() || undefined;

  return streamSSE(c, async (stream) => {
    const run = runTask(query, PROJECT_DIR, skill);

    await stream.writeSSE({
      event: "status",
      data: JSON.stringify({
        type: "status",
        data: `Starting task: "${query}"...`,
        timestamp: Date.now(),
      }),
    });

    const onEvent = async (event: ResearchEvent) => {
      try {
        await stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event),
        });
      } catch {
        run.process.kill();
      }
    };

    run.events.on("event", onEvent);

    await new Promise<void>((resolve) => {
      run.events.on("end", resolve);
    });
  });
});

app.get("/health", (c) => c.json({ status: "ok" }));

console.log(`Amt der Zukunft server starting on port ${PORT}`);
console.log(`Project directory: ${PROJECT_DIR}`);

serve({ fetch: app.fetch, port: PORT, hostname: "0.0.0.0" }, (info) => {
  console.log(`Server running at http://localhost:${info.port}`);
});
