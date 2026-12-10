import { describe, expect, it } from "vitest";
import { ExpectedFileSchema, loadJson, PostsFileSchema } from "../src/data.js";
import { evaluate } from "../src/evaluate.js";
import { FakeExtractor } from "../src/fake-extractor.js";
import { runPipeline } from "../src/pipeline.js";
import { renderReport } from "../src/report.js";

async function run() {
  const data = await loadJson("data/posts.json", PostsFileSchema);
  const expected = await loadJson("data/expected.json", ExpectedFileSchema);
  const options = { referenceDate: data.referenceDate, timezoneOffset: data.timezoneOffset };
  const result = await runPipeline(data.posts, new FakeExtractor(), options);
  return { data, expected, result, ev: evaluate(result, expected, data.posts.length) };
}

describe("end to end with the fake extractor", () => {
  it("covers the dataset shape", async () => {
    const { data, expected } = await run();
    expect(data.posts.length).toBeGreaterThanOrEqual(25);
    const sources = expected.events.flatMap((e) => e.sources).concat(expected.notEvents);
    expect(new Set(sources).size).toBe(data.posts.length);
  });

  it("finds every event, removes every duplicate and merges nothing wrong", async () => {
    const { ev } = await run();
    expect(ev.foundEvents).toBe(ev.expectedEvents);
    expect(ev.extraEvents).toBe(0);
    expect(ev.duplicatesRemoved).toBe(ev.duplicatesExpected);
    expect(ev.wrongMerges).toBe(0);
    expect(ev.notEventsDiscarded).toBe(ev.notEventsExpected);
  });

  it("repairs what it can and never invents a value", async () => {
    const { ev } = await run();
    expect(ev.repairAttempts).toBeGreaterThan(0);
    expect(ev.repairSucceeded).toBeGreaterThan(0);
    expect(ev.partial).toBe(1);
    expect(ev.rejected).toBe(0);
    expect(ev.inventedFields).toBe(0);
  });

  it("reaches the expected accuracy and flags what the gold standard flags", async () => {
    const { ev } = await run();
    expect(ev.overallAccuracy).toBeGreaterThanOrEqual(0.95);
    expect(ev.fieldAccuracy.date).toBe(1);
    expect(ev.fieldAccuracy.price).toBe(1);
    expect(ev.reviewHit).toBe(ev.reviewExpected);
  });

  it("is deterministic", async () => {
    const a = await run();
    const b = await run();
    const meta = { extractor: "fake", referenceDate: a.data.referenceDate };
    expect(renderReport(a.result, a.ev, meta)).toBe(renderReport(b.result, b.ev, meta));
  });
});
