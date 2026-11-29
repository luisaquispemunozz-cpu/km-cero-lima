import { randomUUID } from "node:crypto";
import { raceDistances, type RaceStatus, type Registration, type RegistrationResult } from "./race";

export const demoOpeningCookie = "kcl-demo-opening";
const eventSlug = "km-cero-lima";
const limaOffset = 5 * 60 * 60 * 1000;
const day = 24 * 60 * 60 * 1000;

type DemoEntry = Registration & { code: string };

declare global {
  var kmCeroDemo: { opensAt: number; entries: Map<string, DemoEntry> } | undefined;
}

function demoRace() {
  const now = Date.now();
  const limaDate = new Date(now - limaOffset);
  const noon = Date.UTC(limaDate.getUTCFullYear(), limaDate.getUTCMonth(), limaDate.getUTCDate(), 17);
  globalThis.kmCeroDemo ??= {
    opensAt: now < noon ? noon : noon + day,
    entries: new Map(),
  };
  return globalThis.kmCeroDemo;
}

function localOpening(cookie: string | undefined) {
  const value = Number(cookie);
  return Number.isSafeInteger(value) && value > 0 && value <= Date.now() + 20_000
    ? value
    : demoRace().opensAt;
}

function config() {
  const url = process.env.SUPABASE_URL?.trim();
  const secret = process.env.SUPABASE_SECRET_KEY?.trim();
  if (url && secret) return { url, secret };
  if (!url && !secret && process.env.NODE_ENV === "development" && !process.env.VERCEL) return "demo" as const;
  return null;
}

async function rpc<T>(settings: { url: string; secret: string }, action: string, payload: object) {
  const response = await fetch(new URL("/rest/v1/rpc/" + action, settings.url), {
    method: "POST",
    headers: { apikey: settings.secret, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Supabase RPC falló con estado " + response.status);
  return (await response.json()) as T;
}

export function unavailableRace(): RaceStatus {
  return {
    mode: "unavailable",
    now: new Date().toISOString(),
    opensAt: null,
    distances: raceDistances.map(({ id, capacity }) => ({ id, capacity, remaining: 0 })),
  };
}

function demoRaceStatus(cookie: string | undefined): RaceStatus {
  const entries = [...demoRace().entries.values()];
  return {
    mode: "demo",
    opensAt: new Date(localOpening(cookie)).toISOString(),
    now: new Date().toISOString(),
    distances: raceDistances.map(({ id, capacity }) => ({
      id,
      capacity,
      remaining: capacity - entries.filter((entry) => entry.distance === id).length,
    })),
  };
}

export async function getRaceStatus(cookie?: string): Promise<RaceStatus> {
  const settings = config();
  if (settings === "demo") return demoRaceStatus(cookie);
  if (!settings) return unavailableRace();
  try {
    const snapshot = await rpc<Omit<RaceStatus, "mode"> | null>(settings, "kcl_race_status", {
      p_event: eventSlug,
    });
    if (!snapshot?.opensAt || snapshot.distances.length !== raceDistances.length) return unavailableRace();
    return { ...snapshot, mode: "supabase" };
  } catch (error) {
    console.error("No se pudo consultar KM Cero Lima", error instanceof Error ? error.message : "");
    return unavailableRace();
  }
}

export function newDemoOpening() {
  return config() === "demo" ? String(Date.now() + 15_000) : null;
}

function reserveDemo(input: Registration, cookie?: string): RegistrationResult {
  if (Date.now() < localOpening(cookie)) return { status: "before_open" };
  if (!input.email.endsWith("@example.test")) return { status: "invalid" };
  const { entries } = demoRace();
  const existing = entries.get(input.requestId);
  if (existing) {
    return existing.email === input.email && existing.distance === input.distance && existing.name === input.name
      ? { status: "confirmed", code: existing.code }
      : { status: "duplicate" };
  }
  const current = [...entries.values()];
  if (current.some((entry) => entry.email === input.email)) return { status: "duplicate" };
  const capacity = raceDistances.find((distance) => distance.id === input.distance)!.capacity;
  if (current.filter((entry) => entry.distance === input.distance).length >= capacity) {
    return { status: "sold_out" };
  }
  const code = "KCL-" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
  entries.set(input.requestId, { ...input, code });
  return { status: "confirmed", code };
}

export async function reserve(input: Registration, cookie?: string): Promise<RegistrationResult> {
  const settings = config();
  if (settings === "demo") return reserveDemo(input, cookie);
  if (!settings) return { status: "unavailable" };
  try {
    return await rpc<RegistrationResult>(settings, "kcl_reserve", {
      p_event: eventSlug,
      p_distance: input.distance,
      p_name: input.name,
      p_email: input.email,
      p_request_id: input.requestId,
    });
  } catch (error) {
    console.error("No se pudo reservar en KM Cero Lima", error instanceof Error ? error.message : "");
    return { status: "unavailable" };
  }
}
