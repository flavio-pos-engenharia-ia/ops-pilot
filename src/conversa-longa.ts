import { pathToFileURL } from "node:url";
import { z } from "zod";

const positiveTurnCountSchema = z
  .string()
  .regex(/^[1-9]\d*$/, "Informe um número inteiro positivo de turnos.")
  .transform(Number)
  .pipe(z.number().int().positive());

const baseUrlSchema = z
  .string()
  .url()
  .refine((value) => ["http:", "https:"].includes(new URL(value).protocol), {
    message: "OPSPILOT_BASE_URL deve usar http ou https.",
  });

const chatResponseSchema = z.object({
  conversationId: z.string().trim().min(1),
  answer: z.string(),
  metrics: z.object({
    llmCalls: z.number().int().nonnegative(),
    latencySeconds: z.number().nonnegative(),
    historyMessages: z.number().int().nonnegative(),
    promptTokens: z.number().int().nonnegative().nullable(),
    contextBreakdown: z.object({
      instructions: z.number().int().nonnegative(),
      memories: z.number().int().nonnegative(),
      history: z.number().int().nonnegative(),
      userMessage: z.number().int().nonnegative(),
    }),
  }),
});

export interface LongConversationOptions {
  turns: number;
  baseUrl: string;
}

export interface LongConversationDependencies {
  fetcher?: typeof fetch;
  writeLine?: (line: string) => void;
}

export function parseLongConversationArgs(
  args: readonly string[],
  environment: Readonly<Record<string, string | undefined>> = process.env,
): LongConversationOptions {
  if (args.length > 1) {
    throw new Error("Usage: conversa-longa.sh [turns]");
  }

  const parsed = z
    .object({
      turns: positiveTurnCountSchema,
      baseUrl: baseUrlSchema,
    })
    .safeParse({
      turns: args[0] ?? "5",
      baseUrl: environment.OPSPILOT_BASE_URL ?? "http://localhost:3000",
    });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map(({ path, message }) => `${path.join(".") || "options"}: ${message}`)
      .join("; ");
    throw new Error(`Invalid long-conversation arguments: ${issues}`);
  }

  return parsed.data;
}

export async function runLongConversation(
  options: LongConversationOptions,
  dependencies: LongConversationDependencies = {},
): Promise<void> {
  const fetcher = dependencies.fetcher ?? fetch;
  const writeLine = dependencies.writeLine ?? console.log;
  let conversationId: string | undefined;

  for (let turn = 1; turn <= options.turns; turn += 1) {
    const response = await fetcher(new URL("/chat", options.baseUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: `Continue a conversa longa. Turno ${turn} de ${options.turns}.`,
        userId: "conversa-longa",
        ...(conversationId ? { conversationId } : {}),
      }),
    });

    if (!response.ok) {
      throw new Error(`/chat returned HTTP ${response.status}`);
    }

    const result = chatResponseSchema.parse(await response.json());
    conversationId = result.conversationId;
    writeLine(
      `Turno ${turn}: promptTokens=${result.metrics.promptTokens ?? "indisponível"}`,
    );
  }
}

async function main(): Promise<void> {
  try {
    await runLongConversation(parseLongConversationArgs(process.argv.slice(2)));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    console.error(`Long conversation failed: ${message}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  void main();
}
