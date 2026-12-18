import assert from "node:assert/strict";
import { AIMessage } from "@langchain/core/messages";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { ChatResult } from "@langchain/core/outputs";
import { RunnableLambda } from "@langchain/core/runnables";
import test from "node:test";
import { ZodError } from "zod";
import { createModel } from "./model.js";
import { createProductionGraph } from "./production-graph.js";
import type { ReasoningStrategy } from "./types.js";

const request = {
  message: "Liste alertas", systemPrompt: "Seja breve", summary: "Resumo anterior",
  history: [], memories: [], budgets: { summary: 100, history: 100, memories: 100 },
};
const routes = ["react", "plan-and-execute", "reflect:react"] as const;

for (const route of routes) {
  test(`automatic routing executes only ${route}`, async () => {
    const calls: string[] = [];
    const strategies = new Map<string, ReasoningStrategy>();
    for (const name of routes) {
      strategies.set(name, {
        name,
        async run({ question }) {
          calls.push(name);
          assert.match(question, /Resumo anterior/);
          assert.match(question, /Liste alertas/);
          return {
            answer: name,
            trace: [{ node: "react", type: "thought", content: "Consulta", sequence: 1 }],
            metrics: { llmCalls: 2, promptTokens: 10, latencyMs: 1 },
          };
        },
      });
    }
    const graph = createProductionGraph({
      strategies,
      router: async () => ({ parsed: { route, reason: " Consulta. " }, promptTokens: 5 }),
    });
    const result = await graph.invoke({ request });
    assert.deepEqual(calls, [route]);
    assert.equal(result.answer, route);
    assert.equal(result.metrics.llmCalls, 3);
    assert.equal(result.metrics.promptTokens, 15);
    assert.deepEqual(result.trace.map(e => e.node), ["context", "router", route, "response"]);
    assert.deepEqual(result.trace[1], {
      node: "router", type: "route", route, reason: "Consulta.", source: "automatic",
    });
  });
}

test("invalid structured decisions fail without a fallback", async () => {
  for (const parsed of [{ route: "other", reason: "Consulta" }, { route: "react", reason: " " }, null]) {
    const graph = createProductionGraph({
      strategies: new Map(),
      router: async () => ({ parsed, promptTokens: null }),
    });
    await assert.rejects(graph.invoke({ request }), ZodError);
  }
});

test("explicit reflection skips routing and never wraps twice", async () => {
  const graph = createProductionGraph({
    router: async () => assert.fail("unexpected router call"),
    reflectionFactory: () => assert.fail("unexpected wrapper"),
    strategies: new Map([["reflect:react", {
      name: "reflect:react",
      async run() {
        return { answer: "ok", trace: [], metrics: { llmCalls: 2, promptTokens: 9, latencyMs: 1 } };
      },
    }]]),
  });
  const result = await graph.invoke({ request: { ...request, strategy: "reflect:react", reflect: true } });
  assert.equal(result.routeSource, "override");
  assert.equal(result.metrics.llmCalls, 2);
  assert.equal(result.metrics.promptTokens, 9);
});

class RouterFallbackFakeModel extends BaseChatModel {
  calls = 0;

  constructor(
    private readonly shouldFail: boolean,
    private readonly decision: { route: string; reason: string },
  ) {
    super({ disableStreaming: true });
  }

  _llmType(): string {
    return "router-fallback-fake";
  }

  override withStructuredOutput() {
    return RunnableLambda.from(async () => {
      this.calls += 1;
      if (this.shouldFail) {
        throw new Error("primary router unavailable");
      }
      return {
        raw: new AIMessage({
          content: JSON.stringify(this.decision),
          usage_metadata: { input_tokens: 7, output_tokens: 1, total_tokens: 8 },
        }),
        parsed: this.decision,
      };
    }) as ReturnType<BaseChatModel["withStructuredOutput"]>;
  }

