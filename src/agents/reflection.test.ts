import assert from "node:assert/strict";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { RunnableLambda } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import test from "node:test";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import { z } from "zod";
import type {
  ReasoningStrategy,
  StrategyInput,
  StrategyResult,
  TraceEventDraft,
} from "./types.js";
import { sequenceTraceEvents } from "./trace.js";
import { createModel } from "./model.js";
import { observationsOf, withReflection } from "./reflection.js";

interface BaseExecution {
  answer: string;
  trace?: TraceEventDraft[];
  llmCalls?: number;
  promptTokens?: number | null;
}

function createBaseStrategy(
  executions: readonly BaseExecution[],
  inputs: StrategyInput[] = [],
): ReasoningStrategy {
  let index = 0;

  return {
    name: "react",
    async run(input) {
      inputs.push({ ...input });
      const execution = executions[index];
      index += 1;

      if (!execution) {
        throw new Error("Unexpected base strategy execution");
      }

      return {
        answer: execution.answer,
        trace: sequenceTraceEvents(
          execution.trace ?? [{ node: "react", type: "answer", content: execution.answer }],
        ),
        metrics: {
          llmCalls: execution.llmCalls ?? 1,
          latencyMs: 1,
          promptTokens: execution.promptTokens ?? null,
        },
      } satisfies StrategyResult;
    },
  };
}

function createCriticModel(
  verdicts: readonly { approved: boolean; feedback: string }[],
  prompts: string[] = [],
) {
  const callback = BaseCallbackHandler.fromMethods({
    handleChatModelStart(_model, messages) {
      prompts.push(
        messages
          .flat()
          .map((message) => `${message.getType()}: ${String(message.content)}`)
          .join("\n"),
      );
    },
  });

  return new FakeListChatModel({
    responses: verdicts.map((verdict) => JSON.stringify(verdict)),
    callbacks: [callback],
  });
}

const request: StrategyInput = {
  question: "Quantos alertas críticos estão disparando?",
  maxIterations: 4,
};

test("reflection returns an approved answer and counts the critic call", async () => {
  const inputs: StrategyInput[] = [];
  const strategy = withReflection(
    createBaseStrategy([{ answer: "Dois alertas críticos.", llmCalls: 3 }], inputs),
    {
      modelFactory: () =>
        createCriticModel([{ approved: true, feedback: "A resposta está sustentada." }]),
    },
  );

  const result = await strategy.run(request);

  assert.equal(strategy.name, "reflect:react");
  assert.equal(result.answer, "Dois alertas críticos.");
  assert.deepEqual(inputs, [request]);
  assert.equal(result.metrics.llmCalls, 4);
  assert.deepEqual(
    result.trace.map(({ type, sequence }) => [type, sequence]),
    [
      ["answer", 1],
      ["critique", 2],
    ],
  );
  assert.equal(result.trace[1]?.node, "reflect:react");
  assert.match(result.trace[1]?.type === "critique" ? result.trace[1].content : "", /approved/i);
});

test("reflection propagates execution tools to the original and retry runs", async () => {
  const additionalTool = tool(async () => "forgotten", {
    name: "forget_preference",
    description: "Forgets one preference.",
    schema: z.object({ memoryId: z.number().int().positive() }),
  });
  const contexts: Array<{ tools?: readonly unknown[] } | undefined> = [];
  const strategy: ReasoningStrategy = {
    name: "react",
    async run(_input, context) {
      contexts.push(context);
      return {
        answer: "A supported answer.",
        trace: [{ node: "react", type: "answer", sequence: 1, content: "A supported answer." }],
        metrics: { llmCalls: 1, latencyMs: 1, promptTokens: null },
      };
    },
  };
  const reflected = withReflection(strategy, {
    modelFactory: () =>
      createCriticModel([
        { approved: false, feedback: "Revise the answer." },
        { approved: true, feedback: "The revised answer is supported." },
      ]),
  });

  await reflected.run(request, { tools: [additionalTool] });

  assert.equal(contexts.length, 2);
  assert.ok(contexts.every((context) => context?.tools?.includes(additionalTool)));
});

test("reflection judges only request, observations, and answer; rejection feeds the next run", async () => {
  const inputs: StrategyInput[] = [];
  const prompts: string[] = [];
  const model = createCriticModel(
    [
      { approved: false, feedback: "Conte apenas os alertas com severidade critical." },
      { approved: true, feedback: "A correção está sustentada pelas observações." },
    ],
    prompts,
  );
  const strategy = withReflection(
    createBaseStrategy(
      [
        {
          answer: "Há três alertas críticos.",
          trace: [
            { node: "react", type: "thought", content: "private reasoning must not reach critic" },
            {
              node: "react", type: "observation",
              observation: { tool: "list_alerts", result: "ID 1: critical; ID 2: high" },
            },
            { node: "react", type: "answer", content: "Há três alertas críticos." },
          ],
        },
        {
          answer: "Há um alerta crítico.",
          trace: [
            {
              node: "react", type: "observation",
              observation: { tool: "list_alerts", result: "ID 1: critical; ID 2: high" },
            },
            { node: "react", type: "answer", content: "Há um alerta crítico." },
          ],
        },
      ],
      inputs,
    ),
    { modelFactory: () => model },
  );

  const result = await strategy.run(request);

  assert.equal(result.answer, "Há um alerta crítico.");
  assert.equal(inputs.length, 2);
  assert.equal(inputs[1]?.maxIterations, request.maxIterations);
  assert.match(inputs[1]?.question ?? "", /Quantos alertas críticos estão disparando/);
  assert.match(inputs[1]?.question ?? "", /Conte apenas os alertas com severidade critical/);
  assert.equal(prompts.length, 2);
  assert.match(prompts[0] ?? "", /Pedido: Quantos alertas críticos estão disparando/);
  assert.match(prompts[0] ?? "", /Observações:[\s\S]*list_alerts: ID 1: critical; ID 2: high/);
  assert.match(prompts[0] ?? "", /Resposta: Há três alertas críticos/);
  assert.doesNotMatch(prompts[0] ?? "", /private reasoning/);
  assert.equal(
    observationsOf([
      { node: "react", type: "thought", sequence: 1, content: "not an observation" },
      {
        node: "react", type: "observation",
        sequence: 2,
        observation: { tool: "list_alerts", result: "firing alerts" },
      },
    ]),
    "list_alerts: firing alerts",
  );
  assert.equal(result.metrics.llmCalls, 4);
  assert.deepEqual(
    result.trace.map(({ sequence }) => sequence),
    result.trace.map((_, index) => index + 1),
  );
  assert.deepEqual(
    result.trace.map(({ type }) => type),
    ["thought", "observation", "answer", "critique", "observation", "answer", "critique"],
  );
});

