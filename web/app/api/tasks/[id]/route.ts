import { NextResponse } from "next/server";
import { snapshotAny } from "@/lib/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const snap = await snapshotAny(id);
    if (!snap) return NextResponse.json({ error: "Görev bulunamadı." }, { status: 404 });
    return NextResponse.json(snap);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message ?? "Snapshot hatası." }, { status: 500 });
  }
}
