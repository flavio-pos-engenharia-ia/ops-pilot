import assert from "node:assert/strict";
import { RunnableLambda } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import test from "node:test";
import { z } from "zod";
import { createModel } from "./model.js";
import {
  createPlanAndExecuteStrategy,
  type PlanAndExecuteOperations,
} from "./plan-and-execute.js";

function operations(
  overrides: Partial<PlanAndExecuteOperations> = {},
): PlanAndExecuteOperations {
  return {
    plan: async () => ({ steps: ["check alerts", "open an incident"] }),
    execute: async ({ step }) => ({
      actions: [
        {
          tool: "list_alerts",
          args: { status: "firing" },
          result: `${step} completed`,
        },
      ],
      result: `${step} completed`,
    }),
    replan: async ({ plan }) => ({
      decision: plan.length > 0 ? "continue" : "finish",
      steps: plan,
      critique: "Continue with the remaining work.",
      ...(plan.length === 0 ? { answer: "Incident workflow complete." } : {}),
    }),
    ...overrides,
  };
}

test("Plan-and-Execute adds execution tools without changing configured tools", async () => {
  const model = new FakeListChatModel({
    responses: [
      JSON.stringify({ steps: ["execute a step"] }),
      "The step is complete.",
    ],
  });
  const boundToolNames: string[][] = [];
  const bindTools = model.bindTools.bind(model);
  model.bindTools = (tools) => {
    boundToolNames.push(tools.map(({ name }) => name));
    return bindTools(tools);
  };
  const configuredTool = tool(async () => "configured", {
    name: "configured_tool",
    description: "A configured tool.",
    schema: z.object({}),
  });
  const additionalTool = tool(async () => "additional", {
    name: "forget_preference",
    description: "Forgets one preference.",
    schema: z.object({ memoryId: z.number().int().positive() }),
  });
  const strategy = createPlanAndExecuteStrategy({
    modelFactory: () => model,
    tools: [configuredTool],
    enableReplanner: false,
  });

  const result = await strategy.run(
    { question: "Complete the workflow.", maxIterations: 2 },
    { tools: [additionalTool] },
  );

  assert.equal(result.answer, "The step is complete.");
  assert.ok(boundToolNames[0]?.includes("configured_tool"));
  assert.ok(boundToolNames[0]?.includes("forget_preference"));
});

test("Plan-and-Execute handles an empty plan without executing steps", async () => {
  let executions = 0;
  const strategy = createPlanAndExecuteStrategy({
    operations: operations({
      plan: async () => ({ steps: [] }),
      execute: async () => {
        executions += 1;
        return { actions: [], result: "unexpected" };
      },
    }),
  });

  const result = await strategy.run({
    question: "Is any work needed?",
    maxIterations: 5,
  });

  assert.equal(executions, 0);
  assert.match(result.answer, /nenhuma ação/i);
  assert.equal(result.metrics.llmCalls, 1);
  assert.ok(result.trace.every(event => event.node === "plan-and-execute"));
  assert.deepEqual(result.trace.map(({ type }) => type), ["plan", "answer"]);
});

test("Plan-and-Execute records completed steps and follows replanner decisions", async () => {
  const calls: string[] = [];
  const strategy = createPlanAndExecuteStrategy({
    operations: operations({
      plan: async () => {
        calls.push("plan");
        return { steps: ["check alerts", "open an incident"] };
      },
      execute: async ({ step, done }) => {
        calls.push(`execute:${step}:${done.length}`);
        return {
          actions: [
            {
              tool: "list_alerts",
              args: { status: "firing" },
              result: "one alert",
            },
          ],
          result: `${step} completed`,
        };
      },
      replan: async ({ plan, done }) => {
        calls.push(`replan:${done.length}`);

        if (done.length === 1) {
          return {
            decision: "adjust",
            steps: ["open an incident for the firing alert"],
            critique: "The alert check found work to do.",
          };
        }

        return {
          decision: "finish",
          steps: [],
          critique: "All requested work is complete.",
          answer: "Incident workflow complete.",
        };
      },
    }),
  });

  const result = await strategy.run({
    question: "Check alerts and open an incident.",
    maxIterations: 5,
  });

  assert.deepEqual(calls, [
    "plan",
    "execute:check alerts:0",
    "replan:1",
    "execute:open an incident for the firing alert:1",
    "replan:2",
  ]);
  assert.equal(result.answer, "Incident workflow complete.");
  assert.equal(result.metrics.llmCalls, 5);
  assert.deepEqual(
    result.trace.map(({ type }) => type),
    [
      "plan",
      "action",
      "observation",
      "critique",
      "plan",
      "action",
      "observation",
      "critique",
      "plan",
      "answer",
    ],
  );
});

