/** Context the model needs to resolve relative expressions such as "sábado que vem". */
export interface ExtractionContext {
  referenceDate: string;
}

/**
 * Anything that turns a text into a candidate extraction. The output is `unknown` on purpose:
 * a model may return malformed JSON or a wrong shape, and only zod decides what is valid.
 */
export interface Extractor {
  readonly name: string;
  extract(text: string, context: ExtractionContext): Promise<unknown>;
  /** Second and last chance: the previous output plus the validation errors. */
  repair(
    text: string,
    context: ExtractionContext,
    previous: unknown,
    issues: string[],
  ): Promise<unknown>;
}
