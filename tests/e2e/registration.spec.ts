import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { startQaEnvironment } from "../support/qa-environment.mjs";

let qa: Awaited<ReturnType<typeof startQaEnvironment>>;

const registration = (email = "corredora@example.test", distance = "5k") => ({
  name: "Ana Corredora",
  email,
  distance,
  requestId: randomUUID(),
});

test.beforeAll(async () => {
  test.setTimeout(90_000);
  qa = await startQaEnvironment();
});

test.afterAll(async () => {
  await qa?.close();
});

test("CP-F01 abre automáticamente y rechaza solicitudes anticipadas", async ({ page }, testInfo) => {
  await qa.seed({ opening: new Date(Date.now() + 6500) });
  await page.goto(qa.origin);
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reservar mi cupo" })).toHaveCount(0);
  const early = await page.request.post(qa.origin + "/api/registration", { data: registration() });
  expect(early.status()).toBe(403);
  expect(await early.json()).toEqual({ status: "before_open" });
  await testInfo.attach("Sala de espera", { body: await page.screenshot(), contentType: "image/png" });
  await expect(page.getByRole("button", { name: "Reservar mi cupo" })).toBeVisible({ timeout: 15_000 });
});

test("CP-F02 confirma el cupo y conserva el comprobante al recargar", async ({ page }, testInfo) => {
  await qa.seed({ opening: new Date(Date.now() - 60_000) });
  await page.goto(qa.origin);
  await page.getByLabel("Nombre completo").fill("Ana Corredora");
  await page.getByLabel("Correo electrónico").fill("ana@example.test");
  await page.getByRole("radio", { name: /10K/ }).check();
  await page.getByRole("button", { name: "Reservar mi cupo" }).click();
  await expect(page.getByRole("heading", { name: "Inscripción confirmada" })).toBeVisible();
  const code = await page.locator(".receipt-code code").innerText();
  expect(code).toMatch(/^KCL-[A-F0-9]{12}$/);
  expect(await qa.registrations("10k")).toBe(1);
  await page.reload();
  await expect(page.locator(".receipt-code code")).toHaveText(code);
  await testInfo.attach("Cupo confirmado", { body: await page.screenshot(), contentType: "image/png" });
});

test("CP-IA-01 el mismo correo no puede reservar en otra distancia", async ({ page }) => {
  await qa.seed({ opening: new Date(Date.now() - 60_000) });
  const first = await page.request.post(qa.origin + "/api/registration", { data: registration() });
  expect(first.status()).toBe(200);
  await page.goto(qa.origin);
  await page.getByLabel("Nombre completo").fill("Ana Corredora");
  await page.getByLabel("Correo electrónico").fill("CORREDORA@example.test");
  await page.getByRole("radio", { name: /10K/ }).check();
  await page.getByRole("button", { name: "Reservar mi cupo" }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Ya hay una inscripción registrada para ese correo.");
  expect(await qa.registrations("5k")).toBe(1);
  expect(await qa.registrations("10k")).toBe(0);
});

test("CP-I01 un reintento simultáneo devuelve el mismo código y consume un cupo", async ({ request }) => {
  await qa.seed({ opening: new Date(Date.now() - 60_000) });
  const entry = registration();
  const responses = await Promise.all(
    Array.from({ length: 2 }, () => request.post(qa.origin + "/api/registration", { data: entry })),
  );
  expect(responses.map((response) => response.status())).toEqual([200, 200]);
  const [first, retry] = await Promise.all(responses.map((response) => response.json()));
  expect(retry).toEqual(first);
  expect(await qa.registrations("5k")).toBe(1);
});

test("CP-S01 el rol anónimo no tiene acceso a las inscripciones", async () => {
  await expect(qa.readAsAnonymous()).rejects.toMatchObject({ code: "42501" });
});

test("CP-NF01 el contador se lee en una pantalla de 390 px", async ({ page }, testInfo) => {
  await qa.seed({ opening: new Date(Date.now() + 600_000) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(qa.origin);
  await expect(page.getByRole("timer")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await testInfo.attach("Sala de espera en móvil", { body: await page.screenshot(), contentType: "image/png" });
});
