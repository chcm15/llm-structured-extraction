import type { EventRecord, ReviewFlag } from "./event.js";
import { fold, normalizeContact, parseDate } from "./ptbr.js";
import type { Extraction, Field } from "./schema.js";

export interface NormalizeOptions {
  referenceDate: string;
  /** e.g. "-03:00" */
  timezoneOffset: string;
}

/** Fields that must exist for the event to be published without a human look. */
const REQUIRED: Field[] = ["date", "time", "price"];

export function cleanTitle(raw: string): string {
  const title = raw
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .replace(/[\s!.,;:-]+$/u, "")
    .trim();
  // ALL CAPS reads as shouting; keep the first letter only.
  if (title === title.toUpperCase() && /\p{L}/u.test(title)) {
    return title.charAt(0) + title.slice(1).toLowerCase();
  }
  return title;
}

/** An address without a number (or with "s/n") is not enough to find the place. */
export function isIncompleteAddress(address: string): boolean {
  return !/,\s?\d+/.test(address) || /s\/n/i.test(address);
}

/**
 * Turns a valid extraction into an event. The model's date is checked against the
 * deterministic reading of `dateText` and the reference date: on disagreement the
 * deterministic reading wins and the field goes to review.
 */
export function normalizeExtraction(
  id: string,
  extraction: Extraction,
  options: NormalizeOptions,
  extraFlags: ReviewFlag[] = [],
): EventRecord {
  const review: ReviewFlag[] = [...extraFlags];
  for (const field of extraction.uncertainFields) review.push({ field, reason: "model_uncertain" });

  let date = extraction.date;
  if (extraction.dateText) {
    const parsed = parseDate(extraction.dateText, options.referenceDate);
    if (parsed && date && parsed.date !== date && !parsed.hasYear && isPlausible(parsed.date)) {
      date = parsed.date;
      review.push({ field: "date", reason: "date_mismatch" });
    }
  }
  if (date && date < options.referenceDate) review.push({ field: "date", reason: "past_date" });

  const price =
    extraction.price?.kind === "paid" && extraction.price.cents === 0
      ? { kind: "free" as const }
      : extraction.price;

  const event: EventRecord = {
    id,
    sources: [id],
    title: cleanTitle(extraction.title),
    date,
    time: extraction.time,
    startsAt: null,
    venue: extraction.venue ? extraction.venue.replace(/\s+/g, " ").trim() : null,
    address: extraction.address ? extraction.address.replace(/\s+/g, " ").trim() : null,
    price,
    category: extraction.category,
    contact: extraction.contact ? normalizeContact(extraction.contact) : null,
    review,
  };
  return finalizeEvent(event, options);
}

function isPlausible(iso: string): boolean {
  return !Number.isNaN(Date.parse(`${iso}T00:00:00Z`));
}

/** Recomputes startsAt and the flags that depend only on the current values. */
export function finalizeEvent(event: EventRecord, options: NormalizeOptions): EventRecord {
  const derived = new Set(["missing", "incomplete_address"]);
  const review = event.review.filter((f) => !derived.has(f.reason));
  for (const field of REQUIRED) {
    if (event[field as "date" | "time" | "price"] === null)
      review.push({ field, reason: "missing" });
  }
  if (event.venue === null && event.address === null)
    review.push({ field: "venue", reason: "missing" });
  if (event.address !== null && isIncompleteAddress(event.address)) {
    review.push({ field: "address", reason: "incomplete_address" });
  }
  return {
    ...event,
    startsAt:
      event.date && event.time ? `${event.date}T${event.time}:00${options.timezoneOffset}` : null,
    review: dedupeFlags(review),
  };
}

export function dedupeFlags(flags: ReviewFlag[]): ReviewFlag[] {
  const seen = new Set<string>();
  return flags.filter((f) => {
    const key = `${f.field}:${f.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Key used to compare places: folded, without punctuation. */
export function placeKey(value: string): string {
  return fold(value)
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .trim();
}
