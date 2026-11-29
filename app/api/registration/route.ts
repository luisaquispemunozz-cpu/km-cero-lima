import { NextRequest, NextResponse } from "next/server";
import { demoOpeningCookie, reserve } from "@/lib/race-server";
import { parseRegistration } from "@/lib/registration-rules";

const statusCodes = {
  confirmed: 200,
  invalid: 400,
  before_open: 403,
  sold_out: 409,
  duplicate: 409,
  unavailable: 503,
} as const;

const headers = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ status: "invalid" }, { status: 415, headers });
  }
  if (Number(request.headers.get("content-length")) > 4096) {
    return NextResponse.json({ status: "invalid" }, { status: 413, headers });
  }
  let payload: unknown;
  try {
    const body = await request.text();
    if (body.length > 4096) {
      return NextResponse.json({ status: "invalid" }, { status: 413, headers });
    }
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ status: "invalid" }, { status: 400, headers });
  }
  const registration = parseRegistration(payload);
  if (!registration) return NextResponse.json({ status: "invalid" }, { status: 400, headers });
  const result = await reserve(registration, request.cookies.get(demoOpeningCookie)?.value);
  return NextResponse.json(result, { status: statusCodes[result.status], headers });
}
