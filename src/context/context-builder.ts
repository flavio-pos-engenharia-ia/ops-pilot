import { z } from "zod";
import type { MemoryMatch } from "../memory/memory-store.js";
import type { ConversationMessage } from "../store/conversation-store.js";
import { estimateTokens } from "./tokens.js";

const budgetValueSchema = z
  .string()
  .regex(/^\d+$/, "must be a non-negative integer")
  .transform(Number)
  .pipe(
    z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER),
  );

const budgetEnvironmentSchema = z.object({
  CONTEXT_BUDGET_SUMMARY: budgetValueSchema.optional(),
  CONTEXT_BUDGET_WINDOW: budgetValueSchema.optional(),
  CONTEXT_BUDGET_MEMORIES: budgetValueSchema.optional(),
});

export interface ContextBudgets {
  summary: number;
  history: number;
  memories: number;
}

export interface BuildInput {
  systemPrompt: string;
  summary: string | null;
  history: readonly ConversationMessage[];
  memories: readonly MemoryMatch[];
  message: string;
  budgets: ContextBudgets;
}

export interface BuildContext {
  question: string;
  contextBreakdown: {
    instructions: number;
    memories: number;
    history: number;
    userMessage: number;
  };
}

export function parseContextBudgets(
  environment: NodeJS.ProcessEnv = process.env,
): ContextBudgets {
  const parsed = budgetEnvironmentSchema.safeParse(environment);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid context budget configuration: ${details}`, {
      cause: parsed.error,
    });
  }

  return {
    summary: parsed.data.CONTEXT_BUDGET_SUMMARY ?? 200,
    history: parsed.data.CONTEXT_BUDGET_WINDOW ?? 1200,
    memories: parsed.data.CONTEXT_BUDGET_MEMORIES ?? 300,
  };
}

function renderHistory(history: readonly ConversationMessage[]): string {
  if (history.length === 0) {
    return "";
  }

  const formattedHistory = history
    .map(({ role, content }) => `${role}: ${content}`)
    .join("\n");
  return `Histórico recente da conversa:\n${formattedHistory}`;
}

function fitHistory(
  history: readonly ConversationMessage[],
  budget: number,
): string {
  const remaining = [...history];
  while (remaining.length > 0) {
    const section = renderHistory(remaining);
    if (estimateTokens(section) <= budget) {
      return section;
    }

    remaining.shift();
  }

  return "";
}

function renderMemories(memories: readonly MemoryMatch[]): string {
  if (memories.length === 0) {
    return "";
  }

  const formattedMemories = memories
    .map(({ id, fact }) => `- [${id}] ${fact}`)
    .join("\n");
  return `Memórias relevantes do usuário:\n${formattedMemories}`;
}

function fitMemories(
  memories: readonly MemoryMatch[],
  budget: number,
): string {
  const remaining = [...memories];
  while (remaining.length > 0) {
    const section = renderMemories(remaining);
    if (estimateTokens(section) <= budget) {
      return section;
    }

    const lowestScoreIndex = remaining.reduce(
      (lowestIndex, memory, index) =>
        memory.score < remaining[lowestIndex]!.score ? index : lowestIndex,
      0,
    );
    remaining.splice(lowestScoreIndex, 1);
  }

  return "";
}

export function buildContext(input: BuildInput): BuildContext {
  const summarySection = input.summary
    ? `Resumo da conversa:\n${input.summary}`
    : "";
  const historySection = fitHistory(input.history, input.budgets.history);
  const memoriesSection = fitMemories(input.memories, input.budgets.memories);
  const userMessage = `Solicitação do usuário: ${input.message}`;
  const historyBreakdown = [summarySection, historySection]
    .filter(Boolean)
    .join("\n\n");
  const sections = [
    input.systemPrompt,
    summarySection,
    historySection,
    memoriesSection,
    userMessage,
  ].filter(Boolean);

  return {
    question: sections.join("\n\n"),
    contextBreakdown: {
      instructions: estimateTokens(input.systemPrompt),
      memories: memoriesSection ? estimateTokens(memoriesSection) : 0,
      history: historyBreakdown ? estimateTokens(historyBreakdown) : 0,
      userMessage: estimateTokens(userMessage),
    },
  };
}
