import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Evaluation } from "./evaluate.js";
import type { EventRecord, ReviewReason } from "./event.js";
import type { PipelineResult } from "./pipeline.js";
import type { Price } from "./schema.js";

const FIELD_LABEL: Record<string, string> = {
  title: "título",
  date: "data",
  time: "hora",
  venue: "local",
  address: "endereço",
  price: "preço",
  category: "categoria",
  contact: "contato",
};

const REASON_LABEL: Record<ReviewReason, string> = {
  model_uncertain: "ambíguo no texto",
  missing: "ausente",
  incomplete_address: "endereço incompleto",
  invalid_after_repair: "inválido após o reparo",
  date_mismatch: "data corrigida pela referência",
  past_date: "data anterior à referência",
  source_conflict: "fontes divergem",
};

const pct = (x: number): string => `${(x * 100).toFixed(1).replace(".", ",")}%`;
const ratio = (a: number, b: number): string => (b === 0 ? "n/a" : `${a} de ${b} (${pct(a / b)})`);

export function formatPrice(price: Price | null): string {
  if (price === null) return "?";
  if (price.kind === "free") return "grátis";
  return `R$ ${(price.cents / 100).toFixed(2).replace(".", ",")}`;
}

export function renderReport(
  result: PipelineResult,
  ev: Evaluation,
  meta: { extractor: string; referenceDate: string },
): string {
  const lines: string[] = [];
  lines.push("# Relatório de extração", "");
  lines.push(
    `Extrator: \`${meta.extractor}\`. Data de referência: ${meta.referenceDate}. Dados sintéticos.`,
    "",
  );
  lines.push("## Resumo", "");
  lines.push("| Métrica | Valor |", "|---|---|");
  lines.push(`| Textos | ${ev.texts} |`);
  lines.push(`| Válidos na primeira resposta | ${ratio(ev.firstPassValid, ev.texts)} |`);
  lines.push(`| Precisaram de reparo (taxa de reparo) | ${ratio(ev.repairAttempts, ev.texts)} |`);
  lines.push(`| Reparo resolveu | ${ratio(ev.repairSucceeded, ev.repairAttempts)} |`);
  lines.push(`| Salvos com campo anulado após reparo | ${ev.partial} |`);
  lines.push(`| Rejeitados | ${ev.rejected} |`);
  lines.push(
    `| Textos sem evento descartados | ${ratio(ev.notEventsDiscarded, ev.notEventsExpected)} |`,
  );
  lines.push(`| Eventos encontrados | ${ratio(ev.foundEvents, ev.expectedEvents)} |`);
  lines.push(`| Eventos sobrando (duplicata não removida ou falso) | ${ev.extraEvents} |`);
  lines.push(
    `| Duplicatas removidas | ${ev.duplicatesRemoved} de ${ev.duplicatesExpected} esperadas |`,
  );
  lines.push(`| Fusões indevidas (pares) | ${ev.wrongMerges} |`);
  lines.push(`| Acerto geral por campo | ${pct(ev.overallAccuracy)} |`);
  lines.push(`| Campos inventados (gabarito vazio, saída preenchida) | ${ev.inventedFields} |`);
  lines.push(
    `| Campos do gabarito marcados para revisão e sinalizados | ${ratio(ev.reviewHit, ev.reviewExpected)} |`,
  );
  lines.push(
    `| Campos sinalizados que o gabarito também marca | ${ratio(ev.reviewFlaggedExpected, ev.reviewFlagged)} |`,
  );
  lines.push("");

  lines.push("## Acerto por campo", "", "| Campo | Acerto |", "|---|---|");
  for (const [field, acc] of Object.entries(ev.fieldAccuracy))
    lines.push(`| ${FIELD_LABEL[field]} | ${pct(acc)} |`);
  lines.push("");

  lines.push("## Erros de campo", "");
  if (ev.fieldErrors.length === 0) lines.push("Nenhum.");
  else {
    lines.push("| Fonte | Campo | Esperado | Obtido |", "|---|---|---|---|");
    for (const e of ev.fieldErrors) {
      lines.push(
        `| ${e.source} | ${FIELD_LABEL[e.field]} | ${cell(e.expected)} | ${cell(e.actual)} |`,
      );
    }
  }
  lines.push("");

  lines.push("## Reparos", "");
  const repaired = result.runs.filter((r) => r.firstIssues.length > 0);
  if (repaired.length === 0) lines.push("Nenhum.");
  for (const run of repaired) {
    lines.push(`- **${run.id}** (${run.status}): ${run.firstIssues.join("; ")}`);
    if (run.repairIssues.length > 0)
      lines.push(`  - ainda inválido após o reparo: ${run.repairIssues.join("; ")}`);
  }
  lines.push("");

  lines.push("## Eventos", "");
  lines.push(
    "| Fontes | Título | Início | Local | Preço | Categoria | Revisão |",
    "|---|---|---|---|---|---|---|",
  );
  for (const e of result.events) lines.push(eventRow(e));
  lines.push("");
  return lines.join("\n");
}

function eventRow(e: EventRecord): string {
  const start = e.startsAt ?? [e.date ?? "?", e.time ?? "?"].join(" ");
  const review = e.review
    .map((f) => `${FIELD_LABEL[f.field]}: ${REASON_LABEL[f.reason]}`)
    .join("; ");
  return `| ${e.sources.join(", ")} | ${e.title} | ${start} | ${e.venue ?? e.address ?? "?"} | ${formatPrice(e.price)} | ${e.category} | ${review || "-"} |`;
}

function cell(value: unknown): string {
  if (value === null) return "vazio";
  if (typeof value === "object") return formatPrice(value as Price);
  return String(value).replace(/\|/g, "/");
}

export async function writeOutputs(
  dir: string,
  result: PipelineResult,
  ev: Evaluation,
  meta: { extractor: string; referenceDate: string },
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "report.md"), renderReport(result, ev, meta), "utf8");
  await writeFile(join(dir, "events.json"), `${JSON.stringify(result.events, null, 2)}\n`, "utf8");
  await writeFile(join(dir, "runs.json"), `${JSON.stringify(result.runs, null, 2)}\n`, "utf8");
  await writeFile(join(dir, "metrics.json"), `${JSON.stringify(ev, null, 2)}\n`, "utf8");
}
