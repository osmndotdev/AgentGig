import { NextResponse } from "next/server";
import { modeInfo } from "@/lib/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// İstemciye mod bilgisini verir (mock | chain), zincir adres/explorer dahil.
export async function GET() {
  return NextResponse.json(modeInfo());
}
