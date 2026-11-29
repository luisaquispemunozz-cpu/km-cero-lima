import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

const host = "127.0.0.1";
const event = "km-cero-lima";
const migrations = new URL("../../supabase/migrations/001_km_cero_lima.sql", import.meta.url);
const statusQuery = "select public.kcl_race_status($1) as result";
const reserveQuery = "select public.kcl_reserve($1, $2, $3, $4, $5) as result";

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

async function freePort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function withRole(pool, role, operation) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(role === "anon" ? "set local role anon" : "set local role service_role");
    const result = await operation(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, { "Content-Type": "application/json" });
  response.end(JSON.stringify(value));
}

// This loopback fixture implements only the two PostgREST calls used by the web app.
// The actual PostgreSQL functions, permissions and row locks come from the Supabase migration.
function createLocalGateway(pool, secret) {
  let activeReservations = 0;
  let peakReservations = 0;

  const server = createServer(async (request, response) => {
    if (request.method !== "POST" || request.headers.apikey !== secret) {
      sendJson(response, 403, { error: "Fixture request denied" });
      return;
    }
    const isStatus = request.url === "/rest/v1/rpc/kcl_race_status";
    const isReservation = request.url === "/rest/v1/rpc/kcl_reserve";
    if (!isStatus && !isReservation) {
      sendJson(response, 404, { error: "Fixture route unavailable" });
      return;
    }

    try {
      let body = "";
      for await (const chunk of request) body += chunk;
      const input = JSON.parse(body);
      const values = isStatus ? [input.p_event] :
        [input.p_event, input.p_distance, input.p_name, input.p_email, input.p_request_id];

      const result = await withRole(pool, "service_role", async (client) => {
        if (!isReservation) return client.query(statusQuery, values);
        activeReservations += 1;
        peakReservations = Math.max(peakReservations, activeReservations);
        try {
          return await client.query(reserveQuery, values);
        } finally {
          activeReservations -= 1;
        }
      });
      sendJson(response, 200, result.rows[0]?.result ?? null);
    } catch (error) {
      console.error("El adaptador de pruebas no pudo ejecutar la consulta:", error.message);
      sendJson(response, 500, { error: "Fixture query failed" });
    }
  });

  return { server, peakReservations: () => peakReservations };
}

export async function startQaEnvironment() {
  const parent = await realpath(tmpdir());
  const sandbox = await mkdtemp(join(parent, "km-cero-qa-"));
  if (dirname(await realpath(sandbox)) !== parent) throw new Error("Ubicación temporal inesperada");

  const port = await freePort();
  const user = "kcl_qa";
  const password = randomBytes(18).toString("hex");
  const secret = "sb_secret_qa_" + randomBytes(18).toString("hex");
  const postgres = new EmbeddedPostgres({
    databaseDir: join(sandbox, "postgres"),
    port,
    user,
    password,
    authMethod: "scram-sha-256",
    persistent: true,
    postgresFlags: ["-h", host],
    autoRehydrateSymlinks: true,
    onLog: () => {},
  });

  let pool;
  let gateway;
  let app;
  let databaseStarted = false;
  const openConnections = new Set();

  async function close() {
    if (app && app.exitCode === null && app.signalCode === null) {
      const exited = once(app, "exit");
      app.kill();
      await exited;
    }
    if (gateway?.server.listening) {
      gateway.server.closeAllConnections();
      await new Promise((resolve) => gateway.server.close(resolve));
    }
    if (pool) {
      await pool.end();
      // Idle clients can still be disconnecting after pool.end() resolves.
      await Promise.all(openConnections);
    }
    if (databaseStarted) await postgres.stop();
    await rm(sandbox, { recursive: true, force: true, maxRetries: 3 });
  }

  try {
    await postgres.initialise();
    await postgres.start();
    databaseStarted = true;
    pool = new pg.Pool({
      host, port, user, password,
      database: "postgres",
      max: 24,
      idleTimeoutMillis: 15_000,
    });
    pool.on("connect", (client) => {
      const disconnected = new Promise((resolve) => client.once("end", resolve));
      openConnections.add(disconnected);
      void disconnected.then(() => openConnections.delete(disconnected));
    });
    await pool.query("create role anon; create role authenticated; create role service_role bypassrls");
    await pool.query(await readFile(migrations, "utf8"));
    const databaseVersion = (await pool.query("show server_version")).rows[0].server_version;

    gateway = createLocalGateway(pool, secret);
    const gatewayPort = await listen(gateway.server);
    const appPort = await freePort();
    const origin = "http://" + host + ":" + appPort;
    let appOutput = "";
    let appError;
    app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", host, "--port", String(appPort)], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        SUPABASE_URL: "http://" + host + ":" + gatewayPort,
        SUPABASE_SECRET_KEY: secret,
      },
    });
    app.on("error", (error) => { appError = error; });
    for (const stream of [app.stdout, app.stderr]) {
      stream.on("data", (chunk) => { appOutput = (appOutput + chunk).slice(-5000); });
    }

    let ready = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (appError) throw appError;
      if (app.exitCode !== null) break;
      const response = await fetch(origin + "/api/event", { signal: AbortSignal.timeout(1500) }).catch(() => null);
      if (response?.ok) {
        const status = await response.json();
        if (status.mode === "supabase") {
          ready = true;
          break;
        }
      }
      await wait(150);
    }
    if (!ready) throw new Error("La compilación de Next.js no inició en QA. Ejecuta npm run build.\n" + appOutput);

    return {
      origin,
      close,
      databaseVersion,
      peakReservations: gateway.peakReservations,
      async warmConnections(count) {
        await Promise.all(Array.from({ length: count }, () => pool.query("select 1")));
      },
      async seed({ opening, capacity5k = 150 }) {
        const client = await pool.connect();
        try {
          await client.query("begin");
          await client.query("truncate public.kcl_registrations");
          await client.query("update public.kcl_events set opens_at = $1 where slug = $2", [opening, event]);
          await client.query(
            "update public.kcl_distances set reserved = 0, capacity = case when distance = '5k' then $1 else 100 end where event_slug = $2",
            [capacity5k, event],
          );
          await client.query("commit");
        } catch (error) {
          await client.query("rollback").catch(() => {});
          throw error;
        } finally {
          client.release();
        }
      },
      async registrations(distance) {
        const result = await pool.query(
          "select count(*)::int as total from public.kcl_registrations where event_slug = $1 and distance = $2",
          [event, distance],
        );
        return result.rows[0].total;
      },
      readAsAnonymous() {
        return withRole(pool, "anon", (client) => client.query("select * from public.kcl_registrations"));
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
