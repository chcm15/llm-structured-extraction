import { describe, expect, it } from "vitest";
import { dedupe, isSameEvent, mergeEvents } from "../src/dedupe.js";
import { eventRecord, OPTIONS } from "./helpers.js";

describe("isSameEvent", () => {
  const base = eventRecord();

  it("matches a reworded title at the same place and date", () => {
    expect(
      isSameEvent(
        base,
        eventRecord({ id: "x2", title: "sexta tem Cinema na Laje de novo", venue: "Galpão Ipê" }),
      ),
    ).toBe(true);
  });

  it("matches without a place when the start time agrees", () => {
    expect(isSameEvent(base, eventRecord({ title: "cinema na laje sexta", venue: null }))).toBe(
      true,
    );
  });

  it("keeps different events at the same place and date apart", () => {
    expect(isSameEvent(base, eventRecord({ title: "Oficina de bonecas de pano" }))).toBe(false);
  });

  it("keeps a weekly event on another date apart", () => {
    expect(isSameEvent(base, eventRecord({ date: "2027-03-12" }))).toBe(false);
  });

  it("never matches events without a date", () => {
    expect(isSameEvent(eventRecord({ date: null }), eventRecord({ date: null }))).toBe(false);
  });
});

describe("mergeEvents", () => {
  it("fills empty fields from the later source and clears their flags", () => {
    const a = eventRecord({
      contact: null,
      price: null,
      review: [{ field: "price", reason: "missing" }],
    });
    const b = eventRecord({
      id: "x2",
      sources: ["x2"],
      contact: "cine@example.com",
      price: { kind: "free" },
    });
    const merged = mergeEvents(a, b, OPTIONS);
    expect(merged.sources).toEqual(["x1", "x2"]);
    expect(merged.contact).toBe("cine@example.com");
    expect(merged.price).toEqual({ kind: "free" });
    expect(merged.review).toEqual([]);
  });

  it("keeps the first value and flags a conflict", () => {
    const a = eventRecord({ price: { kind: "paid", cents: 1000 } });
    const b = eventRecord({ id: "x2", sources: ["x2"], price: { kind: "paid", cents: 1500 } });
    const merged = mergeEvents(a, b, OPTIONS);
    expect(merged.price).toEqual({ kind: "paid", cents: 1000 });
    expect(merged.review).toContainEqual({ field: "price", reason: "source_conflict" });
  });
});

describe("dedupe", () => {
  it("merges three announcements of one event and keeps the others", () => {
    const records = [
      eventRecord(),
      eventRecord({ id: "x2", sources: ["x2"], title: "Oficina de bonecas de pano" }),
      eventRecord({ id: "x3", sources: ["x3"], title: "Galera, sexta tem Cinema na Laje" }),
      eventRecord({ id: "x4", sources: ["x4"], title: "cinema na laje", venue: null }),
    ];
    const { events, merges } = dedupe(records, OPTIONS);
    expect(merges).toBe(2);
    expect(events.map((e) => e.sources)).toEqual([["x1", "x3", "x4"], ["x2"]]);
  });
});
