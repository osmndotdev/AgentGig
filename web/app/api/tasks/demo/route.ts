import { NextResponse } from "next/server";
import { seedDemoAny } from "@/lib/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    return NextResponse.json({ id: await seedDemoAny() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message ?? "Demo görevi oluşturulamadı." }, { status: 500 });
  }
}
