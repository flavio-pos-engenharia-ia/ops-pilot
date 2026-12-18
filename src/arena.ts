import { pathToFileURL } from "node:url";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createStrategyRegistry } from "./agents/index.js";
import { createModel } from "./agents/model.js";
import { withReflection } from "./agents/reflection.js";
import { createRuntimeOpsTools } from "./agents/tools.js";
import type { ReasoningStrategy } from "./agents/types.js";
import { runArena } from "./controllers/arena-controller.js";

export interface ArenaStrategyDependencies {
  tools: readonly StructuredToolInterface[];
  modelFactory: () => BaseChatModel;
}

export function createArenaStrategies({
  tools,
  modelFactory,
}: ArenaStrategyDependencies): ReasoningStrategy[] {
  const baseStrategies = [
    ...createStrategyRegistry({ modelFactory, tools }).values(),
  ].filter(strategy => !strategy.name.startsWith("reflect:"));

  return [
    ...baseStrategies,
    ...baseStrategies.map((strategy) =>
      withReflection(strategy, { modelFactory }),
    ),
  ];
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unexpected error";
  return message
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\bsk-(?:or-v1-)?[a-zA-Z0-9_-]{12,}\b/g, "[redacted]");
}

async function main(): Promise<void> {
  let runtime: ReturnType<typeof createRuntimeOpsTools> | undefined;

  try {
    runtime = createRuntimeOpsTools();
    const strategies = createArenaStrategies({
      modelFactory: createModel,
      tools: runtime.tools,
    });

    console.log(await runArena(process.argv.slice(2), strategies));
  } catch (error) {
    console.error(`Arena failed: ${safeErrorMessage(error)}`);
    process.exitCode = 1;
  } finally {
    if (runtime) {
      try {
        await runtime.close();
      } catch (error) {
        console.error(`Arena cleanup failed: ${safeErrorMessage(error)}`);
        process.exitCode = 1;
      }
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  void main();
}
