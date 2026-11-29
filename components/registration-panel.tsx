"use client";

import { CalendarDays, Check, Clock3, Copy, LockKeyhole, Ticket } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { formatRaceDate, formatRaceTime, raceDistances, type DistanceId, type RaceStatus, type RegistrationResult } from "@/lib/race";
import { secondsUntilOpening } from "@/lib/registration-rules";

const units = [
  ["Días", 86_400],
  ["Horas", 3_600],
  ["Minutos", 60],
  ["Segundos", 1],
] as const;

const errors = {
  invalid: "Revisa el nombre, el correo y la distancia.",
  before_open: "Las inscripciones todavía no han abierto.",
  sold_out: "Esa distancia se quedó sin cupos. Puedes elegir otra si está disponible.",
  duplicate: "Ya hay una inscripción registrada para ese correo.",
  unavailable: "No se pudo completar la inscripción. Puedes reintentar en unos segundos.",
};

const receiptKey = "km-cero-lima-receipt-v1";
type Receipt = { code: string; distance: DistanceId };
type RequestAttempt = { values: string; id: string };

export function RegistrationPanel({ initial }: { initial: RaceStatus }) {
  const [race, setRace] = useState(initial);
  const [now, setNow] = useState(Date.parse(initial.now));
  const clock = useRef({ server: Date.parse(initial.now), local: 0 });
  const [syncIssue, setSyncIssue] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [distance, setDistance] = useState<DistanceId>("5k");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [copied, setCopied] = useState(false);
  const lastAttempt = useRef<RequestAttempt | null>(null);
  const syncSequence = useRef(0);

  const opensAt = race.opensAt ? Date.parse(race.opensAt) : null;
  const secondsLeft = secondsUntilOpening(now, opensAt);
  const demo = race.mode === "demo";
  const open = opensAt !== null && Date.parse(race.now) >= opensAt;
  const opening = opensAt !== null && secondsLeft === 0 && !open;
  const soldOut = open && race.distances.every((option) => option.remaining <= 0);
  const selectedDistance = race.distances.find((option) => option.id === distance);
  const allowRegistration = open && !soldOut && !receipt;

  useEffect(() => {
    clock.current.local = performance.now();
    const timer = window.setInterval(() => {
      setNow(clock.current.server + performance.now() - clock.current.local);
    }, 250);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = JSON.parse(sessionStorage.getItem(receiptKey + "." + initial.mode) ?? "null") as Receipt | null;
        if (saved && /^KCL-[A-F0-9]{12}$/.test(saved.code) && (saved.distance === "5k" || saved.distance === "10k")) {
          setReceipt(saved);
        }
      } catch {
        // The form remains available when browser storage is restricted.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initial.mode]);

  const syncRace = useCallback(async (startDemo = false) => {
    const sequence = ++syncSequence.current;
    const sent = performance.now();
    try {
      const response = await fetch("/api/event", {
        method: startDemo ? "POST" : "GET",
        headers: startDemo ? { "Content-Type": "application/json" } : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Estado no disponible");
      const status = await response.json() as RaceStatus;
      const arrived = performance.now();
      const server = Date.parse(status.now) + (arrived - sent) / 2;
      if (sequence !== syncSequence.current) return;
      clock.current = { server, local: arrived };
      setNow(server);
      setRace(status);
      setSyncIssue(false);
    } catch {
      if (sequence === syncSequence.current) setSyncIssue(true);
    }
  }, []);

  useEffect(() => {
    if (race.mode === "unavailable") return;
    let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      await syncRace();
      pending = false;
    };
    const first = opening ? window.setTimeout(refresh, 160 + Math.random() * 450) : undefined;
    const repeat = window.setInterval(refresh, opening ? 4_000 : open ? 20_000 + Math.random() * 5_000 : 90_000 + Math.random() * 25_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(repeat);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [opening, open, race.mode, syncRace]);

  async function startPreview() {
    setPreviewing(true);
    await syncRace(true);
    setPreviewing(false);
  }

  function useSampleData() {
    setName("Corredor de Prueba");
    setEmail("corredor-" + crypto.randomUUID().slice(0, 8) + "@example.test");
    const available = race.distances.find((option) => option.remaining > 0);
    if (available) setDistance(available.id);
    setFormError("");
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!allowRegistration || submitting) return;
    setFormError("");
    const normalized = { name: name.trim().replace(/\s+/g, " "), email: email.trim().toLowerCase(), distance };
    if (demo && !normalized.email.endsWith("@example.test")) {
      setFormError("Para esta prueba usa un correo ficticio que termine en @example.test.");
      return;
    }
    const values = JSON.stringify(normalized);
    if (lastAttempt.current?.values !== values) lastAttempt.current = { values, id: crypto.randomUUID() };
    setSubmitting(true);
    try {
      const response = await fetch("/api/registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...normalized, requestId: lastAttempt.current.id }),
        signal: AbortSignal.timeout(12_000),
      });
      const result = await response.json() as RegistrationResult;
      if (result.status !== "confirmed") {
        setFormError(errors[result.status] ?? errors.unavailable);
        if (result.status === "sold_out" || result.status === "before_open") void syncRace();
        return;
      }
      const confirmed = { code: result.code, distance };
      setReceipt(confirmed);
      try {
        sessionStorage.setItem(receiptKey + "." + race.mode, JSON.stringify(confirmed));
      } catch {}
      void syncRace();
    } catch {
      setFormError(errors.unavailable);
    } finally {
      setSubmitting(false);
    }
  }

  async function copyCode() {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="registration" id="inscripcion" aria-labelledby="registration-title">
      <div className="registration-top">
        <p className="phase" role="status">
          <span aria-hidden="true" />
          {receipt ? "Cupo confirmado" : race.mode === "unavailable" ? "Registro no disponible" : soldOut ? "Cupos agotados" : open ? "Registro abierto" : "Sala de espera"}
        </p>
        <Ticket className="registration-icon" size={23} aria-hidden="true" />
      </div>

      <h2 id="registration-title">{receipt ? "Inscripción confirmada" : "Inscripciones"}</h2>
      {receipt ? (
        <div className="receipt">
          <p>Tu cupo para <strong>{receipt.distance.toUpperCase()}</strong> está reservado. Guarda tu código de confirmación.</p>
          <div className="receipt-code">
            <code>{receipt.code}</code>
            <button type="button" className="icon-button" onClick={copyCode} aria-label={copied ? "Código copiado" : "Copiar código"}>
              {copied ? <Check size={19} /> : <Copy size={19} />}
            </button>
          </div>
          <p className="message" role="status">{copied ? "Código copiado." : "Puedes mostrar el código desde esta pantalla."}</p>
        </div>
      ) : race.mode === "unavailable" ? (
        <div className="waiting">
          <p>Por el momento no se puede consultar el horario de inscripción.</p>
          <button type="button" className="secondary-button" onClick={() => void syncRace()}>Volver a consultar</button>
        </div>
      ) : soldOut ? (
        <div className="waiting">
          <p>Se reservaron todos los cupos de 5K y 10K.</p>
        </div>
      ) : allowRegistration ? (
        <form onSubmit={register} className="registration-form">
          <p>Elige tu distancia y completa tus datos.</p>
          <fieldset disabled={submitting}>
            <legend>Distancia</legend>
            <div className="distance-options">
              {raceDistances.map((option) => {
                const available = race.distances.find((item) => item.id === option.id)?.remaining ?? 0;
                return (
                  <label className="distance-option" key={option.id}>
                    <input type="radio" name="distance" checked={distance === option.id} disabled={!available} onChange={() => setDistance(option.id)} />
                    <span><strong>{option.label}</strong><small>{available ? available + " cupos" : "Agotado"}</small></span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <label className="field">Nombre completo
            <input value={name} onChange={(event) => setName(event.target.value)} name="name" autoComplete={demo ? "off" : "name"} minLength={2} maxLength={80} required />
          </label>
          <label className="field">Correo electrónico
            <input value={email} onChange={(event) => setEmail(event.target.value)} name="email" type="email" autoComplete={demo ? "off" : "email"} maxLength={254} required />
          </label>
          {demo && <button className="text-button sample-button" type="button" onClick={useSampleData} disabled={submitting}>Usar datos de prueba</button>}
          {formError && <p className="form-error" role="alert">{formError}</p>}
          <button className="primary-button" type="submit" disabled={submitting || !selectedDistance?.remaining}>
            {submitting ? "Reservando…" : "Reservar mi cupo"} <Ticket aria-hidden="true" size={20} />
          </button>
        </form>
      ) : (
        <div className="waiting">
          {race.opensAt && (
            <div className="opening-date">
              <CalendarDays size={19} aria-hidden="true" />
              <div>
                <span>Apertura de inscripciones</span>
                <time dateTime={race.opensAt}>{formatRaceDate(race.opensAt)} · {formatRaceTime(race.opensAt)}</time>
              </div>
            </div>
          )}
          <div className="countdown" role="timer" aria-label="Tiempo restante hasta la apertura">
            {units.map(([label, scale], index) => {
              const value = index === 0 ? Math.floor(secondsLeft / scale)
                : Math.floor(secondsLeft / scale) % (index === 1 ? 24 : 60);
              return <div key={label}><strong>{String(value).padStart(2, "0")}</strong><span>{label}</span></div>;
            })}
          </div>
          <div className="waiting-note">
            {opening ? <Clock3 size={18} aria-hidden="true" /> : <LockKeyhole size={18} aria-hidden="true" />}
            <p>{opening ? "Confirmando la apertura…" : "El formulario se abrirá automáticamente. Puedes dejar esta página abierta."}</p>
          </div>
          {demo && secondsLeft > 30 && (
            <button type="button" className="text-button demo-button" onClick={startPreview} disabled={previewing}>
              {previewing ? "Preparando la prueba…" : "Simular apertura en 15 segundos"}
            </button>
          )}
        </div>
      )}

      {syncIssue && <p className="form-error" role="alert">No se pudo consultar el estado. {opening ? "Reintentaremos automáticamente." : "Puedes intentarlo de nuevo."}</p>}
    </section>
  );
}
