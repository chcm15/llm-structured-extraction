import type { EventRecord } from "../src/event.js";
import type { ExtractionContext, Extractor } from "../src/extractor.js";
import type { NormalizeOptions } from "../src/normalize.js";
import type { Extraction } from "../src/schema.js";

export const OPTIONS: NormalizeOptions = { referenceDate: "2027-03-03", timezoneOffset: "-03:00" };

export function extraction(overrides: Partial<Extraction> = {}): Extraction {
  return {
    isEvent: true,
    title: "Roda de samba",
    dateText: "12/03",
    date: "2027-03-12",
    time: "20:30",
    venue: "Quintal Cultural",
    address: "Rua das Acácias, 120",
    price: { kind: "paid", cents: 1500 },
    category: "musica",
    contact: null,
    uncertainFields: [],
    ...overrides,
  };
}

export function eventRecord(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    id: "x1",
    sources: ["x1"],
    title: "Cinema na Laje",
    date: "2027-03-05",
    time: "19:30",
    startsAt: "2027-03-05T19:30:00-03:00",
    venue: "Laje do Galpão Ipê",
    address: null,
    price: { kind: "free" },
    category: "cinema",
    contact: null,
    review: [],
    ...overrides,
  };
}

/** Extractor that replays scripted answers and records the repair calls. */
export class ScriptedExtractor implements Extractor {
  readonly name = "scripted";
  readonly repairCalls: string[][] = [];
  constructor(
    private readonly first: unknown,
    private readonly second: unknown = first,
  ) {}
  async extract(_text: string, _context: ExtractionContext): Promise<unknown> {
    return this.first;
  }
  async repair(
    _text: string,
    _context: ExtractionContext,
    _previous: unknown,
    issues: string[],
  ): Promise<unknown> {
    this.repairCalls.push(issues);
    return this.second;
  }
}
