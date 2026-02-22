import { spawn, type ChildProcess } from "child_process";
import { EventEmitter } from "events";

export interface ResearchEvent {
  type: "status" | "tool_use" | "text" | "result" | "error" | "done";
  data: string;
  timestamp: number;
}

export interface ResearchRun {
  events: EventEmitter;
  process: ChildProcess;
  slug: string;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 50);
}

const TASK_TIMEOUT_MS = 10 * 60 * 1000;

export function runTask(
  query: string,
  projectDir: string,
  skill?: string
): ResearchRun {
  const slug = slugify(query);
  const prompt = skill ? `/${skill} ${query}` : query;
  const events = new EventEmitter();

  const proc = spawn(
    "claude",
    [
      "-p",
      prompt,
      "--output-format",
      "stream-json",
      "--verbose",
      "--dangerously-skip-permissions",
    ],
    {
      cwd: projectDir,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env },
    }
  );

  proc.stdin?.end();

  const timeout = setTimeout(() => {
    events.emit("event", {
      type: "error",
      data: `Task timed out after ${TASK_TIMEOUT_MS / 60000} minutes — killing process`,
      timestamp: Date.now(),
    } satisfies ResearchEvent);
    proc.kill("SIGTERM");
    setTimeout(() => {
      if (!proc.killed) proc.kill("SIGKILL");
    }, 5000);
  }, TASK_TIMEOUT_MS);

  let buffer = "";

  proc.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) continue;
      const event = parseLine(line);
      if (event) events.emit("event", event);
    }
  });

  proc.stderr.on("data", (chunk: Buffer) => {
    const msg = chunk.toString().trim();
    if (msg) {
      events.emit("event", {
        type: "status",
        data: msg,
        timestamp: Date.now(),
      } satisfies ResearchEvent);
    }
  });

  proc.on("close", (code) => {
    clearTimeout(timeout);

    if (buffer.trim()) {
      const event = parseLine(buffer.trim());
      if (event) events.emit("event", event);
    }

    events.emit("event", {
      type: "done",
      data: JSON.stringify({ exitCode: code, slug }),
      timestamp: Date.now(),
    } satisfies ResearchEvent);

    events.emit("end");
  });

  proc.on("error", (err) => {
    clearTimeout(timeout);

    events.emit("event", {
      type: "error",
      data: err.message,
      timestamp: Date.now(),
    } satisfies ResearchEvent);
    events.emit("end");
  });

  return { events, process: proc, slug };
}

function parseLine(line: string): ResearchEvent | null {
  try {
    const json = JSON.parse(line);

    if (json.type === "assistant" && json.message?.content) {
      for (const block of json.message.content) {
        if (block.type === "text") {
          return { type: "text", data: block.text, timestamp: Date.now() };
        }
        if (block.type === "tool_use") {
          return {
            type: "tool_use",
            data: JSON.stringify({
              tool: block.name,
              input:
                typeof block.input === "string"
                  ? block.input
                  : JSON.stringify(block.input).slice(0, 200),
            }),
            timestamp: Date.now(),
          };
        }
      }
    }

    if (json.type === "result") {
      return {
        type: "result",
        data: json.result ?? json.text ?? JSON.stringify(json),
        timestamp: Date.now(),
      };
    }

    return {
      type: "status",
      data: typeof json === "string" ? json : JSON.stringify(json),
      timestamp: Date.now(),
    };
  } catch {
    if (line.trim()) {
      return { type: "status", data: line, timestamp: Date.now() };
    }
    return null;
  }
}
