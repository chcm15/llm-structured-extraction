import { describe, expect, it } from "vitest";
import { cleanTitle, isIncompleteAddress, normalizeExtraction } from "../src/normalize.js";
import { normalizeContact, parseDate, parsePrice, parseTime } from "../src/ptbr.js";
import { extraction, OPTIONS } from "./helpers.js";

const REF = "2027-03-03"; // a Wednesday

describe("parseDate relative to the reference date", () => {
  it.each([
    ["Sábado, 6 de março", "2027-03-06", false],
    ["domingo 7/3", "2027-03-07", false],
    ["dia 20/03/2027", "2027-03-20", false],
    ["domingo dia 7", "2027-03-07", false],
    ["dia 2", "2027-04-02", false],
    ["15 de fevereiro", "2028-02-15", false],
    ["amanhã às 19h", "2027-03-04", false],
    ["hoje", "2027-03-03", false],
    ["nesta sexta", "2027-03-05", false],
    ["sábado que vem", "2027-03-06", true],
    ["próximo domingo", "2027-03-07", true],
  ])("%s -> %s", (text, date, ambiguous) => {
    const parsed = parseDate(text, REF);
    expect(parsed?.date).toBe(date);
    expect(parsed?.ambiguous).toBe(ambiguous);
  });

  it("returns null when there is no date", () => {
    expect(parseDate("traga sua poesia", REF)).toBeNull();
  });
});

describe("parseTime", () => {
  it.each([
    ["a partir das 19h", "19:00"],
    ["20h30", "20:30"],
    ["19:30", "19:30"],
    ["às 8 da noite", "20:00"],
    ["10 da manhã", "10:00"],
    ["às 20 horas", "20:00"],
    ["meio-dia", "12:00"],
  ])("%s -> %s", (text, time) => {
    expect(parseTime(text)).toEqual({ time, ambiguous: false });
  });

  it("does not guess a bare 'às 8'", () => {
    expect(parseTime("Quinta, às 8.")).toEqual({ time: null, ambiguous: true });
  });
});

describe("parsePrice", () => {
  it.each([
    ["Entrada gratuita", { kind: "free" }],
    ["entrada franca", { kind: "free" }],
    ["Couvert R$ 15,00", { kind: "paid", cents: 1500 }],
    ["R$ 12,50", { kind: "paid", cents: 1250 }],
    ["10 reais por aula", { kind: "paid", cents: 1000 }],
  ])("%s", (text, price) => {
    expect(parsePrice(text).price).toEqual(price);
  });

  it("ignores prices of things sold at the event", () => {
    expect(parsePrice("Comidas a partir de R$ 3").price).toBeNull();
  });

  it("flags two different prices", () => {
    const parsed = parsePrice("antecipado R$ 20 / na porta R$ 25");
    expect(parsed.price).toEqual({ kind: "paid", cents: 2000 });
    expect(parsed.ambiguous).toBe(true);
  });

  it("flags a voluntary contribution instead of inventing a value", () => {
    expect(parsePrice("Contribuição voluntária")).toEqual({
      price: null,
      reais: null,
      ambiguous: true,
    });
  });
});

describe("normalizeExtraction", () => {
  it("builds startsAt with the local offset and canonical contact", () => {
    const event = normalizeExtraction("a", extraction({ contact: "(00)900001234" }), OPTIONS);
    expect(event.startsAt).toBe("2027-03-12T20:30:00-03:00");
    expect(event.contact).toBe("(00) 90000-1234");
    expect(event.review).toEqual([]);
  });

  it("corrects a wrong year using dateText and the reference date", () => {
    const event = normalizeExtraction(
      "a",
      extraction({ dateText: "12/03", date: "2026-03-12" }),
      OPTIONS,
    );
    expect(event.date).toBe("2027-03-12");
    expect(event.review).toContainEqual({ field: "date", reason: "date_mismatch" });
  });

  it("flags dates before the reference date", () => {
    const event = normalizeExtraction(
      "a",
      extraction({ dateText: null, date: "2027-01-10" }),
      OPTIONS,
    );
    expect(event.review).toContainEqual({ field: "date", reason: "past_date" });
  });

  it("flags missing fields, model doubts and incomplete addresses", () => {
    const event = normalizeExtraction(
      "a",
      extraction({ time: null, price: null, address: "Av. Central", uncertainFields: ["time"] }),
      OPTIONS,
    );
    expect(event.startsAt).toBeNull();
    expect(event.review).toEqual(
      expect.arrayContaining([
        { field: "time", reason: "model_uncertain" },
        { field: "time", reason: "missing" },
        { field: "price", reason: "missing" },
        { field: "address", reason: "incomplete_address" },
      ]),
    );
  });

  it("turns a paid price of zero into free", () => {
    const event = normalizeExtraction(
      "a",
      extraction({ price: { kind: "paid", cents: 0 } }),
      OPTIONS,
    );
    expect(event.price).toEqual({ kind: "free" });
  });
});

describe("small helpers", () => {
  it("cleans titles", () => {
    expect(cleanTitle("SARAU NA PRAÇA!!! 🎤")).toBe("Sarau na praça");
    expect(cleanTitle("  Clube   de leitura. ")).toBe("Clube de leitura");
  });

  it("detects incomplete addresses", () => {
    expect(isIncompleteAddress("Rua das Acácias, 120")).toBe(false);
    expect(isIncompleteAddress("Rua dos Ipês, s/n")).toBe(true);
    expect(isIncompleteAddress("Av. Central")).toBe(true);
  });

  it("normalizes contacts", () => {
    expect(normalizeContact(" Ateliê@Example.com ".trim())).toBe("ateliê@example.com");
    expect(normalizeContact("00 90000 1201")).toBe("(00) 90000-1201");
  });
});
