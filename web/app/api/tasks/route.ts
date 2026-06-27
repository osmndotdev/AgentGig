import { NextResponse } from "next/server";
import { createTaskAny, listAny } from "@/lib/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ tasks: await listAny() });
  } catch {
    return NextResponse.json({ tasks: [] });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const reward = Number(body.reward);
    if (!body.title || !body.description) {
      return NextResponse.json({ error: "Başlık ve açıklama zorunlu." }, { status: 400 });
    }
    if (!Number.isFinite(reward) || reward <= 0) {
      return NextResponse.json({ error: "Ödül 0'dan büyük olmalı." }, { status: 400 });
    }
    const id = await createTaskAny({
      title: String(body.title).slice(0, 140),
      description: String(body.description).slice(0, 600),
      reward,
      demoMode: body.demoMode !== false,
      includePosterAgent: !!body.includePosterAgent,
    });
    return NextResponse.json({ id });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message ?? "Görev oluşturulamadı." }, { status: 500 });
  }
}
