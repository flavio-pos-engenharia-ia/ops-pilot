import assert from "node:assert/strict";
import test from "node:test";
import type { ReasoningStrategy, StrategyInput } from "../agents/types.js";
import { runArena } from "./arena-controller.js";

function fakeStrategy(
  name: ReasoningStrategy["name"],
  execute: (input: StrategyInput) => Promise<string>,
): ReasoningStrategy {
  return {
    name,
    async run(input) {
      const answer = await execute(input);
      return {
        answer,
        trace: [{ node: "react", type: "answer", sequence: 1, content: answer }],
        metrics: { llmCalls: 1, latencyMs: 2, promptTokens: null },
      };
    },
  };
}

test("arena applies defaults and executes selected strategies sequentially", async () => {
  const calls: string[] = [];
  const strategies = [
    fakeStrategy("react", async (input) => {
      calls.push(`react:${input.question}:${input.maxIterations}`);
      return "react answer";
    }),
    fakeStrategy("plan-and-execute", async (input) => {
      calls.push(`plan:${input.question}:${input.maxIterations}`);
      return "plan answer";
    }),
  ];

  const output = await runArena(["Check alerts"], strategies);

  assert.deepEqual(calls, [
    "react:Check alerts:8",
    "plan:Check alerts:8",
  ]);
  assert.equal((output.match(/react answer/g) ?? []).length, 1);
  assert.equal((output.match(/plan answer/g) ?? []).length, 1);
  assert.match(output, /Estratégia: react/);
  assert.match(output, /Estratégia: plan-and-execute/);
  assert.match(output, /TRACE[\s\S]*MÉTRICAS/);
  assert.match(output, /Chamadas de LLM: 1/);
  assert.match(output, /Latência: 2\.00 ms/);
  assert.match(output, /\[answer\]/);
});

test("arena honors strategy selection and max iterations", async () => {
  const calls: string[] = [];
  const strategies = [
    fakeStrategy("react", async (input) => {
      calls.push(`react:${input.maxIterations}`);
      return "done";
    }),
    fakeStrategy("plan-and-execute", async () => {
      calls.push("plan");
      return "not selected";
    }),
  ];

  await runArena(
    ["--strategies", "react", "--max-iterations", "3", "Check alerts"],
    strategies,
  );

  assert.deepEqual(calls, ["react:3"]);
});

test("arena selects each reflection alias without changing original defaults", async () => {
  const calls: string[] = [];
  const strategies = [
    fakeStrategy("react", async () => {
      calls.push("react");
      return "base react";
    }),
    fakeStrategy("plan-and-execute", async () => {
      calls.push("plan-and-execute");
      return "base plan";
    }),
    fakeStrategy("reflect:react", async () => {
      calls.push("reflect:react");
      return "reflected react";
    }),
    fakeStrategy("reflect:plan-and-execute", async () => {
      calls.push("reflect:plan-and-execute");
      return "reflected plan";
    }),
  ];

  const reactOutput = await runArena(
    ["--strategies", "reflect:react", "Check alerts"],
    strategies,
  );
  const planOutput = await runArena(
    ["--strategies", "reflect:plan-and-execute", "Check alerts"],
    strategies,
  );

  assert.deepEqual(calls, ["reflect:react", "reflect:plan-and-execute"]);
  assert.match(reactOutput, /Estratégia: reflect:react/);
  assert.match(planOutput, /Estratégia: reflect:plan-and-execute/);
});

test("arena rejects invalid CLI arguments and unknown strategies", async () => {
  const strategies = [
    fakeStrategy("react", async () => "done"),
    fakeStrategy("plan-and-execute", async () => "done"),
  ];

  await assert.rejects(runArena([], strategies), /request/i);
  await assert.rejects(
    runArena(["--max-iterations", "0", "Check alerts"], strategies),
    /maxIterations/i,
  );
  await assert.rejects(
    runArena(["--strategies", "unknown", "Check alerts"], strategies),
    /strateg/i,
  );
});
