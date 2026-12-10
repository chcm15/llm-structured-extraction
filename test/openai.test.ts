import { describe, expect, it } from "vitest";
import { OpenAiExtractor } from "../src/openai-extractor.js";
import { extraction } from "./helpers.js";

function fakeFetch(content: string, seen: Array<{ url: string; body: Record<string, unknown> }>) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  }) as typeof fetch;
}

const context = { referenceDate: "2027-03-03" };

describe("OpenAiExtractor (no network, injected fetch)", () => {
  it("asks for strict structured output and parses the JSON answer", async () => {
    const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
    const extractor = new OpenAiExtractor({
      baseUrl: "https://llm.example.com/v1/",
      apiKey: "test",
      model: "modelo-a",
      fetchFn: fakeFetch(JSON.stringify(extraction()), seen),
    });
    const result = await extractor.extract("texto", context);
    expect(result).toEqual(extraction());
    expect(seen[0]?.url).toBe("https://llm.example.com/v1/chat/completions");
    const format = seen[0]?.body.response_format as {
      type: string;
      json_schema: { strict: boolean };
    };
    expect(format.type).toBe("json_schema");
    expect(format.json_schema.strict).toBe(true);
    expect(JSON.stringify(seen[0]?.body.messages)).toContain("2027-03-03");
  });

  it("sends the previous answer and the errors in the repair turn", async () => {
    const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
    const extractor = new OpenAiExtractor({
      baseUrl: "https://llm.example.com/v1",
      apiKey: "test",
      model: "modelo-a",
      fetchFn: fakeFetch("não é json", seen),
    });
    const result = await extractor.repair("texto", context, { date: "12/03/2027" }, [
      "date: use AAAA-MM-DD",
    ]);
    expect(result).toBe("não é json");
    const messages = seen[0]?.body.messages as Array<{ role: string; content: string }>;
    expect(messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(messages[3]?.content).toContain("date: use AAAA-MM-DD");
  });

  it("fails on HTTP errors", async () => {
    const extractor = new OpenAiExtractor({
      baseUrl: "https://llm.example.com/v1",
      apiKey: "test",
      model: "modelo-a",
      fetchFn: (async () => new Response("", { status: 500 })) as typeof fetch,
    });
    await expect(extractor.extract("texto", context)).rejects.toThrow("HTTP 500");
  });
});