test("reflection returns the last answer after the configured rejection limit", async () => {
  const inputs: StrategyInput[] = [];
  const strategy = withReflection(
    createBaseStrategy(
      [
        { answer: "First answer" },
        { answer: "Second answer" },
        { answer: "Final answer" },
      ],
      inputs,
    ),
    {
      maxReflections: 2,
      modelFactory: () =>
        createCriticModel([
          { approved: false, feedback: "Correction one." },
          { approved: false, feedback: "Correction two." },
        ]),
    },
  );

  const result = await strategy.run(request);

  assert.equal(result.answer, "Final answer");
  assert.equal(inputs.length, 3);
  assert.match(inputs[2]?.question ?? "", /Correction two/);
  assert.equal(result.metrics.llmCalls, 5);
  assert.equal(result.trace.filter(({ type }) => type === "critique").length, 2);
});

test("zero reflections skip the critic and the default allows two reflections", async () => {
  let modelCreations = 0;
  const noReflection = withReflection(
    createBaseStrategy([{ answer: "Base answer" }]),
    {
      maxReflections: 0,
      modelFactory: () => {
        modelCreations += 1;
        throw new Error("The critic must not be created");
      },
    },
  );

  const directResult = await noReflection.run(request);
  assert.equal(directResult.answer, "Base answer");
  assert.equal(directResult.metrics.llmCalls, 1);
  assert.equal(modelCreations, 0);

  const defaultReflection = withReflection(createBaseStrategy([
    { answer: "First" },
    { answer: "Second" },
    { answer: "Third" },
  ]), {
    modelFactory: () =>
      createCriticModel([
        { approved: false, feedback: "Try again once." },
        { approved: false, feedback: "Try again twice." },
      ]),
  });
  const defaultResult = await defaultReflection.run(request);
  assert.equal(defaultResult.answer, "Third");
  assert.equal(defaultResult.trace.filter(({ type }) => type === "critique").length, 2);
});

test("reflection validates options and propagates base and critic failures", async () => {
  assert.throws(
    () =>
      withReflection(createBaseStrategy([{ answer: "Unused" }]), {
        maxReflections: -1,
      }),
    /maxReflections/i,
  );

  const baseFailure = withReflection(
    {
      name: "react",
      async run() {
        throw new Error("base failed");
      },
    },
    { maxReflections: 0 },
  );
  await assert.rejects(baseFailure.run(request), /base failed/);

  const criticFailure = withReflection(
    createBaseStrategy([{ answer: "Answer" }]),
    {
      modelFactory: () =>
        new FakeListChatModel({ responses: ["not structured output"] }),
    },
  );
  await assert.rejects(criticFailure.run(request));
});

test("reflection marks total usage unavailable when the critic omits actual usage", async () => {
  const strategy = withReflection(
    {
      name: "react",
      async run() {
        return {
          answer: "Supported answer.",
          trace: [{ node: "react", type: "answer", sequence: 1, content: "Supported answer." }],
          metrics: { llmCalls: 1, latencyMs: 1, promptTokens: 13 },
        };
      },
    },
    {
      modelFactory: () =>
        createCriticModel([
          { approved: true, feedback: "The answer is supported." },
        ]),
    },
  );

  const result = await strategy.run(request);

  assert.equal(result.metrics.promptTokens, null);
});

test("reflection records a fallback event attributed to reflect:react when the critic switches to reserve", async () => {
  const failingCritic = new FakeListChatModel({ responses: [] });
  failingCritic.withStructuredOutput = () =>
    RunnableLambda.from(async () => {
      throw new Error("primary critic unavailable");
    }) as ReturnType<FakeListChatModel["withStructuredOutput"]>;
  const reserveCritic = createCriticModel([
    { approved: true, feedback: "Revisado pelo modelo reserva." },
  ]);

  const strategy = withReflection(
    createBaseStrategy([{ answer: "Dois alertas críticos." }]),
    {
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
              name === "primary/model" ? failingCritic : reserveCritic,
          },
        ),
    },
  );

  const result = await strategy.run(request);

  assert.deepEqual(
    result.trace.map((event) => [event.type, event.node]),
    [
      ["answer", "react"],
      ["fallback", "reflect:react"],
      ["critique", "reflect:react"],
    ],
  );
});
