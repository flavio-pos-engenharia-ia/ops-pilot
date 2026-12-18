import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { z } from "zod";
import {
  estimateTokens,
  inputTokensFromMessage,
} from "../context/tokens.js";
import type { ConversationMessage } from "../store/conversation-store.js";
import { createModel } from "../agents/model.js";

const SUMMARY_TOKEN_LIMIT = 150;
const SUMMARIZER_PROMPT =
  "Comprima o trecho de conversa a seguir em no máximo 150 tokens, preservando obrigatoriamente: decisões tomadas, fatos estabelecidos (nomes, datas, prazos, preferências), incidentes abertos/resolvidos e pendências abertas. Descarte cumprimentos e conversa social. Se houver um resumo anterior, incorpore-o. Responda só o resumo, em tópicos telegráficos";

const summarizerInputSchema = z.object({
  previousSummary: z.string().trim().min(1).nullable(),
  messages: z
    .array(
      z.object({
        id: z.number().int().positive(),
        conversationId: z.string().trim().min(1),
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1),
      }),
    )
    .length(8),
});

const summaryOutputSchema = z
  .string()
  .trim()
  .min(1)
  .refine((summary) => estimateTokens(summary) <= SUMMARY_TOKEN_LIMIT, {
    message: `Summary must not exceed ${SUMMARY_TOKEN_LIMIT} estimated tokens`,
  });

export interface ConversationSummarizerInput {
  previousSummary: string | null;
  messages: readonly ConversationMessage[];
}

export interface ConversationSummarizerResult {
  summary: string;
  promptTokens: number | null;
}

export interface ConversationSummarizer {
  summarize(
    input: ConversationSummarizerInput,
  ): Promise<ConversationSummarizerResult>;
}

export interface ConversationSummarizerDependencies {
  modelFactory?: () => BaseChatModel;
}

function messageText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .flatMap((part) => {
      if (
        typeof part === "object" &&
        part !== null &&
        "text" in part &&
        typeof part.text === "string"
      ) {
        return [part.text];
      }

      return [];
    })
    .join("");
}

function formatConversation(input: ConversationSummarizerInput): string {
  const previousSummary = input.previousSummary
    ? `Resumo anterior:\n${input.previousSummary}`
    : "";
  const messages = [
    "Mensagens a incorporar:",
    ...input.messages.map(({ role, content }) => `${role}: ${content}`),
  ].join("\n");

  return [previousSummary, messages].filter(Boolean).join("\n\n");
}

export function createConversationSummarizer(
  dependencies: ConversationSummarizerDependencies = {},
): ConversationSummarizer {
  return {
    async summarize(unvalidatedInput) {
      const input = summarizerInputSchema.parse(unvalidatedInput);
      const model = (dependencies.modelFactory ?? createModel)();
      const response = await model.invoke([
        new SystemMessage(SUMMARIZER_PROMPT),
        new HumanMessage(formatConversation(input)),
      ]);
      const summary = summaryOutputSchema.parse(messageText(response.content));

      return {
        summary,
        promptTokens: inputTokensFromMessage(response),
      };
    },
  };
}
