import { describe, expect, it } from "vitest";
import { FakeExtractor } from "../src/fake-extractor.js";
import { nullInvalidFields, processPost } from "../src/pipeline.js";
import { extraction, OPTIONS, ScriptedExtractor } from "./helpers.js";

const post = { id: "t1", text: "qualquer texto" };

describe("validate and repair", () => {
  it("does not call repair when the first answer is valid", async () => {
    const extractor = new ScriptedExtractor(extraction());
    const { run, event } = await processPost(post, extractor, OPTIONS);
    expect(run.status).toBe("valid");
    expect(extractor.repairCalls).toHaveLength(0);
    expect(event?.startsAt).toBe("2027-03-12T20:30:00-03:00");
  });

  it("sends the validation errors to the model once and accepts the fix", async () => {
    const extractor = new ScriptedExtractor(
      extraction({ price: { kind: "paid", cents: 15 } }),
      extraction(),
    );
    const { run, event } = await processPost(post, extractor, OPTIONS);
    expect(run.status).toBe("repaired");
    expect(extractor.repairCalls).toEqual([["price.cents: valor em centavos: R$ 1,00 = 100"]]);
    expect(event?.price).toEqual({ kind: "paid", cents: 1500 });
  });

  it("repairs at most once, then nulls the invalid field and flags it", async () => {
    const bad = extraction({ date: "2027-02-30", dateText: "30/02" });
    const extractor = new ScriptedExtractor(bad, bad);
    const { run, event } = await processPost(post, extractor, OPTIONS);
    expect(extractor.repairCalls).toHaveLength(1);
    expect(run.status).toBe("partial");
    expect(event?.date).toBeNull();
    expect(event?.review).toContainEqual({ field: "date", reason: "invalid_after_repair" });
  });

  it("rejects when a required field is still invalid", async () => {
    const bad = { ...extraction(), title: "" };
    const { run, event } = await processPost(post, new ScriptedExtractor(bad, bad), OPTIONS);
    expect(run.status).toBe("rejected");
    expect(event).toBeNull();
  });

  it("treats non-JSON text as a validation error", async () => {
    const extractor = new ScriptedExtractor("desculpe, não consegui", extraction());
    const { run } = await processPost(post, extractor, OPTIONS);
    expect(run.firstIssues).toEqual(["(raiz): a resposta não é um JSON válido"]);
    expect(run.status).toBe("repaired");
  });

  it("drops texts that are not events", async () => {
    const { run, event } = await processPost(
      post,
      new ScriptedExtractor(extraction({ isEvent: false })),
      OPTIONS,
    );
    expect(run.status).toBe("not_event");
    expect(event).toBeNull();
  });

  it("only nulls nullable fields", () => {
    const { candidate, nulled } = nullInvalidFields(extraction(), ["date: x", "title: y"]);
    expect(nulled).toEqual(["date"]);
    expect((candidate as { title: string }).title).toBe("Roda de samba");
  });
});

describe("FakeExtractor repair", () => {
  it("fixes reais sent as cents and dd/mm/aaaa dates", async () => {
    const fake = new FakeExtractor();
    const context = { referenceDate: "2027-03-03" };
    const text = "Show no Galpão Ipê, dia 20/03/2027, 21h. R$ 20.";
    const first = (await fake.extract(text, context)) as Record<string, unknown>;
    expect(first.date).toBe("20/03/2027");
    expect(first.price).toEqual({ kind: "paid", cents: 20 });
    const fixed = (await fake.repair(text, context, first, [
      "price.cents: x",
      "date: y",
    ])) as Record<string, unknown>;
    expect(fixed.date).toBe("2027-03-20");
    expect(fixed.price).toEqual({ kind: "paid", cents: 2000 });
  });
});
