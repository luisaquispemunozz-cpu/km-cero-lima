export const raceDistances = [
  { id: "5k", label: "5K", capacity: 150, description: "Una distancia para empezar o probar tu ritmo." },
  { id: "10k", label: "10K", capacity: 100, description: "Un recorrido más largo por la Costa Verde." },
] as const;

export type DistanceId = (typeof raceDistances)[number]["id"];

export type RaceStatus = {
  mode: "demo" | "supabase" | "unavailable";
  now: string;
  opensAt: string | null;
  distances: { id: DistanceId; capacity: number; remaining: number }[];
};

export type Registration = {
  requestId: string;
  name: string;
  email: string;
  distance: DistanceId;
};

export type RegistrationResult =
  | { status: "confirmed"; code: string }
  | { status: "invalid" | "before_open" | "sold_out" | "duplicate" | "unavailable" };

export const raceDate = new Date("2027-01-17T07:00:00-05:00");
export const limaTimeZone = "America/Lima";

export const formatRaceDate = (date: string | Date) =>
  new Intl.DateTimeFormat("es-PE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: limaTimeZone,
  }).format(new Date(date));

export const formatRaceTime = (date: string | Date) =>
  new Intl.DateTimeFormat("es-PE", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: limaTimeZone,
  }).format(new Date(date));
