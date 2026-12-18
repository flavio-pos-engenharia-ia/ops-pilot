import { z } from "zod";
import { formatTrace } from "../agents/trace.js";
import type {
  ReasoningStrategy,
  StrategyInput,
  StrategyResult,
} from "../agents/types.js";

const strategyNameSchema = z.enum([
  "react",
  "plan-and-execute",
  "reflect:react",
  "reflect:plan-and-execute",
]);
const arenaOptionsSchema = z.object({
  question: z.string().trim().min(1),
  strategies: z.array(strategyNameSchema).min(1),
  maxIterations: z.number().int().positive(),
});

interface ArenaOptions {
  question: string;
  strategies: Array<
    "react" | "plan-and-execute" | "reflect:react" | "reflect:plan-and-execute"
  >;
  maxIterations: number;
}

function optionValue(
  args: readonly string[],
  index: number,
  option: string,
): { value: string; nextIndex: number } {
  const value = args[index + 1];

  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${option}`);
  }

  return { value, nextIndex: index + 1 };
}

function parseArenaArgs(args: readonly string[]): ArenaOptions {
  let strategies: string[] = ["react", "plan-and-execute"];
  let maxIterations = 8;
  const positional: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];

    if (argument === "--") {
      positional.push(...args.slice(index + 1));
      break;
    }

    if (argument === "--strategies") {
      const option = optionValue(args, index, argument);
      strategies = option.value.split(",").map((name) => name.trim());
      index = option.nextIndex;
    } else if (argument.startsWith("--strategies=")) {
      strategies = argument
        .slice("--strategies=".length)
        .split(",")
        .map((name) => name.trim());
    } else if (argument === "--max-iterations") {
      const option = optionValue(args, index, argument);
      maxIterations = Number(option.value);
      index = option.nextIndex;
    } else if (argument.startsWith("--max-iterations=")) {
      maxIterations = Number(argument.slice("--max-iterations=".length));
    } else if (argument.startsWith("--")) {
      throw new Error(`Unknown arena option '${argument}'`);
    } else {
      positional.push(argument);
    }
  }

  if (positional.length !== 1) {
    throw new Error("Provide exactly one request as a positional argument");
  }

  const parsed = arenaOptionsSchema.safeParse({
    question: positional[0],
    strategies,
    maxIterations,
  });

  if (!parsed.success) {
    const reasons = parsed.error.issues.map((issue) => {
      const path = issue.path.join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    });
    throw new Error(reasons.join("; "));
  }

  if (new Set(parsed.data.strategies).size !== parsed.data.strategies.length) {
    throw new Error("Strategy names must not be repeated");
  }

  return parsed.data;
}

function formatResult(
  strategy: ReasoningStrategy,
  result: StrategyResult,
): string {
  const trace = formatTrace(result.trace) || "(sem eventos)";

  return [
    `========== Estratégia: ${strategy.name} ==========`,
    "TRACE",
    "-----------------------------------------------",
    trace,
    "-----------------------------------------------",
    "MÉTRICAS",
    `Chamadas de LLM: ${result.metrics.llmCalls}`,
    `Latência: ${result.metrics.latencyMs.toFixed(2)} ms`,
    "===============================================",
  ].join("\n");
}

export async function runArena(
  args: readonly string[],
  strategies: readonly ReasoningStrategy[],
): Promise<string> {
  const options = parseArenaArgs(args);
  const strategyByName = new Map(
    strategies.map((strategy) => [strategy.name, strategy]),
  );
  const selectedStrategies = options.strategies.map((name) => {
    const strategy = strategyByName.get(name);

    if (!strategy) {
      throw new Error(`Strategy '${name}' is not available`);
    }

    return strategy;
  });
  const input: StrategyInput = {
    question: options.question,
    maxIterations: options.maxIterations,
  };
  const results: string[] = [];

  for (const strategy of selectedStrategies) {
    results.push(formatResult(strategy, await strategy.run(input)));
  }

  return results.join("\n\n");
}
