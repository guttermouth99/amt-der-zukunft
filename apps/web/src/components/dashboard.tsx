"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface StreamEvent {
  type: "status" | "tool_use" | "text" | "result" | "error" | "done";
  data: string;
  timestamp: number;
}

const EVENT_COLORS: Record<string, string> = {
  status: "text-blue-400",
  tool_use: "text-yellow-400",
  text: "text-green-400",
  result: "text-emerald-400",
  error: "text-red-400",
  done: "text-gray-400",
};

export function Dashboard({ spriteUrl }: { spriteUrl: string }) {
  const apiBase = spriteUrl;

  const [isProcessing, setIsProcessing] = useState(false);
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [resultText, setResultText] = useState("");
  const [view, setView] = useState<"empty" | "progress" | "result">("empty");

  const queryRef = useRef<HTMLInputElement>(null);
  const eventsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    eventsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [events]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();

      const query = queryRef.current?.value.trim();
      if (!query) return;

      setIsProcessing(true);
      setEvents([]);
      setResultText("");
      setView("progress");

      let accumulated = "";

      try {
        const res = await fetch(`${apiBase}/ask`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query }),
        });

        const reader = res.body?.getReader();
        if (!reader) return;

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const part of parts) {
            if (!part.trim()) continue;
            const lines = part.split("\n");
            let eventData = "";

            for (const line of lines) {
              if (line.startsWith("data: ")) eventData = line.slice(6);
            }
            if (!eventData) continue;

            try {
              const parsed: StreamEvent = JSON.parse(eventData);
              setEvents((prev) => [...prev, parsed]);

              if (parsed.type === "text") {
                accumulated += parsed.data;
              }

              if (parsed.type === "done" && accumulated) {
                setResultText(accumulated);
                setView("result");
              }
            } catch {
              setEvents((prev) => [
                ...prev,
                { type: "status", data: eventData, timestamp: Date.now() },
              ]);
            }
          }
        }
      } catch (err) {
        setEvents((prev) => [
          ...prev,
          {
            type: "error",
            data: err instanceof Error ? err.message : "Connection failed",
            timestamp: Date.now(),
          },
        ]);
      } finally {
        setIsProcessing(false);
      }
    },
    [apiBase]
  );

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-gray-200 bg-white px-6 py-4">
        <h1 className="text-xl font-bold text-blue-700">Amt der Zukunft</h1>
        <p className="text-sm text-gray-500">
          KI-gestützter Bürgeramt-Assistent
        </p>
      </header>

      <main className="flex-1 flex flex-col overflow-hidden">
        <div className="border-b border-gray-200 bg-white p-6">
          <form onSubmit={handleSubmit} className="max-w-xl">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Frage stellen
            </label>
            <div className="flex gap-2">
              <input
                ref={queryRef}
                type="text"
                placeholder="z.B. Wie melde ich meinen Wohnsitz um?"
                className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                required
              />
              <button
                type="submit"
                disabled={isProcessing}
                className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium py-2 px-5 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? "Läuft..." : "Absenden"}
              </button>
            </div>
          </form>
        </div>

        <div className="flex-1 overflow-y-auto">
          {view === "progress" && (
            <div className="p-6 max-w-3xl">
              <div className="flex items-center gap-2 mb-4">
                {isProcessing && (
                  <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                )}
                <h2 className="text-sm font-semibold text-gray-700">
                  {isProcessing ? "Verarbeitung..." : "Fertig"}
                </h2>
              </div>
              <div className="space-y-1 text-xs font-mono text-gray-300 max-h-96 overflow-y-auto bg-gray-900 rounded-lg p-4">
                {events.map((evt, i) => (
                  <div key={i}>
                    <span className={EVENT_COLORS[evt.type] ?? "text-gray-500"}>
                      [{evt.type}]{" "}
                    </span>
                    <span>
                      {evt.data.length > 300
                        ? `${evt.data.slice(0, 300)}...`
                        : evt.data}
                    </span>
                  </div>
                ))}
                <div ref={eventsEndRef} />
              </div>
            </div>
          )}

          {view === "result" && (
            <div className="p-6 max-w-3xl">
              <div className="prose">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {resultText}
                </ReactMarkdown>
              </div>
            </div>
          )}

          {view === "empty" && (
            <div className="flex items-center justify-center h-full text-gray-400">
              <div className="text-center">
                <p className="text-lg">
                  Stellen Sie eine Frage zum Bürgeramt
                </p>
                <p className="text-sm mt-1">
                  Der KI-Assistent hilft Ihnen bei Verwaltungsangelegenheiten
                </p>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
