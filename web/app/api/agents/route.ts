import { NextResponse } from "next/server";
import { allReputations } from "@/lib/agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ agents: allReputations() });
}
