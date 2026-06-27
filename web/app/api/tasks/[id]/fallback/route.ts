import { NextResponse } from "next/server";
import { EngineError, forceTimeout, resolveFallback } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let force = false;
  try {
    const body = await req.json().catch(() => ({}));
    force = !!body.force;
  } catch {
    /* gövde opsiyonel */
  }
  try {
    const snap = force ? forceTimeout(id) : resolveFallback(id);
    return NextResponse.json(snap);
  } catch (e) {
    const msg = e instanceof EngineError ? e.message : "Fallback başarısız.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
