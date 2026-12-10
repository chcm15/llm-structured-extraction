import type { Category, Field, Price } from "./schema.js";

export type ReviewReason =
  | "model_uncertain"
  | "missing"
  | "incomplete_address"
  | "invalid_after_repair"
  | "date_mismatch"
  | "past_date"
  | "source_conflict";

export interface ReviewFlag {
  field: Field;
  reason: ReviewReason;
}

/** One event after validation and normalization. `sources` lists the texts behind it. */
export interface EventRecord {
  id: string;
  sources: string[];
  title: string;
  date: string | null;
  time: string | null;
  /** date + time with the local offset, when both are known. */
  startsAt: string | null;
  venue: string | null;
  address: string | null;
  price: Price | null;
  category: Category;
  contact: string | null;
  review: ReviewFlag[];
}
