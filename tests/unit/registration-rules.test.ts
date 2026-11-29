import { describe, expect, test } from "@jest/globals";
import { parseRegistration, secondsUntilOpening } from "../../lib/registration-rules";

const registration = {
  name: "  Ana  Corredora  ",
  email: " ANA@EXAMPLE.TEST ",
  distance: "5k",
  requestId: "3db11766-393a-4eac-82f4-ea1e59f22903",
};

describe("Validación de inscripciones", () => {
  test("normaliza el nombre y correo antes de reservar", () => {
    expect(parseRegistration(registration)).toEqual({
      ...registration,
      name: "Ana Corredora",
      email: "ana@example.test",
    });
    expect(parseRegistration({ ...registration, distance: "10k" })?.distance).toBe("10k");
  });

  test.each([
    ["sin contenido", null],
    ["texto en lugar de objeto", "ana@example.test"],
    ["nombre ausente", { ...registration, name: undefined }],
    ["correo de tipo incorrecto", { ...registration, email: 42 }],
    ["sin identificador de solicitud", { ...registration, requestId: undefined }],
    ["nombre muy corto", { ...registration, name: "A" }],
    ["nombre muy largo", { ...registration, name: "A".repeat(81) }],
    ["marca de control en el nombre", { ...registration, name: "Ana\u202ESol" }],
    ["correo mal formado", { ...registration, email: "ana@example" }],
    ["correo demasiado largo", { ...registration, email: "a".repeat(242) + "@example.test" }],
    ["distancia inexistente", { ...registration, distance: "42k" }],
    ["identificador de solicitud no válido", { ...registration, requestId: "reserva-1" }],
  ])("rechaza %s", (_label, payload) => {
    expect(parseRegistration(payload)).toBeNull();
  });
});

describe("Cuenta regresiva", () => {
  const opening = Date.parse("2026-12-13T12:00:00-05:00");

  test("muestra diez minutos al ingresar a las 11:50, hora de Lima", () => {
    const arrival = Date.parse("2026-12-13T11:50:00-05:00");
    expect(secondsUntilOpening(arrival, opening)).toBe(600);
  });

  test("redondea el último segundo sin adelantar la apertura", () => {
    expect(secondsUntilOpening(opening - 1, opening)).toBe(1);
  });

  test("muestra cero a la hora exacta, después de la hora y si no existe fecha", () => {
    expect(secondsUntilOpening(opening, opening)).toBe(0);
    expect(secondsUntilOpening(opening + 1_000, opening)).toBe(0);
    expect(secondsUntilOpening(opening, null)).toBe(0);
  });
});
