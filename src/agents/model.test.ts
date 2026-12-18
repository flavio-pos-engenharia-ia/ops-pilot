import assert from "node:assert/strict";
import { AIMessage, AIMessageChunk, type BaseMessage } from "@langchain/core/messages";
import {
  BaseChatModel,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import type { ChatResult } from "@langchain/core/outputs";
import { RunnableLambda } from "@langchain/core/runnables";
import test from "node:test";
import { z } from "zod";
import { ModelUnavailableError } from "../services/domain-errors.js";
import {
  createModel,
  createOpenRouterChatModel,
  parseModelConfig,
} from "./model.js";

type ScriptStep =
  | { type: "error"; error: Error }
  | { type: "message"; content: string; inputTokens?: number }
  | { type: "structured"; value: Record<string, unknown>; inputTokens?: number };

class ScriptedChatModel extends BaseChatModel {
  calls = 0;
  boundToolNames: string[][] = [];

  constructor(
    readonly modelName: string,
    private readonly steps: ScriptStep[],
  ) {
    super({ disableStreaming: true });
  }

  _llmType(): string {
    return `scripted:${this.modelName}`;
  }

  private nextStep(): Exclude<ScriptStep, { type: "error" }> {
    this.calls += 1;
    const step = this.steps.shift();
    if (!step) {
      throw new Error(`No scripted step remaining for ${this.modelName}`);
    }
    if (step.type === "error") {
      throw step.error;
    }
    return step;
  }

  override bindTools(tools: BindToolsInput[]) {
    const names = tools.flatMap((toolItem) => {
      if ("name" in toolItem && typeof toolItem.name === "string") {
        return [toolItem.name];
      }
      if (
        "function" in toolItem &&
        typeof toolItem.function === "object" &&
        toolItem.function !== null &&
        "name" in toolItem.function &&
        typeof toolItem.function.name === "string"
      ) {
        return [toolItem.function.name];
      }
      return [];
    });
    this.boundToolNames.push(names);
    return RunnableLambda.from(async (input: BaseMessage[]) =>
      this.invoke(input),
    );
  }

  override withStructuredOutput<
    RunOutput extends Record<string, unknown> = Record<string, unknown>,
  >(
    _outputSchema: unknown,
    config?: { includeRaw?: boolean },
  ) {
    return RunnableLambda.from(async () => {
      const step = this.nextStep();
      const parsed =
        step.type === "structured"
          ? (step.value as RunOutput)
          : (JSON.parse(step.content) as RunOutput);
      const raw = new AIMessage({
        content: JSON.stringify(parsed),
        ...(step.inputTokens === undefined
          ? {}
          : {
              usage_metadata: {
                input_tokens: step.inputTokens,
                output_tokens: 1,
                total_tokens: step.inputTokens + 1,
              },
            }),
      });
      return config?.includeRaw ? { raw, parsed } : parsed;
    }) as ReturnType<BaseChatModel["withStructuredOutput"]>;
  }

  async _generate(_messages: BaseMessage[]): Promise<ChatResult> {
    const step = this.nextStep();
    const text =
      step.type === "message" ? step.content : JSON.stringify(step.value);
    const message = new AIMessageChunk({
      content: text,
      ...(step.inputTokens === undefined
        ? {}
        : {
            usage_metadata: {
              input_tokens: step.inputTokens,
              output_tokens: 1,
              total_tokens: step.inputTokens + 1,
            },
          }),
    });
    return {
      generations: [{ message, text }],
    };
  }
}

const validEnv = {
  OPENROUTER_API_KEY: "test-key",
  OPENROUTER_MODEL: "primary/model",
  OPENROUTER_MODEL_FALLBACK: "fallback/model",
};

test("model factory validates required OpenRouter primary and fallback configuration", () => {
  assert.throws(
    () => createModel({}),
    (error: unknown) =>
      error instanceof z.ZodError &&
      error.issues.some((issue) => issue.path.includes("OPENROUTER_API_KEY")) &&
      error.issues.some((issue) => issue.path.includes("OPENROUTER_MODEL")) &&
      error.issues.some((issue) =>
        issue.path.includes("OPENROUTER_MODEL_FALLBACK"),
      ),
  );
  for (const invalidFallback of [undefined, "", "   "]) {
    assert.throws(
      () =>
        createModel({
          OPENROUTER_API_KEY: "test-key",
          OPENROUTER_MODEL: "primary/model",
          ...(invalidFallback === undefined
            ? {}
            : { OPENROUTER_MODEL_FALLBACK: invalidFallback }),
        }),
      (error: unknown) =>
        error instanceof z.ZodError &&
        error.issues.some((issue) =>
          issue.path.includes("OPENROUTER_MODEL_FALLBACK"),
        ),
    );
  }

  assert.deepEqual(
    parseModelConfig({
      OPENROUTER_API_KEY: " test-key ",
      OPENROUTER_MODEL: " primary/model ",
      OPENROUTER_MODEL_FALLBACK: " fallback/model ",
    }),
    {
      apiKey: "test-key",
      primaryModel: "primary/model",
      fallbackModel: "fallback/model",
    },
  );
});

test("model factory configures primary and fallback OpenRouter clients with zero temperature and maxRetries 0", async () => {
  const requestedModels: Array<{ modelName: string; apiKey: string }> = [];
  const model = createModel(validEnv, {
    clientFactory(modelName, apiKey) {
      requestedModels.push({ modelName, apiKey });
      return new ScriptedChatModel(modelName, [
        { type: "message", content: `ok:${modelName}` },
      ]);
    },
  });

  const response = await model.invoke([["user", "ping"]]);
  assert.equal(response.content, "ok:primary/model");
  assert.deepEqual(requestedModels, [
    { modelName: "primary/model", apiKey: "test-key" },
    { modelName: "fallback/model", apiKey: "test-key" },
  ]);

  for (const modelName of ["primary/model", "fallback/model"]) {
    const client = createOpenRouterChatModel(modelName, "test-key");
    assert.equal(client.model, modelName);
    assert.equal(client.apiKey, "test-key");
    assert.equal(client.temperature, 0);
    assert.equal(
      (client.caller as unknown as { maxRetries: number }).maxRetries,
      0,
    );
    assert.equal(client.clientConfig.baseURL, "https://openrouter.ai/api/v1");
  }
});

test("primary transient failure recovers on retry without invoking the reserve model", async () => {
  const primary = new ScriptedChatModel("primary/model", [
    { type: "error", error: new Error("transient 502 on attempt 1") },
    { type: "message", content: "recovered on primary retry" },
  ]);
  const reserve = new ScriptedChatModel("fallback/model", [
    { type: "message", content: "should not be called" },
  ]);
  const model = createModel(validEnv, {
    maxPrimaryAttempts: 2,
    clientFactory: (name) => (name === "primary/model" ? primary : reserve),
  });

  const response = await model.invoke([["user", "check alerts"]]);

  assert.equal(response.content, "recovered on primary retry");
  assert.equal(primary.calls, 2);
  assert.equal(reserve.calls, 0);
});

test("exhausted primary retries fall back to the reserve model across invoke, bindTools, and withStructuredOutput", async () => {
  const routeSchema = z.object({ route: z.string(), reason: z.string() });
  const primary = new ScriptedChatModel("primary/model", [
    { type: "error", error: new Error("primary invoke fail 1") },
    { type: "error", error: new Error("primary invoke fail 2") },
    { type: "error", error: new Error("primary tools fail 1") },
    { type: "error", error: new Error("primary tools fail 2") },
    { type: "error", error: new Error("primary structured fail 1") },
    { type: "error", error: new Error("primary structured fail 2") },
  ]);
  const reserve = new ScriptedChatModel("fallback/model", [
    { type: "message", content: "reserve invoke ok" },
    { type: "message", content: "reserve tools ok" },
    {
      type: "structured",
      value: { route: "react", reason: "Atendido pelo reserva." },
      inputTokens: 19,
    },
  ]);
  const model = createModel(validEnv, {
    maxPrimaryAttempts: 2,
    maxFallbackAttempts: 2,
    clientFactory: (name) => (name === "primary/model" ? primary : reserve),
  });

  const invokeResult = await model.invoke([["user", "hello"]]);
  assert.equal(invokeResult.content, "reserve invoke ok");

  assert.equal(typeof model.bindTools, "function");
  const bound = model.bindTools!([
    {
      type: "function",
      function: { name: "list_alerts", description: "Lists alerts", parameters: {} },
    },
  ]);
  const toolsResult = await bound.invoke([["user", "tools"]]);
  assert.equal(toolsResult.content, "reserve tools ok");
  assert.deepEqual(primary.boundToolNames, [["list_alerts"]]);
  assert.deepEqual(reserve.boundToolNames, [["list_alerts"]]);

  const structuredResult = await model
    .withStructuredOutput(routeSchema, { includeRaw: true })
    .invoke([["user", "route"]]);
  assert.deepEqual(structuredResult.parsed, {
    route: "react",
    reason: "Atendido pelo reserva.",
  });
  assert.equal(primary.calls, 6);
  assert.equal(reserve.calls, 3);
});

test("model factory throws ModelUnavailableError when both primary and reserve fail, unless aborted", async () => {
  const primary = new ScriptedChatModel("primary/model", [
    { type: "error", error: new Error("primary 503 sk-secret-key") },
  ]);
  const reserve = new ScriptedChatModel("fallback/model", [
    { type: "error", error: new Error("reserve 503 sk-secret-key") },
  ]);
  const model = createModel(validEnv, {
    maxPrimaryAttempts: 1,
    maxFallbackAttempts: 1,
    clientFactory: (name) => (name === "primary/model" ? primary : reserve),
  });

  await assert.rejects(
    model.invoke([["user", "hello"]]),
    (error: unknown) =>
      error instanceof ModelUnavailableError &&
      error.code === "MODEL_UNAVAILABLE" &&
      !/sk-secret-key/.test(error.message),
  );
  assert.equal(primary.calls, 1);
  assert.equal(reserve.calls, 1);

  const controller = new AbortController();
  const abortReason = new Error("deadline aborted");
  controller.abort(abortReason);
  const abortedModel = createModel(validEnv, {
    maxPrimaryAttempts: 1,
    maxFallbackAttempts: 1,
    clientFactory: (name) =>
      new ScriptedChatModel(name, [
        { type: "error", error: new Error("aborted call") },
      ]),
  });

  await assert.rejects(
    abortedModel.invoke([["user", "hello"]], { signal: controller.signal }),
    (error: unknown) => !(error instanceof ModelUnavailableError),
  );
});
