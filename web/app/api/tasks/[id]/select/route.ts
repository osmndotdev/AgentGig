import { NextResponse } from "next/server";
import { selectWinnerAny } from "@/lib/dispatch";
import { EngineError } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    const snap = await selectWinnerAny(id, String(body.agentId));
    return NextResponse.json(snap);
  } catch (e) {
    // Anti-bias dahil engine hataları + on-chain revert mesajları 400 ile döner.
    let msg = e instanceof EngineError ? e.message : (e as Error).message ?? "Seçim başarısız.";
    // On-chain revert mesajını Türkçeleştir (anti-bias)
    if (/Bias detected/i.test(msg)) msg = "Yanlılık tespit edildi: Kendi agent'ınızı kazanan seçemezsiniz.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
