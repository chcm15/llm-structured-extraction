import { readFile } from "node:fs/promises";
import { z } from "zod";
import { CATEGORIES, FIELDS, PriceSchema } from "./schema.js";

export const PostsFileSchema = z.object({
  referenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timezoneOffset: z.string().regex(/^[+-]\d{2}:\d{2}$/),
  posts: z.array(z.object({ id: z.string(), text: z.string().min(1) })).min(1),
});

export const ExpectedEventSchema = z.object({
  sources: z.array(z.string()).min(1),
  title: z.string(),
  date: z.string().nullable(),
  time: z.string().nullable(),
  venue: z.string().nullable(),
  address: z.string().nullable(),
  price: PriceSchema.nullable(),
  category: z.enum(CATEGORIES),
  contact: z.string().nullable(),
  /** Fields a careful reader would send to review (ambiguous or incomplete in the text). */
  review: z.array(z.enum(FIELDS)),
});

export const ExpectedFileSchema = z.object({
  events: z.array(ExpectedEventSchema),
  notEvents: z.array(z.string()),
});

export type PostsFile = z.infer<typeof PostsFileSchema>;
export type ExpectedEvent = z.infer<typeof ExpectedEventSchema>;
export type ExpectedFile = z.infer<typeof ExpectedFileSchema>;

export async function loadJson<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  return schema.parse(JSON.parse(await readFile(path, "utf8")));
}
