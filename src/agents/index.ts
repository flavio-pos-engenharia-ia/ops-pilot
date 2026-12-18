import { withReflection } from "./reflection.js";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createPlanAndExecuteStrategy } from "./plan-and-execute.js";
import { createReactStrategy } from "./react.js";
import type { ReasoningStrategy } from "./types.js";

export interface StrategyRegistryDependencies {
  tools: readonly StructuredToolInterface[];
  modelFactory: () => BaseChatModel;
}

export function createStrategyRegistry({
  tools,
  modelFactory,
}: StrategyRegistryDependencies): ReadonlyMap<string, ReasoningStrategy> {
  const react = createReactStrategy({ tools, modelFactory });
  const planAndExecute = createPlanAndExecuteStrategy({ tools, modelFactory });

  return new Map([
    [react.name, react],
    [planAndExecute.name, planAndExecute],
    ["reflect:react", withReflection(react, { modelFactory })],
  ]);
}
