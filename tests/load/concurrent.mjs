import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { arch, platform, release } from "node:os";
import { startQaEnvironment } from "../support/qa-environment.mjs";

const attempts = 20;
const initialPlaces = 3;
const maxP95 = 2500;
const receiptFormat = /^KCL-[A-F0-9]{12}$/;
const reportFolder = new URL("../../reports/", import.meta.url);

async function sendRegistration(endpoint, index) {
  const started = performance.now();
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Corredor de carga " + (index + 1),
        email: "carga-" + (index + 1) + "@example.test",
        distance: "5k",
        requestId: randomUUID(),
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const payload = await response.json();
    return { http: response.status, result: payload.status, code: payload.code, ms: performance.now() - started };
  } catch (error) {
    return { http: null, result: "error", error: error.name, ms: performance.now() - started };
  }
}

function percentile(sorted, proportion) {
  return Math.round(sorted[Math.ceil(sorted.length * proportion) - 1] * 10) / 10;
}

const qa = await startQaEnvironment();
try {
  await qa.seed({ opening: new Date(Date.now() - 60_000), capacity5k: initialPlaces });
  await qa.warmConnections(attempts);
  const endpoint = qa.origin + "/api/registration";
  const warmup = await fetch(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  assert.equal(warmup.status, 400);
  await warmup.json();

  const at = new Date();
  const started = performance.now();
  const samples = await Promise.all(Array.from({ length: attempts }, (_, index) => sendRegistration(endpoint, index)));
  const totalMs = Math.round(performance.now() - started);
  const confirmed = samples.filter(({ http, result, code }) => http === 200 && result === "confirmed" && receiptFormat.test(code ?? ""));
  const rejected = samples.filter(({ http, result }) => http === 409 && result === "sold_out");
  const errors = samples.length - confirmed.length - rejected.length;
  const persisted = await qa.registrations("5k");
  const remaining = (await (await fetch(qa.origin + "/api/event")).json()).distances.find((row) => row.id === "5k").remaining;
  const durations = samples.map(({ ms }) => ms).sort((a, b) => a - b);
  const codes = new Set(confirmed.map(({ code }) => code)).size;
  const p95 = percentile(durations, 0.95);
  const simultaneousDbQueries = qa.peakReservations();
  const pass = confirmed.length === initialPlaces && rejected.length === attempts - initialPlaces &&
    errors === 0 && persisted === initialPlaces && remaining === 0 && codes === initialPlaces &&
    simultaneousDbQueries > 1 && p95 <= maxP95;

  const report = {
    case: "CP-NF02 Últimos tres cupos de 5K con reservas simultáneas",
    recordedAt: at.toISOString(),
    environment: {
      scope: "Compilación de producción de Next.js, PostgreSQL local y adaptador HTTP de pruebas para Supabase",
      node: process.version,
      database: qa.databaseVersion,
      system: [platform(), release(), arch()].join(" "),
    },
    attempts, initialPlaces,
    confirmed: confirmed.length,
    uniqueCodes: codes,
    expectedSoldOut: rejected.length,
    unexpectedErrors: errors,
    unexpectedErrorPercent: errors / attempts * 100,
    persistedRegistrations: persisted,
    remainingPlaces: remaining,
    peakSimultaneousReservationQueries: simultaneousDbQueries,
    latencyMs: { p50: percentile(durations, 0.5), p95, max: percentile(durations, 1), total: totalMs },
    labThresholdP95Ms: maxP95,
    verdict: pass ? "Aprobado" : "Fallido",
    samples: samples.map(({ http, result, ms, error }, index) => ({
      request: index + 1, http, result, ms: Math.round(ms * 10) / 10, ...(error ? { error } : {}),
    })),
  };

  const limaDate = new Intl.DateTimeFormat("es-PE", {
    dateStyle: "full", timeStyle: "medium", timeZone: "America/Lima",
  }).format(at);
  const markdown = [
    "# Prueba de reservas simultáneas de KM Cero Lima",
    "",
    "Caso CP-NF02. Se enviaron " + attempts + " solicitudes simultáneas con correos ficticios para reservar los últimos " + initialPlaces + " cupos de 5K.",
    "",
    "Ejecución del " + limaDate + " en hora de Lima. Se usó la compilación de producción de Next.js y PostgreSQL " + qa.databaseVersion + " local con un adaptador HTTP de pruebas para Supabase.",
    "",
    "| Indicador | Resultado |",
    "| --- | --- |",
    "| Solicitudes enviadas | " + attempts + " |",
    "| Reservas confirmadas y códigos únicos | " + confirmed.length + " de " + attempts + " y " + codes + " códigos únicos |",
    "| Rechazos esperados por cupo agotado | " + rejected.length + " |",
    "| Errores inesperados | " + errors + " |",
    "| Inscripciones persistidas | " + persisted + " |",
    "| Cupos restantes | " + remaining + " |",
    "| Pico de consultas de reserva simultáneas | " + simultaneousDbQueries + " |",
    "| Latencia p50 | " + report.latencyMs.p50 + " ms |",
    "| Latencia p95 | " + p95 + " ms |",
    "| Umbral de laboratorio p95 | " + maxP95 + " ms |",
    "| Resultado | " + report.verdict + " |",
    "",
    "Criterio de aceptación. Deben persistir tres inscripciones con códigos distintos, quedar cero cupos y obtenerse diecisiete rechazos esperados sin errores inesperados. El escenario exige consultas simultáneas y un p95 de hasta " + maxP95 + " ms.",
    "",
    "El resultado corresponde a una ráfaga local de veinte solicitudes. Las conexiones a PostgreSQL se abrieron previamente. La latencia incluye la API de la aplicación, el adaptador de pruebas y la consulta a PostgreSQL.",
    "",
  ].join("\n");

  await mkdir(reportFolder, { recursive: true });
  await writeFile(new URL("concurrencia.json", reportFolder), JSON.stringify(report, null, 2) + "\n");
  await writeFile(new URL("concurrencia.md", reportFolder), markdown);
  console.log(markdown);
  assert.equal(pass, true, "La prueba no cumplió sus criterios. Consulta reports/concurrencia.json.");
} finally {
  await qa.close();
}
