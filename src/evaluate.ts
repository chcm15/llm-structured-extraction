import type { ExpectedFile } from "./data.js";
import type { EventRecord } from "./event.js";
import { placeKey } from "./normalize.js";
import type { PipelineResult } from "./pipeline.js";
import { diceSimilarity } from "./ptbr.js";
import { FIELDS, type Field } from "./schema.js";

/** Titles are free text: near matches count (minor wording, punctuation, case). */
export const TITLE_SIMILARITY_MIN = 0.85;

export interface FieldError {
  source: string;
  field: Field;
  expected: unknown;
  actual: unknown;
}

export interface Evaluation {
  texts: number;
  expectedEvents: number;
  foundEvents: number;
  extraEvents: number;
  missedEvents: string[];
  fieldAccuracy: Record<Field, number>;
  overallAccuracy: number;
  fieldErrors: FieldError[];
  /** Expected null, got a value: the pipeline made something up. */
  inventedFields: number;
  firstPassValid: number;
  repairAttempts: number;
  repairSucceeded: number;
  partial: number;
  rejected: number;
  notEventsDiscarded: number;
  notEventsExpected: number;
  duplicatesExpected: number;
  duplicatesRemoved: number;
  wrongMerges: number;
  reviewExpected: number;
  reviewHit: number;
  reviewFlagged: number;
  reviewFlaggedExpected: number;
}

export function fieldMatches(field: Field, expected: unknown, actual: unknown): boolean {
  if (expected === null || actual === null) return expected === actual;
  if (field === "title")
    return diceSimilarity(String(expected), String(actual)) >= TITLE_SIMILARITY_MIN;
  if (field === "venue" || field === "address") {
    return placeKey(String(expected)) === placeKey(String(actual));
  }
  return JSON.stringify(expected) === JSON.stringify(actual);
}

export function evaluate(
  result: PipelineResult,
  expected: ExpectedFile,
  texts: number,
): Evaluation {
  const correct = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;
  const fieldErrors: FieldError[] = [];
  const used = new Set<EventRecord>();
  const missedEvents: string[] = [];
  let invented = 0;
  let reviewExpected = 0;
  let reviewHit = 0;
  let reviewFlaggedExpected = 0;

  for (const gold of expected.events) {
    // The predicted event that shares the most sources with the gold one.
    let best: EventRecord | undefined;
    let bestShared = 0;
    for (const event of result.events) {
      const shared = event.sources.filter((s) => gold.sources.includes(s)).length;
      if (shared > bestShared) {
        best = event;
        bestShared = shared;
      }
    }
    if (!best) {
      missedEvents.push(gold.sources.join("+"));
      continue;
    }
    used.add(best);
    const flagged = new Set(best.review.map((f) => f.field));
    for (const field of FIELDS) {
      const actual = best[field];
      const wanted = gold[field];
      if (fieldMatches(field, wanted, actual)) correct[field]++;
      else fieldErrors.push({ source: gold.sources.join("+"), field, expected: wanted, actual });
      if (wanted === null && actual !== null) invented++;
    }
    reviewExpected += gold.review.length;
    reviewHit += gold.review.filter((f) => flagged.has(f)).length;
    reviewFlaggedExpected += [...flagged].filter((f) => gold.review.includes(f)).length;
  }

  const found = expected.events.length - missedEvents.length;
  const fieldAccuracy = Object.fromEntries(
    FIELDS.map((f) => [f, found === 0 ? 0 : correct[f] / found]),
  ) as Record<Field, number>;
  const totalCorrect = FIELDS.reduce((sum, f) => sum + correct[f], 0);

  // Pairs of sources merged together, compared with the gold pairs.
  const goldPair = new Set<string>();
  for (const gold of expected.events) for (const pair of pairs(gold.sources)) goldPair.add(pair);
  let wrongMerges = 0;
  for (const event of result.events)
    for (const pair of pairs(event.sources)) if (!goldPair.has(pair)) wrongMerges++;

  const runs = result.runs;
  const repairAttempts = runs.filter((r) => r.firstIssues.length > 0).length;
  return {
    texts,
    expectedEvents: expected.events.length,
    foundEvents: found,
    extraEvents: result.events.filter((e) => !used.has(e)).length,
    missedEvents,
    fieldAccuracy,
    overallAccuracy: found === 0 ? 0 : totalCorrect / (found * FIELDS.length),
    fieldErrors,
    inventedFields: invented,
    firstPassValid: runs.filter((r) => r.firstIssues.length === 0 && r.status !== "rejected")
      .length,
    repairAttempts,
    repairSucceeded: runs.filter((r) => r.firstIssues.length > 0 && r.repairIssues.length === 0)
      .length,
    partial: runs.filter((r) => r.status === "partial").length,
    rejected: runs.filter((r) => r.status === "rejected").length,
    notEventsDiscarded: runs.filter(
      (r) => r.status === "not_event" && expected.notEvents.includes(r.id),
    ).length,
    notEventsExpected: expected.notEvents.length,
    duplicatesExpected: expected.events.reduce((sum, e) => sum + e.sources.length - 1, 0),
    duplicatesRemoved: result.merges,
    wrongMerges,
    reviewExpected,
    reviewHit,
    reviewFlagged: result.events.reduce(
      (sum, e) => sum + new Set(e.review.map((f) => f.field)).size,
      0,
    ),
    reviewFlaggedExpected,
  };
}

function pairs(sources: string[]): string[] {
  const out: string[] = [];
  const sorted = [...sources].sort();
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) out.push(`${sorted[i]}|${sorted[j]}`);
  }
  return out;
}
