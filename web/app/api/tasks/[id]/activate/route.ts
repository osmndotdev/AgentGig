import { NextResponse } from "next/server";
import { activateAny } from "@/lib/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tarayıcı akışı: client createTask'i cüzdanıyla imzaladı, taskId aldı.
// Sunucuya başlık/açıklama metadata'sını bildirir ve agent runner'ı başlatır.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    await activateAny(id, {
      title: String(body.title ?? `Görev #${id}`).slice(0, 140),
      description: String(body.description ?? "").slice(0, 600),
      demoMode: body.demoMode !== false,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message ?? "Aktivasyon başarısız." }, { status: 400 });
  }
}
