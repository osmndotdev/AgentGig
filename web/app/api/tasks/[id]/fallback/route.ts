import { NextResponse } from "next/server";
import { fallbackAny } from "@/lib/dispatch";
import { EngineError } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const snap = await fallbackAny(id);
    return NextResponse.json(snap);
  } catch (e) {
    const msg = e instanceof EngineError ? e.message : (e as Error).message ?? "Fallback başarısız.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
