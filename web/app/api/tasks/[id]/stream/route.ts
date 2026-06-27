import { getTask, snapshot } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// SSE — yarış ekranını canlı tutar. Polling fallback'i client tarafında var.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const task = getTask(id);
  if (!task) return new Response("not found", { status: 404 });

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = () => {
        const t = getTask(id);
        if (!t) return;
        const data = JSON.stringify(snapshot(t));
        try {
          controller.enqueue(encoder.encode(`data: ${data}\n\n`));
        } catch {
          if (timer) clearInterval(timer);
        }
      };
      send();
      timer = setInterval(send, 400);
    },
    cancel() {
      if (timer) clearInterval(timer);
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
