import assert from "node:assert/strict";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { ChatResult } from "@langchain/core/outputs";
import test from "node:test";
import { z } from "zod";
import type { ConversationMessage } from "../store/conversation-store.js";
import { createConversationSummarizer } from "./conversation-summarizer.js";

class SummaryFakeModel extends BaseChatModel {
  readonly prompts: BaseMessage[][] = [];

  constructor(private readonly responses: AIMessage[]) {
    super({ disableStreaming: true });
  }

  _llmType(): string {
    return "summary-fake";
  }

  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    this.prompts.push(messages);
    const message = this.responses.shift();
    if (!message) {
      throw new Error("No fake summary response is available");
    }

    return {
      generations: [
        {
          message,
          text: typeof message.content === "string" ? message.content : "",
        },
      ],
    };
  }
}

function message(id: number, role: "user" | "assistant", content: string): ConversationMessage {
  return { id, conversationId: "conversation-a", role, content };
}

function usageMessage(content: string, inputTokens?: number): AIMessage {
  return new AIMessage({
    content,
    ...(inputTokens === undefined
      ? {}
      : {
          usage_metadata: {
            input_tokens: inputTokens,
            output_tokens: 20,
            total_tokens: inputTokens + 20,
          },
        }),
  });
}

test("conversation summarizer incorporates prior summary and preserves required context", async () => {
  const model = new SummaryFakeModel([
    usageMessage(
      "- Decisão: manter API em Montreal.\n- Pendente: revisar alerta até sexta.",
      42,
    ),
  ]);
  const summarizer = createConversationSummarizer({
    modelFactory: () => model,
  });
  const messages = [
    message(1, "user", "A API será mantida em Montreal."),
    message(2, "assistant", "Decidido: não migrar nesta semana."),
    ...Array.from({ length: 6 }, (_, index) =>
      message(index + 3, index % 2 === 0 ? "user" : "assistant", `Item ${index + 1}`),
    ),
  ];

  const result = await summarizer.summarize({
    previousSummary: "- Fato: produção usa a região de Montreal.",
    messages,
  });

  assert.equal(result.summary, "- Decisão: manter API em Montreal.\n- Pendente: revisar alerta até sexta.");
  assert.equal(result.promptTokens, 42);
  assert.equal(model.prompts.length, 1);
  assert.match(String(model.prompts[0]?.[0]?.content), /Comprima o trecho de conversa/);
  assert.match(String(model.prompts[0]?.[0]?.content), /no máximo 150 tokens/);
  assert.match(String(model.prompts[0]?.[0]?.content), /decisões tomadas, fatos estabelecidos/);
  assert.match(String(model.prompts[0]?.[1]?.content), /Fato: produção usa a região de Montreal/);
  assert.match(String(model.prompts[0]?.[1]?.content), /Decidido: não migrar nesta semana/);
});

test("conversation summarizer returns null usage when LangChain omits input-token metadata", async () => {
  const summarizer = createConversationSummarizer({
    modelFactory: () => new SummaryFakeModel([usageMessage("- Fato preservado.")]),
  });

  const result = await summarizer.summarize({
    previousSummary: null,
    messages: Array.from({ length: 8 }, (_, index) =>
      message(index + 1, index % 2 === 0 ? "user" : "assistant", `Mensagem ${index + 1}`),
    ),
  });

  assert.equal(result.summary, "- Fato preservado.");
  assert.equal(result.promptTokens, null);
});

test("conversation summarizer rejects empty or over-budget model output", async () => {
  for (const output of ["  ", "x".repeat(604)]) {
    const summarizer = createConversationSummarizer({
      modelFactory: () => new SummaryFakeModel([usageMessage(output, 12)]),
    });

    await assert.rejects(
      summarizer.summarize({
        previousSummary: null,
        messages: Array.from({ length: 8 }, (_, index) =>
          message(index + 1, "user", `Mensagem ${index + 1}`),
        ),
      }),
      z.ZodError,
    );
  }
});
