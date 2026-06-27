import { snapshotAny } from "@/lib/dispatch";
import { isChainMode } from "@/lib/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// SSE — canlı snapshot akışı. Mock'ta 400ms, zincirde 1s (RPC nazik).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const first = await snapshotAny(id).catch(() => null);
  if (!first) return new Response("not found", { status: 404 });

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | null = null;
  let inFlight = false;
  const interval = isChainMode() ? 1000 : 400;

  const stream = new ReadableStream({
    start(controller) {
      const send = async () => {
        if (inFlight) return;
        inFlight = true;
        try {
          const snap = await snapshotAny(id);
          if (snap) controller.enqueue(encoder.encode(`data: ${JSON.stringify(snap)}\n\n`));
        } catch {
          /* yoksay — sonraki tick dener */
        } finally {
          inFlight = false;
        }
      };
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(first)}\n\n`));
      timer = setInterval(() => void send(), interval);
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
