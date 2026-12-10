import { z } from "zod";

export const CATEGORIES = [
  "musica",
  "teatro",
  "cinema",
  "danca",
  "literatura",
  "exposicao",
  "oficina",
  "feira",
  "festa",
  "outro",
] as const;

export const FIELDS = [
  "title",
  "date",
  "time",
  "venue",
  "address",
  "price",
  "category",
  "contact",
] as const;

export type Category = (typeof CATEGORIES)[number];
export type Field = (typeof FIELDS)[number];

/** True when an AAAA-MM-DD string is a real calendar date (rejects 2027-02-30). */
export function isRealDate(value: string): boolean {
  const [y, m, d] = value.split("-").map(Number);
  if (y === undefined || m === undefined || d === undefined) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use o formato AAAA-MM-DD")
  .refine(isRealDate, "data inexistente no calendário");

const isoTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use o formato HH:MM, 24 horas");

export const PriceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("free") }).strict(),
  z
    .object({
      kind: z.literal("paid"),
      // Business rule: below R$ 1,00 is almost always a unit mistake (reais sent as cents).
      cents: z
        .number()
        .int("centavos devem ser inteiros")
        .min(100, "valor em centavos: R$ 1,00 = 100")
        .max(100_000, "acima de R$ 1.000,00, confira a unidade"),
    })
    .strict(),
]);

export type Price = z.infer<typeof PriceSchema>;

/**
 * What the model must return for one text. Every key is required and nullable,
 * which is what strict structured output expects. Unknown values are null, never guessed.
 */
export const ExtractionSchema = z
  .object({
    isEvent: z.boolean().describe("o texto anuncia um evento?"),
    title: z.string().trim().min(3).max(120).describe("nome curto do evento"),
    dateText: z.string().nullable().describe("trecho literal do texto que indica a data"),
    date: isoDate.nullable().describe("data de início em AAAA-MM-DD, ou null"),
    time: isoTime.nullable().describe("hora de início HH:MM, ou null se ausente ou ambígua"),
    venue: z.string().min(2).nullable().describe("nome do local"),
    address: z.string().min(3).nullable().describe("endereço como escrito"),
    price: PriceSchema.nullable().describe("preço de entrada, ou null se não informado"),
    category: z.enum(CATEGORIES),
    contact: z.string().min(3).nullable().describe("e-mail ou telefone"),
    uncertainFields: z
      .array(z.enum(FIELDS))
      .describe("campos ambíguos no texto, que precisam de revisão humana"),
  })
  .strict();

export type Extraction = z.infer<typeof ExtractionSchema>;

/** JSON Schema sent to the model as structured output. */
export function extractionJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(ExtractionSchema, { target: "draft-7" }) as Record<string, unknown>;
  delete schema.$schema;
  return replaceOneOf(schema) as Record<string, unknown>;
}

// Strict structured output accepts anyOf but not oneOf. The union members are
// disjoint by "kind", so anyOf has the same meaning here.
function replaceOneOf(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(replaceOneOf);
  if (node === null || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    out[key === "oneOf" ? "anyOf" : key] = replaceOneOf(value);
  }
  return out;
}

/** Flattens zod issues into short lines the model can act on in the repair turn. */
export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(raiz)";
    return `${path}: ${issue.message}`;
  });
}
