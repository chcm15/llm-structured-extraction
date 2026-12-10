import type { ExtractionContext } from "./extractor.js";

export function systemPrompt(context: ExtractionContext): string {
  return [
    "Você extrai dados de anúncios de eventos culturais de um bairro.",
    `Data de referência (hoje): ${context.referenceDate}. Resolva datas relativas a partir dela.`,
    "Regras:",
    "- Responda só com o JSON pedido pelo esquema.",
    "- Datas em AAAA-MM-DD, horas em HH:MM (24 horas).",
    "- Preço em centavos (R$ 15,00 = 1500). Entrada gratuita: kind = free.",
    "- Valores de coisas vendidas no evento não são preço de entrada.",
    "- Não invente. Se um campo não está no texto, use null.",
    '- Se o texto permite mais de uma leitura ("às 8", "sábado que vem", dois preços),',
    "  escolha a mais provável ou null e liste o campo em uncertainFields.",
    "- dateText é o trecho literal do texto de onde saiu a data.",
  ].join("\n");
}

export function repairPrompt(issues: string[]): string {
  return [
    "Sua resposta não passou na validação:",
    ...issues.map((i) => `- ${i}`),
    "Corrija só esses pontos e devolva o JSON completo. Se não for possível, use null.",
  ].join("\n");
}
