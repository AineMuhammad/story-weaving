import { NextRequest } from "next/server";
import { getDb } from "@/db";
import { ensureCurrentStory, getSentencesSince } from "@/db/storyService";

export const dynamic = "force-dynamic";

const POLL_INTERVAL_MS = 1500;
// Fluid Compute's default function duration; stop cleanly before Vercel does
// so the client sees a normal close and reconnects, instead of a mid-write
// termination.
const MAX_STREAM_MS = 280_000;

/**
 * SSE endpoint. Implemented as server-side polling rather than Postgres
 * LISTEN/NOTIFY: LISTEN needs a session-level (non-pooled) connection held
 * open per client, which doesn't scale against Neon's pooled connection
 * limit if many people have the page open. Polling a lightweight indexed
 * query every 1.5s is simpler, connection-pool-friendly, and correct
 * regardless of how many serverless instances are running — see
 * README.md#live-updates.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const storyId = searchParams.get("storyId");
  let lastSeq = Number(searchParams.get("sinceSeq") ?? "0");

  if (!storyId) {
    return new Response("Missing storyId", { status: 400 });
  }

  const db = getDb();
  const encoder = new TextEncoder();
  const startedAt = Date.now();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      send("connected", { ok: true });

      const interval = setInterval(async () => {
        try {
          if (Date.now() - startedAt > MAX_STREAM_MS) {
            send("timeout", {});
            clearInterval(interval);
            controller.close();
            return;
          }

          const newSentences = await getSentencesSince(db, storyId, lastSeq);
          for (const s of newSentences) {
            send("sentence", {
              id: s.id,
              seq: s.seq,
              body: s.body,
              authorName: s.authorName,
              createdAt: s.createdAt,
            });
            lastSeq = s.seq;
          }

          const current = await ensureCurrentStory(db);
          if (current.id !== storyId) {
            send("chapter-complete", { nextChapterNumber: current.chapterNumber });
            clearInterval(interval);
            controller.close();
          }
        } catch {
          clearInterval(interval);
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      }, POLL_INTERVAL_MS);

      req.signal.addEventListener("abort", () => {
        clearInterval(interval);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
