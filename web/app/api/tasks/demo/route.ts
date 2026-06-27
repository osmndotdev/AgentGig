import { NextResponse } from "next/server";
import { seedDemoTask } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const task = seedDemoTask();
  return NextResponse.json({ id: task.id });
}
