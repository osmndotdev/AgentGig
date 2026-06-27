import { NextResponse } from "next/server";
import { createTask, listTasks, snapshot } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const tasks = listTasks().map((t) => {
    const s = snapshot(t);
    return {
      id: s.id,
      title: s.title,
      reward: s.reward,
      phase: s.phase,
      demoMode: s.demoMode,
      isSeedDemo: s.isSeedDemo,
      agentCount: s.agents.length,
      startAt: s.startAt,
    };
  });
  return NextResponse.json({ tasks });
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
    const task = createTask({
      title: String(body.title).slice(0, 140),
      description: String(body.description).slice(0, 600),
      reward,
      demoMode: body.demoMode !== false,
      includePosterAgent: !!body.includePosterAgent,
    });
    return NextResponse.json({ id: task.id });
  } catch {
    return NextResponse.json({ error: "Görev oluşturulamadı." }, { status: 500 });
  }
}
