import assert from "node:assert/strict";
import { AIMessage, AIMessageChunk } from "@langchain/core/messages";
import type { BindToolsInput } from "@langchain/core/language_models/chat_models";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { tool } from "@langchain/core/tools";
import { FakeStreamingChatModel } from "@langchain/core/utils/testing";
import test from "node:test";
import { z } from "zod";
import { IncidentService } from "../services/incident-service.js";
import { MemoryIncidentStore } from "../services/memory-incident-store.js";
import { createModel } from "./model.js";
import { createOpsTools } from "./tools.js";
import { createReactStrategy } from "./react.js";

class UsageChatModel extends BaseChatModel {
  constructor(private readonly messages: AIMessage[]) {
    super({ disableStreaming: true });
  }

  _llmType(): string {
    return "usage-test";
  }

  bindTools(_tools: BindToolsInput[]) {
    return this.withConfig({});
  }

  async _generate() {
    const message = this.messages.shift();
    if (!message) {
      throw new Error("No usage test response is available");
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

function usageMessage(content: string, inputTokens?: number): AIMessage {
  return new AIMessage({
    content,
    ...(inputTokens === undefined
      ? {}
      : {
          usage_metadata: {
            input_tokens: inputTokens,
            output_tokens: 1,
            total_tokens: inputTokens + 1,
          },
        }),
  });
}

function createTools() {
  const store = new MemoryIncidentStore({
    services: [{ id: 1, slug: "payments", name: "Payments", tier: "tier-1" }],
    alerts: [
      {
        id: 1,
        serviceId: 1,
        seedKey: "payments-latency",
        status: "firing",
        severity: "critical",
        title: "High payment latency",
      },
    ],
  });

  return createOpsTools(new IncidentService(store));
}

test("ReAct returns a natural model answer without calling tools", async () => {
  const model = new FakeStreamingChatModel({
    responses: [new AIMessageChunk({ content: "No active alerts were reported." })],
  });
  const strategy = createReactStrategy({
    modelFactory: () => model,
    tools: createTools(),
  });

  const result = await strategy.run({
    question: "Are there any active alerts?",
    maxIterations: 4,
  });

  assert.equal(result.answer, "No active alerts were reported.");
  assert.equal(result.metrics.llmCalls, 1);
  assert.ok(result.trace.every(event => event.node === "react"));
  assert.deepEqual(result.trace.map(({ type }) => type), ["answer"]);
});

test("ReAct returns an ordered action/observation trace and counts model calls", async () => {
  const model = new FakeStreamingChatModel({
    chunks: [
      new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call-list-alerts",
            name: "list_alerts",
            args: { status: "firing" },
            type: "tool_call",
          },
        ],
      }),
    ],
  });
  const strategy = createReactStrategy({
    modelFactory: () => model,
    tools: createTools(),
  });

  const result = await strategy.run({
    question: "What is firing?",
    maxIterations: 2,
  });

  assert.match(result.answer, /limite de 2 iterações/i);
  assert.equal(result.metrics.llmCalls, 2);
  assert.deepEqual(
    result.trace.map(({ type }) => type),
    ["thought", "action", "observation", "answer"],
  );
});

test("ReAct adds execution tools without replacing its configured tools", async () => {
  const model = new FakeStreamingChatModel({
    responses: [new AIMessageChunk({ content: "The current context is ready." })],
  });
  const boundToolNames: string[][] = [];
  const bindTools = model.bindTools.bind(model);
  model.bindTools = (tools) => {
    boundToolNames.push(tools.map(({ name }) => name));
    return bindTools(tools);
  };
  const additionalTool = tool(async () => "forgotten", {
    name: "forget_preference",
    description: "Forgets one preference.",
    schema: z.object({ memoryId: z.number().int().positive() }),
  });
  const strategy = createReactStrategy({
    modelFactory: () => model,
    tools: createTools(),
  });

  const result = await strategy.run(
    { question: "Forget this preference.", maxIterations: 2 },
    { tools: [additionalTool] },
  );

  assert.equal(result.answer, "The current context is ready.");
  assert.ok(boundToolNames[0]?.includes("list_alerts"));
  assert.ok(boundToolNames[0]?.includes("forget_preference"));
});

test("ReAct stops tool loops at the requested model-iteration limit", async () => {
  const model = new FakeStreamingChatModel({
    chunks: [
      new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call-list-alerts",
            name: "list_alerts",
            args: { status: "firing" },
            type: "tool_call",
          },
        ],
      }),
    ],
  });
  const strategy = createReactStrategy({
    modelFactory: () => model,
    tools: createTools(),
  });

  const result = await strategy.run({
    question: "Keep checking alerts.",
    maxIterations: 1,
  });

  assert.equal(result.metrics.llmCalls, 1);
  assert.match(result.answer, /limite de 1 iteração/i);
  assert.equal(result.trace.at(-1)?.type, "answer");
});

test("ReAct reports the actual input-token usage from its model response", async () => {
  const strategy = createReactStrategy({
    modelFactory: () => new UsageChatModel([usageMessage("Answer.", 17)]),
    tools: [],
  });

  const result = await strategy.run({
    question: "Check active alerts.",
    maxIterations: 2,
  });

  assert.equal(result.metrics.promptTokens, 17);
});

test("ReAct marks actual input-token usage unavailable when metadata is missing or invalid", async () => {
  for (const inputTokens of [undefined, -1, 1.5]) {
    const strategy = createReactStrategy({
      modelFactory: () =>
        new UsageChatModel([usageMessage("Answer.", inputTokens)]),
      tools: [],
    });

    const result = await strategy.run({
      question: "Check active alerts.",
      maxIterations: 2,
    });

    assert.equal(result.metrics.promptTokens, null);
  }
});

test("ReAct records a chronological fallback trace event on node react when switching to the reserve model", async () => {
  const failingPrimary = new UsageChatModel([]);
  const reserve = new UsageChatModel([usageMessage("Fallback ReAct answer.", 14)]);
  const strategy = createReactStrategy({
    modelFactory: () =>
      createModel(
        {
          OPENROUTER_API_KEY: "test-key",
          OPENROUTER_MODEL: "primary/model",
          OPENROUTER_MODEL_FALLBACK: "fallback/model",
        },
        {
          maxPrimaryAttempts: 1,
          clientFactory: (name) =>
            name === "primary/model" ? failingPrimary : reserve,
        },
      ),
    tools: [],
  });

  const result = await strategy.run({
    question: "Check active alerts.",
    maxIterations: 2,
  });

  assert.equal(result.answer, "Fallback ReAct answer.");
  assert.deepEqual(
    result.trace.map((event) => [event.type, event.node]),
    [
      ["fallback", "react"],
      ["answer", "react"],
    ],
  );
  assert.equal(
    result.trace[0]?.type === "fallback" ? result.trace[0].toModel : "",
    "fallback/model",
  );
});
