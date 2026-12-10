import type { ExtractionContext, Extractor } from "./extractor.js";
import { repairPrompt, systemPrompt } from "./prompt.js";
import { extractionJsonSchema } from "./schema.js";

export interface OpenAiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Injected in tests; defaults to the global fetch. */
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Any chat completions API compatible with OpenAI, using strict structured output. */
export class OpenAiExtractor implements Extractor {
  readonly name: string;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: OpenAiConfig) {
    this.name = config.model;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async extract(text: string, context: ExtractionContext): Promise<unknown> {
    return this.call(this.baseMessages(text, context));
  }

  async repair(
    text: string,
    context: ExtractionContext,
    previous: unknown,
    issues: string[],
  ): Promise<unknown> {
    const previousText = typeof previous === "string" ? previous : JSON.stringify(previous);
    return this.call([
      ...this.baseMessages(text, context),
      { role: "assistant", content: previousText },
      { role: "user", content: repairPrompt(issues) },
    ]);
  }

  private baseMessages(text: string, context: ExtractionContext): ChatMessage[] {
    return [
      { role: "system", content: systemPrompt(context) },
      { role: "user", content: text },
    ];
  }

  /** Returns the parsed JSON, or the raw string when it is not JSON (validation reports it). */
  private async call(messages: ChatMessage[]): Promise<unknown> {
    const response = await this.fetchFn(
      `${this.config.baseUrl.replace(/\/$/, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({
          model: this.config.model,
          temperature: 0,
          messages,
          response_format: {
            type: "json_schema",
            json_schema: { name: "event_extraction", strict: true, schema: extractionJsonSchema() },
          },
        }),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 60_000),
      },
    );
    if (!response.ok) {
      throw new Error(`provider answered HTTP ${response.status}`);
    }
    const body = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = body.choices?.[0]?.message?.content ?? "";
    try {
      return JSON.parse(content);
    } catch {
      return content;
    }
  }
}
