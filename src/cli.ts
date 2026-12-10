import { parseArgs } from "node:util";
import { ExpectedFileSchema, loadJson, PostsFileSchema } from "./data.js";
import { evaluate } from "./evaluate.js";
import type { Extractor } from "./extractor.js";
import { FakeExtractor } from "./fake-extractor.js";
import { OpenAiExtractor } from "./openai-extractor.js";
import { runPipeline } from "./pipeline.js";
import { writeOutputs } from "./report.js";

const { values } = parseArgs({
  options: {
    provider: { type: "string", default: "fake" },
    input: { type: "string", default: "data/posts.json" },
    expected: { type: "string", default: "data/expected.json" },
    out: { type: "string", default: "out" },
    reference: { type: "string" },
  },
});

/** The environment is read only here, and only when the real provider is asked for. */
function buildExtractor(provider: string): Extractor {
  if (provider === "fake") return new FakeExtractor();
  if (provider === "openai") {
    const baseUrl = process.env.LLM_BASE_URL?.trim() ?? "";
    const apiKey = process.env.LLM_API_KEY?.trim() ?? "";
    const model = process.env.LLM_MODEL?.trim() ?? "";
    if (!baseUrl || !apiKey || !model) {
      throw new Error("--provider openai needs LLM_BASE_URL, LLM_API_KEY and LLM_MODEL");
    }
    return new OpenAiExtractor({ baseUrl, apiKey, model });
  }
  throw new Error(`unknown provider: ${provider} (use fake or openai)`);
}

async function main(): Promise<void> {
  const data = await loadJson(values.input, PostsFileSchema);
  const expected = await loadJson(values.expected, ExpectedFileSchema);
  const referenceDate = values.reference ?? data.referenceDate;
  const extractor = buildExtractor(values.provider);
  const options = { referenceDate, timezoneOffset: data.timezoneOffset };

  const result = await runPipeline(data.posts, extractor, options);
  const ev = evaluate(result, expected, data.posts.length);
  await writeOutputs(values.out, result, ev, { extractor: extractor.name, referenceDate });

  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  console.log(
    `textos: ${ev.texts} | eventos: ${result.events.length} (esperados ${ev.expectedEvents})`,
  );
  console.log(
    `reparo: ${ev.repairAttempts} tentativas, ${ev.repairSucceeded} resolvidas, ${ev.partial} parciais`,
  );
  console.log(`duplicatas removidas: ${ev.duplicatesRemoved} de ${ev.duplicatesExpected}`);
  console.log(`acerto por campo: ${pct(ev.overallAccuracy)} | inventados: ${ev.inventedFields}`);
  console.log(`relatório em ${values.out}/report.md`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
