import { describe, expect, it } from "vitest";
import { ExtractionSchema, extractionJsonSchema, isRealDate } from "../src/schema.js";
import { extraction } from "./helpers.js";

describe("ExtractionSchema", () => {
  it("accepts a complete extraction", () => {
    expect(ExtractionSchema.safeParse(extraction()).success).toBe(true);
  });

  it("accepts null for unknown fields instead of guesses", () => {
    const value = extraction({ date: null, dateText: null, time: null, price: null, venue: null });
    expect(ExtractionSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ["date in dd/mm/aaaa", { date: "12/03/2027" }, "date"],
    ["impossible date", { date: "2027-02-30" }, "date"],
    ["time without minutes", { time: "20h" }, "time"],
    ["reais sent as cents", { price: { kind: "paid", cents: 15 } }, "price"],
    ["fractional cents", { price: { kind: "paid", cents: 1500.5 } }, "price"],
    ["category outside the list", { category: "teatro infantil" }, "category"],
  ])("rejects %s", (_label, overrides, path) => {
    const result = ExtractionSchema.safeParse({ ...extraction(), ...overrides });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(path);
  });

  it("rejects unknown keys", () => {
    expect(ExtractionSchema.safeParse({ ...extraction(), extra: 1 }).success).toBe(false);
  });

  it("checks real calendar dates", () => {
    expect(isRealDate("2028-02-29")).toBe(true);
    expect(isRealDate("2027-02-29")).toBe(false);
  });
});

describe("extractionJsonSchema", () => {
  const schema = extractionJsonSchema();

  it("is strict: every key required, no extra keys, no $schema", () => {
    const properties = Object.keys(schema.properties as object);
    expect(schema.required).toEqual(properties);
    expect(schema.additionalProperties).toBe(false);
    expect(schema).not.toHaveProperty("$schema");
  });

  it("uses anyOf instead of oneOf", () => {
    const text = JSON.stringify(schema);
    expect(text).not.toContain("oneOf");
    expect(text).toContain("anyOf");
  });
});