  async _generate(): Promise<ChatResult> {
    throw new Error("Unexpected direct _generate call");
  }
}

test("automatic routing completes through the reserve model when primary router retries fail", async () => {
  const primary = new RouterFallbackFakeModel(true, {
    route: "react",
    reason: "Não usado.",
  });
  const reserve = new RouterFallbackFakeModel(false, {
    route: "react",
    reason: "Roteado pelo modelo reserva.",
  });
  const graph = createProductionGraph({
    modelFactory: () =>
      createModel(
        {
          OPENROUTER_API_KEY: "test-key",
          OPENROUTER_MODEL: "primary/model",
          OPENROUTER_MODEL_FALLBACK: "fallback/model",
        },
        {
          maxPrimaryAttempts: 1,
          clientFactory: (name) => (name === "primary/model" ? primary : reserve),
        },
      ),
    strategies: new Map([
      [
        "react",
        {
          name: "react",
          async run() {
            return {
              answer: "Alertas verificados.",
              trace: [{ node: "react", type: "answer", content: "Alertas verificados.", sequence: 1 }],
              metrics: { llmCalls: 1, promptTokens: 11, latencyMs: 1 },
            };
          },
        },
      ],
    ]),
  });

  const result = await graph.invoke({ request });

  assert.equal(primary.calls, 1);
  assert.equal(reserve.calls, 1);
  assert.equal(result.answer, "Alertas verificados.");
  assert.equal(result.metrics.llmCalls, 2);
  assert.equal(result.metrics.promptTokens, 18);
  assert.deepEqual(
    result.trace.map((event) => [event.type, event.node]),
    [
      ["context", "context"],
      ["fallback", "router"],
      ["route", "router"],
      ["answer", "response"],
    ],
  );
  assert.deepEqual(result.trace[1], {
    node: "router",
    type: "fallback",
    fromModel: "primary/model",
    toModel: "fallback/model",
    reason: "Falha no modelo primário após novas tentativas; modelo reserva acionado.",
  });
});

test("automatic routing omits fallback trace events when the primary router recovers on retry", async () => {
  let primaryCalls = 0;
  class RecoveringRouterModel extends BaseChatModel {
    constructor() {
      super({ disableStreaming: true });
    }
    _llmType(): string {
      return "recovering-router";
    }
    override withStructuredOutput() {
      return RunnableLambda.from(async () => {
        primaryCalls += 1;
        if (primaryCalls === 1) {
          throw new Error("transient router glitch");
        }
        return {
          raw: new AIMessage({ content: "{}" }),
          parsed: { route: "react", reason: "Recuperado no primário." },
        };
      }) as ReturnType<BaseChatModel["withStructuredOutput"]>;
    }
    async _generate(): Promise<ChatResult> {
      throw new Error("Unexpected _generate");
    }
  }

  const graph = createProductionGraph({
    modelFactory: () =>
      createModel(
        {
          OPENROUTER_API_KEY: "test-key",
          OPENROUTER_MODEL: "primary/model",
          OPENROUTER_MODEL_FALLBACK: "fallback/model",
        },
        {
          maxPrimaryAttempts: 2,
          clientFactory: (name) =>
            name === "primary/model"
              ? new RecoveringRouterModel()
              : new RouterFallbackFakeModel(false, {
                  route: "react",
                  reason: "Reserva não esperada.",
                }),
        },
      ),
    strategies: new Map([
      [
        "react",
        {
          name: "react",
          async run() {
            return {
              answer: "Ok.",
              trace: [{ node: "react", type: "answer", content: "Ok.", sequence: 1 }],
              metrics: { llmCalls: 1, promptTokens: null, latencyMs: 1 },
            };
          },
        },
      ],
    ]),
  });

  const result = await graph.invoke({ request });
  assert.equal(primaryCalls, 2);
  assert.equal(result.trace.some((event) => event.type === "fallback"), false);
});
