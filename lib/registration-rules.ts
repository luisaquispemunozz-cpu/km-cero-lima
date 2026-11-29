import type { Registration } from "./race";

export function parseRegistration(payload: unknown): Registration | null {
  if (!payload || typeof payload !== "object") return null;
  const { name, email, distance, requestId } = payload as Partial<Registration>;
  if (typeof name !== "string" || typeof email !== "string" || typeof requestId !== "string") return null;

  const cleanName = name.trim().replace(/\s+/g, " ");
  const cleanEmail = email.trim().toLowerCase();
  if (cleanName.length < 2 || cleanName.length > 80 || /[\p{Cc}\p{Cf}]/u.test(cleanName)) return null;
  if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return null;
  if (distance !== "5k" && distance !== "10k") return null;
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) return null;
  return { name: cleanName, email: cleanEmail, distance, requestId };
}

export function secondsUntilOpening(now: number, opensAt: number | null): number {
  return opensAt === null ? 0 : Math.max(0, Math.ceil((opensAt - now) / 1000));
}
