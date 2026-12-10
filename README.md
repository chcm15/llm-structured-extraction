# llm-structured-extraction

Extrai eventos estruturados de anúncios em texto livre com um LLM, valida, repara uma vez, normaliza, remove duplicatas e mede o resultado contra um gabarito.

Projeto de estudo pessoal, com dados sintéticos.

## Problema

Anúncios de bairro chegam bagunçados: "sábado que vem, portas 21h", "às 8", "couvert 15 reais", "Rua dos Ipês, s/n". Pedir JSON a um modelo não basta. Ele erra o formato, troca reais por centavos, inventa o que não está no texto, e o mesmo evento aparece em três mensagens diferentes. Aqui cada resposta passa por um esquema, tem uma chance de correção, e o que continua duvidoso vai para revisão humana em vez de virar um valor chutado.

Os dados são 25 anúncios sintéticos de eventos culturais da Vila Aurora, um bairro fictício (`data/posts.json`), e o gabarito com 19 eventos únicos e 1 texto que não é evento (`data/expected.json`).

## Arquitetura

```mermaid
flowchart LR
    T["data/posts.json"] --> X["Extrator (falso ou API compatível com OpenAI)"]
    S["Esquema zod"] -->|"JSON Schema"| X
    X --> V["Validação zod"]
    V -->|"erros"| R["Reparo (uma vez)"]
    R --> V
    V -->|"ainda inválido"| N0["Anula o campo e marca para revisão"]
    V --> N["Normalização (data de referência, preço, contato)"]
    N0 --> N
    N --> D["Deduplicação"]
    D --> A["Avaliação contra data/expected.json"]
    A --> O["out/report.md e JSONs"]
```

Código em `src/`: `schema.ts` (esquema zod e JSON Schema), `fake-extractor.ts` e `openai-extractor.ts` (mesma interface `Extractor`), `ptbr.ts` (datas, horas, preços e contatos em português), `pipeline.ts`, `normalize.ts`, `dedupe.ts`, `evaluate.ts`, `report.ts` e `cli.ts`.

## Como rodar

Node 22.12 ou mais novo. Sem chave e sem rede: o padrão é o extrator falso.

```bash
npm install
npm run extract
```

Saídas em `out/`: `report.md` (métricas, erros por campo, reparos e eventos), `events.json` (eventos finais com fontes e motivos de revisão), `runs.json` (cada texto, erros da primeira resposta e do reparo) e `metrics.json`.

Opções: `node dist/cli.js --input ARQ --expected ARQ --out PASTA --reference AAAA-MM-DD --provider fake|openai`.

### Resultado desta execução

Extrator falso, data de referência 2027-03-03:

| Métrica | Valor |
|---|---|
| Textos que precisaram de reparo | 10 de 25 (40%) |
| Reparo resolveu | 9 de 10 |
| Salvo com campo anulado após o reparo | 1 (data 30/02) |
| Eventos encontrados | 19 de 19 |
| Duplicatas removidas | 5 de 5, nenhuma fusão indevida |
| Acerto por campo | 98,0% (título 89,5%, categoria 94,7%, demais 100%) |
| Campos inventados | 0 |
| Campos do gabarito marcados para revisão e sinalizados | 12 de 12 |

O extrator falso foi escrito junto com os dados. Esses números mostram que o pipeline funciona, não medem nenhum modelo. Os erros que sobraram são de verdade: dois títulos longos demais e "quarta-feira" lido como feira.

## Configuração

A data de referência e o fuso ficam em `data/posts.json` (`referenceDate`, `timezoneOffset`).

Modelo real, opcional: copie `.env.example` para `.env`, preencha `LLM_BASE_URL`, `LLM_API_KEY` e `LLM_MODEL` e rode:

```bash
npm run build
node --env-file=.env dist/cli.js --provider openai
```

As variáveis só são lidas com `--provider openai`. A API precisa aceitar `response_format` do tipo `json_schema` com `strict: true`.

## Decisões

- **Todo campo obrigatório e anulável.** É o que o modo estrito de saída estruturada exige, e deixa explícito que "não sei" é `null`, não um valor plausível.
- **Validação além do JSON Schema.** O esquema enviado ao modelo garante a forma. Regras como data que existe no calendário e preço mínimo de R$ 1,00 (abaixo disso quase sempre é real enviado como centavo) ficam só no zod, e é por isso que o reparo existe.
- **Um reparo só.** O modelo recebe a própria resposta e a lista de erros do zod. Se ainda falhar, os campos inválidos viram `null` com o motivo "inválido após o reparo". Mais tentativas custam chamadas e raramente mudam o resultado.
- **Revisão em vez de chute.** "Às 8", "sábado que vem", dois preços e endereço sem número vão para a lista de revisão do evento, com o campo e o motivo.
- **Data conferida por código.** O modelo devolve também o trecho literal da data (`dateText`). A normalização relê esse trecho com a data de referência; se discordar do modelo, vale a leitura determinística e o campo é marcado.
- **Deduplicação conservadora.** Junta só eventos na mesma data, com títulos que compartilham ao menos metade das palavras de conteúdo e com o mesmo local (similaridade de bigramas) ou a mesma hora. Uma fusão errada some com um evento; uma duplicata sobrando só incomoda.
- **Na fusão, a primeira fonte vence.** Campos vazios são preenchidos pelas outras fontes. Valores diferentes ficam marcados como "fontes divergem".
- **Extrator falso com erros de propósito.** Ele manda reais no campo de centavos e copia datas como dd/mm/aaaa, dois erros comuns de modelos, para que o reparo seja exercitado offline e na CI.
- **Sem SDK de provedor.** Um `fetch` para `/chat/completions` cobre qualquer API compatível e é fácil de simular nos testes.

## Testes

`npm test` roda 72 testes com vitest: esquema e JSON Schema estrito, reparo (uma tentativa, campo anulado, rejeição, resposta que não é JSON), normalização (datas relativas, horas ambíguas, preços, contatos), deduplicação e fusão, cliente da API com `fetch` injetado e o fluxo ponta a ponta com o gabarito, incluindo saída idêntica entre execuções. O `test/setup.ts` bloqueia o `fetch` global.

`npm run lint` (Biome) e `npm run typecheck` (TypeScript estrito) completam a checagem. A CI roda tudo isso, executa a extração offline, publica `out/` como artefato e faz varredura de segredos com gitleaks.

## Limitações e próximos passos

- O título é comparado por similaridade de bigramas (mínimo 0,85). Um título correto, mas reescrito, pode contar como erro.
- Eventos de vários dias guardam só o primeiro dia. Eventos recorrentes ("toda terça") viram uma ocorrência.
- O fuso é fixo por arquivo. Horário de verão e eventos em outra cidade não são tratados.
- A deduplicação compara cada evento com todos os grupos: serve para centenas de textos, não para milhões.
- Próximos passos: medir um modelo real com o mesmo gabarito, guardar as respostas em cache para refazer a avaliação sem custo e calibrar os limiares de deduplicação com mais pares.

## Licença

MIT. Veja [LICENSE](LICENSE).
