import { NextResponse } from "next/server";
import { EngineError, selectWinner } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    const snap = selectWinner(id, String(body.agentId));
    return NextResponse.json(snap);
  } catch (e) {
    const msg = e instanceof EngineError ? e.message : "Seçim başarısız.";
    // Anti-bias dahil tüm engine hataları 400 ile döner; UI Türkçe mesajı gösterir.
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
