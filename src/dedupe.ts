import type { EventRecord, ReviewFlag } from "./event.js";
import { finalizeEvent, type NormalizeOptions, placeKey } from "./normalize.js";
import { diceSimilarity, overlapCoefficient } from "./ptbr.js";
import type { Field } from "./schema.js";

export const TITLE_OVERLAP_MIN = 0.5;
export const VENUE_SIMILARITY_MIN = 0.5;

/**
 * Two records are the same event when they share the date, their titles share most
 * content words, and either the place or the start time agrees.
 */
export function isSameEvent(a: EventRecord, b: EventRecord): boolean {
  if (!a.date || a.date !== b.date) return false;
  if (overlapCoefficient(a.title, b.title) < TITLE_OVERLAP_MIN) return false;
  const venueAgrees =
    a.venue !== null &&
    b.venue !== null &&
    diceSimilarity(placeKey(a.venue), placeKey(b.venue)) >= VENUE_SIMILARITY_MIN;
  const timeAgrees = a.time !== null && a.time === b.time;
  return venueAgrees || timeAgrees;
}

const MERGED_FIELDS = [
  "title",
  "date",
  "time",
  "venue",
  "address",
  "price",
  "category",
  "contact",
] as const;

/**
 * Merges `b` into `a`. The earliest source wins; empty fields are filled from later
 * sources; different non-empty values are kept from `a` and flagged as a conflict.
 */
export function mergeEvents(
  a: EventRecord,
  b: EventRecord,
  options: NormalizeOptions,
): EventRecord {
  const merged: EventRecord = { ...a, sources: [...a.sources, ...b.sources] };
  const review: ReviewFlag[] = [...a.review];
  for (const field of MERGED_FIELDS) {
    const left = a[field];
    const right = b[field];
    if (left === null && right !== null) {
      (merged as unknown as Record<string, unknown>)[field] = right;
      // The value now comes from b: a's doubts about it no longer apply, b's do.
      dropFlags(review, field);
      review.push(...b.review.filter((f) => f.field === field));
    } else if (left !== null && right !== null && field !== "title" && !sameValue(left, right)) {
      if (field === "venue" || field === "address") continue; // spelling varies; key decides
      review.push({ field, reason: "source_conflict" });
    }
  }
  return finalizeEvent({ ...merged, review }, options);
}

function dropFlags(flags: ReviewFlag[], field: Field): void {
  for (let i = flags.length - 1; i >= 0; i--) if (flags[i]?.field === field) flags.splice(i, 1);
}

function sameValue(x: unknown, y: unknown): boolean {
  return JSON.stringify(x) === JSON.stringify(y);
}

export interface DedupeResult {
  events: EventRecord[];
  merges: number;
}

/** Greedy clustering in source order: each record joins the first cluster it matches. */
export function dedupe(records: EventRecord[], options: NormalizeOptions): DedupeResult {
  const events: EventRecord[] = [];
  let merges = 0;
  for (const record of records) {
    const index = events.findIndex((e) => isSameEvent(e, record));
    const target = index >= 0 ? events[index] : undefined;
    if (target) {
      events[index] = mergeEvents(target, record, options);
      merges++;
    } else {
      events.push(record);
    }
  }
  return { events, merges };
}