test("Plan-and-Execute never executes more than eight steps", async () => {
  let executions = 0;
  const strategy = createPlanAndExecuteStrategy({
    operations: operations({
      plan: async () => ({
        steps: Array.from({ length: 10 }, (_, index) => `step ${index + 1}`),
      }),
      execute: async ({ step }) => {
        executions += 1;
        return { actions: [], result: `${step} completed` };
      },
      replan: async ({ plan, done }) => ({
        decision: "continue",
        steps: plan.length > 0 ? plan : ["step after limit"],
        critique: `Continue after step ${done.length}.`,
      }),
    }),
  });

  const result = await strategy.run({
    question: "Perform the plan.",
    maxIterations: 20,
  });

  assert.equal(executions, 8);
  assert.match(result.answer, /teto de 8 passos/i);
  assert.equal(result.trace.filter(({ type }) => type === "observation").length, 8);
});

test("Plan-and-Execute respects a caller limit below eight", async () => {
  let executions = 0;
  const strategy = createPlanAndExecuteStrategy({
    operations: operations({
      plan: async () => ({ steps: ["first", "second"] }),
      execute: async ({ step }) => {
        executions += 1;
        return { actions: [], result: `${step} completed` };
      },
      replan: async () => ({
        decision: "continue",
        steps: ["second"],
        critique: "One step remains.",
      }),
    }),
  });

  const result = await strategy.run({
    question: "Perform the plan.",
    maxIterations: 1,
  });

  assert.equal(executions, 1);
  assert.match(result.answer, /teto de 1 passo/i);
});

test("Plan-and-Execute runs the original plan sequentially without the replanner", async () => {
  const calls: string[] = [];
  const strategy = createPlanAndExecuteStrategy({
    enableReplanner: false,
    operations: operations({
      plan: async () => {
        calls.push("plan");
        return { steps: ["open first", "open second"] };
      },
      execute: async ({ step }) => {
        calls.push(`execute:${step}`);
        return { actions: [], result: `${step} completed` };
      },
      replan: async () => {
        calls.push("replan");
        throw new Error("The replanner must be disabled");
      },
    }),
  });

  const result = await strategy.run({
    question: "Run the fixed plan",
    maxIterations: 4,
  });

  assert.deepEqual(calls, [
    "plan",
    "execute:open first",
    "execute:open second",
  ]);
  assert.equal(result.answer, "open second completed");
  assert.equal(result.metrics.llmCalls, 3);
  assert.equal(result.trace.filter(({ type }) => type === "critique").length, 0);
});

test("Plan-and-Execute aggregates actual input-token usage across every model operation", async () => {
  const plan = { steps: ["check alerts"], inputTokens: 5 };
  const execution = { actions: [], result: "Checked.", inputTokens: 7 };
  const replan = {
    decision: "finish" as const,
    steps: [],
    critique: "Complete.",
    answer: "Done.",
    inputTokens: 11,
  };
  const strategy = createPlanAndExecuteStrategy({
    operations: operations({
      plan: async () => plan,
      execute: async () => execution,
      replan: async () => replan,
    }),
  });

  const result = await strategy.run({
    question: "Check alerts.",
    maxIterations: 2,
  });

  assert.equal(result.metrics.llmCalls, 3);
  assert.equal(result.metrics.promptTokens, 23);
});

test("Plan-and-Execute marks total usage unavailable when an operation omits usage", async () => {
  const strategy = createPlanAndExecuteStrategy({
    operations: operations({
      plan: async () => ({ steps: ["check alerts"], inputTokens: 5 }),
      execute: async () => ({ actions: [], result: "Checked." }),
      replan: async () => ({
        decision: "finish",
        steps: [],
        critique: "Complete.",
        answer: "Done.",
        inputTokens: 11,
      }),
    }),
  });

  const result = await strategy.run({
    question: "Check alerts.",
    maxIterations: 2,
  });

  assert.equal(result.metrics.promptTokens, null);
});

test("Plan-and-Execute records node-attributed fallback events before the step that switched to reserve", async () => {
  const primaryModel = new FakeListChatModel({ responses: [] });
  primaryModel.withStructuredOutput = () =>
    RunnableLambda.from(async () => {
      throw new Error("primary planner failed");
    }) as ReturnType<FakeListChatModel["withStructuredOutput"]>;
  const reserveModel = new FakeListChatModel({
    responses: [JSON.stringify({ steps: [] })],
  });

  const strategy = createPlanAndExecuteStrategy({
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
            name === "primary/model" ? primaryModel : reserveModel,
        },
      ),
    tools: [],
  });

  const result = await strategy.run({
    question: "Check alerts.",
    maxIterations: 2,
  });

  assert.deepEqual(
    result.trace.map((event) => [event.type, event.node]),
    [
      ["fallback", "plan-and-execute"],
      ["plan", "plan-and-execute"],
      ["answer", "plan-and-execute"],
    ],
  );
});
