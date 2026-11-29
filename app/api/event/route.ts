import { NextRequest, NextResponse } from "next/server";
import { demoOpeningCookie, getRaceStatus, newDemoOpening } from "@/lib/race-server";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const status = await getRaceStatus(request.cookies.get(demoOpeningCookie)?.value);
  return NextResponse.json(status, {
    status: status.mode === "unavailable" ? 503 : 200,
    headers,
  });
}

export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "invalid" }, { status: 415, headers });
  }
  const opensAt = newDemoOpening();
  if (!opensAt) return NextResponse.json({ error: "unavailable" }, { status: 404, headers });
  const response = NextResponse.json(await getRaceStatus(opensAt), { headers });
  response.cookies.set(demoOpeningCookie, opensAt, {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    maxAge: 60 * 60,
  });
  return response;
}
