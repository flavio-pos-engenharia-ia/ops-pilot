import { z } from "zod";

const usageMetadataSchema = z.object({
  usage_metadata: z.object({
    input_tokens: z.number().int().nonnegative(),
  }),
});
const inputTokensSchema = z.number().int().nonnegative();

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function inputTokensFromMessage(message: unknown): number | null {
  const parsed = usageMetadataSchema.safeParse(message);
  return parsed.success ? parsed.data.usage_metadata.input_tokens : null;
}

export function sumReportedInputTokens(
  inputTokens: readonly (number | null)[],
): number | null {
  if (inputTokens.length === 0) {
    return null;
  }

  let total = 0;
  for (const value of inputTokens) {
    const parsed = value === null ? null : inputTokensSchema.safeParse(value);
    if (!parsed || !parsed.success) {
      return null;
    }
    total += parsed.data;
  }

  return total;
}
