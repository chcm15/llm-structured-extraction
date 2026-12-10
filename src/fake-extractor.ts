import type { ExtractionContext, Extractor } from "./extractor.js";
import { fold, parseContact, parseDate, parsePrice, parseTime, toIso } from "./ptbr.js";
import type { Category, Field } from "./schema.js";

// Places start with one of these nouns, written with a capital letter, followed by
// capitalized words or connectors: "Biblioteca Comunitária da Vila Aurora".
const VENUE =
  /(?:Centro Cultural|Coreto|Praça|Biblioteca|Galpão|Galeria|Quintal|Teatro|Quadra|Salão|Laje|Escola)(?:\s+(?:d[aeo]s?\s+)?\p{Lu}[\p{L}-]*)*/gu;
const ADDRESS =
  /(?:Rua|Avenida|Av\.|Travessa|Alameda)\s+(?:d[aeo]s?\s+)?\p{Lu}[\p{L}-]*(?:\s+\p{Lu}[\p{L}-]*)*(?:,\s?(?:\d+|s\/n))?/u;
const EMOJI = /\p{Extended_Pictographic}/gu;

const CATEGORY_RULES: Array<[Category, RegExp]> = [
  ["teatro", /\b(teatro|peca|dramatizada|ensaio aberto)\b/],
  ["cinema", /\b(cinema|filme|curtas)\b/],
  ["danca", /\b(danca|forro|baile)\b/],
  ["oficina", /\b(oficina|curso)\b/],
  ["feira", /\b(feira|bazar|trocas)\b/],
  ["exposicao", /\b(exposicao|mostra)\b/],
  ["festa", /\b(festa|arraia)\b/],
  ["musica", /\b(samba|show|rock|coral|banda|musica)\b/],
  ["literatura", /\b(sarau|leitura|poesia)\b/],
];

/**
 * Offline stand-in for the model: rules and regex behind the same interface.
 * It reproduces two mistakes real models make, so the repair step has work to do:
 * prices sent in reais instead of cents, and dates copied in the dd/mm/aaaa format.
 * It does not catch impossible dates, so those go through repair and still fail.
 */
export class FakeExtractor implements Extractor {
  readonly name = "fake";

  async extract(text: string, context: ExtractionContext): Promise<unknown> {
    const uncertain = new Set<Field>();
    const venue = findVenue(text);
    const addressMatch = ADDRESS.exec(text);
    const address = addressMatch ? addressMatch[0].trim() : null;

    const dateParse = parseDate(text, context.referenceDate);
    let date: string | null = dateParse?.date ?? null;
    if (dateParse?.ambiguous) uncertain.add("date");
    if (dateParse?.hasYear) {
      // Mistake on purpose: the year was written, so the date is copied as written.
      const [y, m, d] = dateParse.date.split("-");
      date = `${d}/${m}/${y}`;
    }

    const timeParse = parseTime(text);
    if (timeParse.ambiguous) uncertain.add("time");

    const priceParse = parsePrice(text);
    if (priceParse.ambiguous) uncertain.add("price");
    // Mistake on purpose: reais in the cents field.
    const price =
      priceParse.price?.kind === "paid"
        ? { kind: "paid", cents: priceParse.reais }
        : priceParse.price;

    const category = detectCategory(text);
    return {
      isEvent: category !== null || timeParse.time !== null,
      title: extractTitle(text, venue, address),
      dateText: dateParse?.text ?? null,
      date,
      time: timeParse.time,
      venue,
      address,
      price,
      category: category ?? "outro",
      contact: parseContact(text),
      uncertainFields: [...uncertain],
    };
  }

  async repair(
    _text: string,
    _context: ExtractionContext,
    previous: unknown,
    issues: string[],
  ): Promise<unknown> {
    if (previous === null || typeof previous !== "object") return previous;
    const fixed = structuredClone(previous) as Record<string, unknown>;
    for (const issue of issues) {
      if (issue.startsWith("price.cents")) {
        const price = fixed.price as { kind: string; cents: number };
        if (price.cents < 100) price.cents = Math.round(price.cents * 100);
      }
      if (issue.startsWith("date") && typeof fixed.date === "string") {
        const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(fixed.date);
        if (br) fixed.date = toIso(Number(br[3]), Number(br[2]), Number(br[1]));
      }
    }
    return fixed;
  }
}

function findVenue(text: string): string | null {
  let best: string | null = null;
  for (const m of text.matchAll(VENUE)) {
    const candidate = m[0].replace(/\s+d[aeo]s?$/, "").trim();
    if (!best || candidate.length > best.length) best = candidate;
  }
  return best;
}

function detectCategory(text: string): Category | null {
  const t = fold(text);
  for (const [category, pattern] of CATEGORY_RULES) if (pattern.test(t)) return category;
  return null;
}

/** First meaningful segment of the first line, without greetings, emojis or the place. */
export function extractTitle(text: string, venue: string | null, address: string | null): string {
  const firstLine = text.split("\n").find((l) => l.trim().length > 0) ?? text;
  const segments = firstLine
    .replace(/^\s*(lembrete|aten[cç][aã]o|galera|pessoal|gente)\s*[:,]\s*/i, "")
    .split(/[.!?]|\s-\s|,\s|\p{Extended_Pictographic}/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  let title = segments[0] ?? firstLine.replace(EMOJI, "").trim();
  title = title.split(/\sé\s/)[0] ?? title;
  title = title.split(/:\s+(?=\p{Ll})/u)[0] ?? title;
  for (const place of [venue, address]) {
    if (!place) continue;
    const head = place.split(",")[0] ?? place;
    const cut = title.search(new RegExp(`\\s(?:no|na|em) ${escapeRegExp(head)}`));
    if (cut > 0) title = title.slice(0, cut);
  }
  title = title.replace(/^[oa]\s+(?=\p{Lu})/u, "").trim();
  if (title === title.toUpperCase()) {
    title = title.charAt(0) + title.slice(1).toLowerCase();
  }
  return title;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
