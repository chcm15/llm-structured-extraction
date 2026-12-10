// Deterministic helpers for Brazilian Portuguese text: dates, times, prices, contacts.
// Used by the fake extractor and by normalization (to cross-check the model).

import type { Price } from "./schema.js";

/** Lowercase, no accents, single spaces. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const MONTHS: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

// Sunday = 0, as in Date#getUTCDay. Short forms that are also common words ("ter", "sex") are left out.
const WEEKDAYS: Array<[RegExp, number]> = [
  [/\b(domingo|dom)\b/, 0],
  [/\b(segunda|seg)\b/, 1],
  [/\bterca\b/, 2],
  [/\b(quarta|qua)\b/, 3],
  [/\b(quinta|qui)\b/, 4],
  [/\bsexta\b/, 5],
  [/\b(sabado|sab)\b/, 6],
];

export interface DateParse {
  /** AAAA-MM-DD. Not validated against the calendar: 30/02 gives 2027-02-30. */
  date: string;
  /** The literal fragment that produced the date. */
  text: string;
  /** True when the expression has more than one reasonable reading. */
  ambiguous: boolean;
  /** True when the text writes the year explicitly. */
  hasYear: boolean;
}

const pad = (n: number): string => String(n).padStart(2, "0");

export function toIso(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** Without an explicit year, an announcement points forward: a past day/month means next year. */
function inferYear(month: number, day: number, reference: string): number {
  const refYear = Number(reference.slice(0, 4));
  return toIso(refYear, month, day) < reference ? refYear + 1 : refYear;
}

/**
 * Finds the first date expression in the text, resolved against the reference date.
 * Order: dd/mm(/aaaa), "dd de <mês>", "dia dd", then relative words (hoje, amanhã, weekday).
 */
export function parseDate(text: string, reference: string): DateParse | null {
  const t = fold(text);
  const refYear = Number(reference.slice(0, 4));
  const refMonth = Number(reference.slice(5, 7));
  const refDay = Number(reference.slice(8, 10));

  const numeric = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/.exec(t);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    if (month >= 1 && month <= 12) {
      const year = numeric[3] ? Number(numeric[3]) : inferYear(month, day, reference);
      return {
        date: toIso(year, month, day),
        text: numeric[0],
        ambiguous: false,
        hasYear: !!numeric[3],
      };
    }
  }

  const spelled =
    /\b(\d{1,2}) de (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?: de (\d{4}))?/.exec(
      t,
    );
  if (spelled) {
    const day = Number(spelled[1]);
    const month = MONTHS[spelled[2] ?? ""] ?? 0;
    const year = spelled[3] ? Number(spelled[3]) : inferYear(month, day, reference);
    return {
      date: toIso(year, month, day),
      text: spelled[0],
      ambiguous: false,
      hasYear: !!spelled[3],
    };
  }

  const dayOnly = /\bdia (\d{1,2})\b/.exec(t);
  if (dayOnly) {
    const day = Number(dayOnly[1]);
    let year = refYear;
    let month = refMonth;
    if (day < refDay) {
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
    return { date: toIso(year, month, day), text: dayOnly[0], ambiguous: false, hasYear: false };
  }

  if (/\bhoje\b/.test(t))
    return { date: reference, text: "hoje", ambiguous: false, hasYear: false };
  if (/\bamanha\b/.test(t)) {
    return { date: addDays(reference, 1), text: "amanhã", ambiguous: false, hasYear: false };
  }

  for (const [pattern, weekday] of WEEKDAYS) {
    const match = pattern.exec(t);
    if (!match) continue;
    const delta = (weekday - weekdayOf(reference) + 7) % 7;
    // "sábado que vem" / "próximo sábado" can mean this one or the one after: flag it.
    const around = t.slice(Math.max(0, match.index - 10), match.index + match[0].length + 8);
    const ambiguous = /proxim[oa]|que vem/.test(around);
    return { date: addDays(reference, delta), text: match[0], ambiguous, hasYear: false };
  }
  return null;
}

/** Weekday named near an explicit date, if any, to detect "sexta 13/03" when the 13th is a Saturday. */
export function mentionedWeekday(text: string): number | null {
  const t = fold(text);
  for (const [pattern, weekday] of WEEKDAYS) if (pattern.test(t)) return weekday;
  return null;
}

export interface TimeParse {
  time: string | null;
  ambiguous: boolean;
}

/** "19h", "19h30", "19:30", "8 da noite", "meio-dia". A bare "às 8" is ambiguous (8h or 20h). */
export function parseTime(text: string): TimeParse {
  const t = fold(text);
  if (/\bmeio-dia\b/.test(t)) return { time: "12:00", ambiguous: false };

  const period = /\b(\d{1,2})(?:h(\d{2})?)? da (manha|tarde|noite)\b/.exec(t);
  if (period) {
    let hour = Number(period[1]);
    if (period[3] !== "manha" && hour < 12) hour += 12;
    return { time: `${pad(hour)}:${period[2] ?? "00"}`, ambiguous: false };
  }

  const explicit = /\b(\d{1,2})(?:h(\d{2})?\b|:(\d{2})\b)/.exec(t);
  if (explicit) {
    const hour = Number(explicit[1]);
    const minute = explicit[2] ?? explicit[3] ?? "00";
    if (hour <= 23) return { time: `${pad(hour)}:${minute}`, ambiguous: false };
  }

  const bare = /\bas (\d{1,2})(?: horas)?\b/.exec(t);
  if (bare) {
    const hour = Number(bare[1]);
    if (hour >= 13 && hour <= 23) return { time: `${pad(hour)}:00`, ambiguous: false };
    return { time: null, ambiguous: true };
  }
  return { time: null, ambiguous: false };
}

export interface PriceParse {
  price: Price | null;
  /** Reais as written, before conversion to cents. */
  reais: number | null;
  ambiguous: boolean;
}

const FREE = /\b(gratis|gratuit[oa]|entrada franca|de graca|sem custo|nao precisa pagar)\b/;
const MONEY = /(?:r\$\s?(\d+)(?:,(\d{2}))?|\b(\d+)(?:,(\d{2}))? ?(?:reais|conto)\b)/g;

/**
 * Entry price. Values after "a partir de" describe things sold at the event, not the ticket.
 * Two different prices (e.g. presale and door) keep the first and flag the field.
 */
export function parsePrice(text: string): PriceParse {
  const t = fold(text);
  if (FREE.test(t)) return { price: { kind: "free" }, reais: null, ambiguous: false };

  const values: number[] = [];
  for (const m of t.matchAll(MONEY)) {
    const before = t.slice(Math.max(0, m.index - 12), m.index);
    if (/a partir de\s*$/.test(before)) continue;
    const whole = Number(m[1] ?? m[3]);
    const cents = Number(m[2] ?? m[4] ?? 0);
    values.push(whole + cents / 100);
  }
  const first = values[0];
  if (first === undefined) {
    const vague = /contribuicao|chapeu|colabor/.test(t);
    return { price: null, reais: null, ambiguous: vague };
  }
  return {
    price: { kind: "paid", cents: Math.round(first * 100) },
    reais: first,
    ambiguous: new Set(values).size > 1,
  };
}

/** First e-mail, else first phone, formatted as (DD) NNNNN-NNNN. */
export function parseContact(text: string): string | null {
  const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(text);
  if (email) return email[0].toLowerCase();
  const phone = /\(?\b\d{2}\)?\s?9?\d{4}-?\d{4}\b/.exec(text);
  return phone ? formatPhone(phone[0]) : null;
}

export function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11)
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10)
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return raw.trim();
}

