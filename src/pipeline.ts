import { type DedupeResult, dedupe } from "./dedupe.js";
import type { EventRecord, ReviewFlag } from "./event.js";
import type { Extractor } from "./extractor.js";
import { type NormalizeOptions, normalizeExtraction } from "./normalize.js";
import { type Extraction, ExtractionSchema, FIELDS, type Field, formatIssues } from "./schema.js";

export interface Post {
  id: string;
  text: string;
}

export type RunStatus =
  | "valid" // passed validation on the first answer
  | "repaired" // passed after the single repair turn
  | "partial" // still invalid after repair; invalid fields set to null and flagged
  | "rejected" // could not be saved even with null fields
  | "not_event"; // valid, but the text does not announce an event

export interface RunRecord {
  id: string;
  status: RunStatus;
  firstIssues: string[];
  repairIssues: string[];
  extraction: Extraction | null;
}

export interface PipelineResult {
  runs: RunRecord[];
  events: EventRecord[];
  merges: number;
}

type Validation = { ok: true; data: Extraction } | { ok: false; issues: string[] };

export function validate(candidate: unknown): Validation {
  if (typeof candidate === "string") {
    return { ok: false, issues: ["(raiz): a resposta não é um JSON válido"] };
  }
  const parsed = ExtractionSchema.safeParse(candidate);
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, issues: formatIssues(parsed.error) };
}

const NULLABLE = new Set<string>([
  "dateText",
  "date",
  "time",
  "venue",
  "address",
  "price",
  "contact",
]);

/** Last resort after a failed repair: null the invalid nullable fields instead of guessing. */
export function nullInvalidFields(
  candidate: unknown,
  issues: string[],
): { candidate: unknown; nulled: Field[] } {
  if (candidate === null || typeof candidate !== "object") return { candidate, nulled: [] };
  const copy = { ...(candidate as Record<string, unknown>) };
  const nulled: Field[] = [];
  for (const issue of issues) {
    const key = issue.split(/[.:]/)[0] ?? "";
    if (NULLABLE.has(key)) {
      copy[key] = null;
      if ((FIELDS as readonly string[]).includes(key)) nulled.push(key as Field);
    }
  }
  return { candidate: copy, nulled: [...new Set(nulled)] };
}

/** extract -> validate -> repair once -> null what is still invalid -> normalize. */
export async function processPost(
  post: Post,
  extractor: Extractor,
  options: NormalizeOptions,
): Promise<{ run: RunRecord; event: EventRecord | null }> {
  const context = { referenceDate: options.referenceDate };
  const first = await extractor.extract(post.text, context);
  let result = validate(first);
  const run: RunRecord = {
    id: post.id,
    status: "valid",
    firstIssues: [],
    repairIssues: [],
    extraction: null,
  };
  const flags: ReviewFlag[] = [];

  if (!result.ok) {
    run.firstIssues = result.issues;
    const second = await extractor.repair(post.text, context, first, result.issues);
    result = validate(second);
    run.status = "repaired";
    if (!result.ok) {
      run.repairIssues = result.issues;
      const fallback = nullInvalidFields(second, result.issues);
      result = validate(fallback.candidate);
      run.status = result.ok ? "partial" : "rejected";
      for (const field of fallback.nulled) flags.push({ field, reason: "invalid_after_repair" });
    }
  }
  if (!result.ok) return { run, event: null };

  run.extraction = result.data;
  if (!result.data.isEvent) return { run: { ...run, status: "not_event" }, event: null };
  return { run, event: normalizeExtraction(post.id, result.data, options, flags) };
}

/** Runs every post in order (deterministic output), then merges duplicates. */
export async function runPipeline(
  posts: Post[],
  extractor: Extractor,
  options: NormalizeOptions,
): Promise<PipelineResult> {
  const runs: RunRecord[] = [];
  const records: EventRecord[] = [];
  for (const post of posts) {
    const { run, event } = await processPost(post, extractor, options);
    runs.push(run);
    if (event) records.push(event);
  }
  const deduped: DedupeResult = dedupe(records, options);
  return { runs, events: deduped.events, merges: deduped.merges };
}
