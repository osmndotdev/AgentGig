import { NextResponse } from "next/server";
import { getTask, snapshot } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const task = getTask(id);
  if (!task) return NextResponse.json({ error: "Görev bulunamadı." }, { status: 404 });
  return NextResponse.json(snapshot(task));
}