/** Canonical contact: e-mail in lowercase, phone with mask, anything else trimmed. */
export function normalizeContact(raw: string): string {
  const value = raw.trim();
  if (value.includes("@") && /\.\w+$/.test(value)) return value.toLowerCase();
  const digits = value.replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11 ? formatPhone(value) : value;
}

const STOPWORDS = new Set(
  "a o as os de da do das dos e em na no nas nos com para p pelo pela um uma".split(" "),
);

/** Content words used to compare titles. */
export function contentTokens(text: string): Set<string> {
  return new Set(
    fold(text)
      .replace(/[^\p{L}\p{N} ]/gu, " ")
      .split(" ")
      .filter((w) => w.length > 0 && !STOPWORDS.has(w)),
  );
}

/** |A ∩ B| / min(|A|, |B|): 1 when one title is contained in the other. */
export function overlapCoefficient(a: string, b: string): number {
  const ta = contentTokens(a);
  const tb = contentTokens(b);
  const smaller = Math.min(ta.size, tb.size);
  if (smaller === 0) return 0;
  let common = 0;
  for (const w of ta) if (tb.has(w)) common++;
  return common / smaller;
}

/** Sørensen-Dice on character bigrams of the folded text. */
export function diceSimilarity(a: string, b: string): number {
  const bigrams = (s: string): string[] => {
    const clean = fold(s).replace(/[^\p{L}\p{N}]/gu, "");
    const out: string[] = [];
    for (let i = 0; i < clean.length - 1; i++) out.push(clean.slice(i, i + 2));
    return out;
  };
  const x = bigrams(a);
  const y = bigrams(b);
  if (x.length === 0 && y.length === 0) return 1;
  if (x.length === 0 || y.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const g of x) counts.set(g, (counts.get(g) ?? 0) + 1);
  let common = 0;
  for (const g of y) {
    const n = counts.get(g) ?? 0;
    if (n > 0) {
      common++;
      counts.set(g, n - 1);
    }
  }
  return (2 * common) / (x.length + y.length);
}
