import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import {
  inputTokensFromMessage,
  sumReportedInputTokens,
} from "../context/tokens.js";
import { createModel, runWithModelNode } from "./model.js";
import { sequenceTraceEvents } from "./trace.js";
import {
  parseStrategyInput,
  type ReasoningStrategy,
  type StrategyExecutionContext,
  type TraceEventDraft,
} from "./types.js";

const MAX_PLAN_STEPS = 8;
const PLANNER_PROMPT =
  "Crie passos curtos, ordenados e executáveis com as ferramentas disponíveis. Não inclua explicações.";
const EXECUTOR_PROMPT =
  "Execute somente o próximo passo do plano usando as ferramentas disponíveis. Inclua no resultado os fatos observados; não invente dados.";
const REPLANNER_PROMPT =
  "Analise a solicitação, o plano restante e os passos concluídos. Decida se deve ajustar o plano, continuar com ele ou encerrar. Nunca repita trabalho concluído.";

const planSchema = z.object({
  steps: z
    .array(z.string().trim().min(1))
    .describe("passos curtos, ordenados, executáveis com as ferramentas disponíveis"),
});

const replanSchema = z
  .object({
    decision: z.enum(["adjust", "continue", "finish"]),
    steps: z.array(z.string().trim().min(1)),
    critique: z.string().trim().min(1),
    answer: z.string().trim().optional(),
  })
  .superRefine((result, context) => {
    if (result.decision === "finish" && !result.answer) {
      context.addIssue({
        code: "custom",
        path: ["answer"],
        message: "A resposta final é obrigatória ao encerrar o plano",
      });
    }

    if (result.decision !== "finish" && result.steps.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["steps"],
        message: "Um plano ativo precisa conter ao menos um passo",
      });
    }
  });

export type ReplanDecision = "adjust" | "continue" | "finish";
export type CompletedPlanStep = [step: string, result: string];

export interface PlanExecutionAction {
  tool: string;
  args: Record<string, unknown>;
  result: string;
}

export interface PlanExecutionContext {
  input: string;
  step: string;
  done: CompletedPlanStep[];
}

export interface ReplanContext {
  input: string;
  plan: string[];
  done: CompletedPlanStep[];
}

export interface PlanAndExecuteOperations {
  plan(
    input: string,
  ): Promise<{ steps: string[]; inputTokens?: number | null }>;
  execute(context: PlanExecutionContext): Promise<{
    actions: PlanExecutionAction[];
    result: string;
    inputTokens?: number | null;
  }>;
  replan(context: ReplanContext): Promise<{
    decision: ReplanDecision;
    steps: string[];
    critique: string;
    answer?: string;
    inputTokens?: number | null;
  }>;
}

type PlanAndExecuteDependencies =
  | {
      operations: PlanAndExecuteOperations;
      enableReplanner?: boolean;
    }
  | {
      modelFactory?: () => BaseChatModel;
      tools: readonly StructuredToolInterface[];
      enableReplanner?: boolean;
    };

const PEState = Annotation.Root({
  input: Annotation<string>(),
  plan: Annotation<string>(),
  done: Annotation<CompletedPlanStep[]>({
    value: (current, update) => current.concat(update),
    default: () => [],
  }),
  answer: Annotation<string>(),
  decision: Annotation<ReplanDecision>(),
  llmCalls: Annotation<number>(),
  inputTokenUsage: Annotation<(number | null)[]>({
    value: (current, update) => current.concat(update),
    default: () => [],
  }),
  trace: Annotation<TraceEventDraft[]>({
    value: (current, update) => current.concat(update),
    default: () => [],
  }),
});

type PEStateType = typeof PEState.State;

function iterationLimitMessage(limit: number): string {
  const noun = limit === 1 ? "passo" : "passos";
  return `Execução encerrada ao atingir o teto de ${limit} ${noun}.`;
}

function decodePlan(serialized: string): string[] {
  let value: unknown;

  try {
    value = JSON.parse(serialized);
  } catch (error) {
    throw new Error("O plano armazenado não é um JSON válido", { cause: error });
  }

  return planSchema.parse({ steps: value }).steps;
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .flatMap((part) =>
      typeof part === "object" &&
      part !== null &&
      "text" in part &&
      typeof part.text === "string"
        ? [part.text]
        : [],
    )
    .join("");
}

function serializableResult(result: unknown): string {
  if (typeof result === "string") {
    return result;
  }

  const serialized = JSON.stringify(result);
  if (serialized === undefined) {
    throw new Error("A ferramenta retornou um resultado não serializável");
  }

  return serialized;
}

function createLlmOperations(
  model: BaseChatModel,
  tools: readonly StructuredToolInterface[],
): PlanAndExecuteOperations {
  return {
    async plan(input) {
      const structuredModel = model.withStructuredOutput(planSchema, {
        includeRaw: true,
      });
      const output = await structuredModel.invoke([
        new SystemMessage(PLANNER_PROMPT),
        new HumanMessage(input),
      ]);
      const parsed = "parsed" in output ? output.parsed : output;
      const raw = "raw" in output ? output.raw : null;
      return {
        ...planSchema.parse(parsed),
        inputTokens: inputTokensFromMessage(raw),
      };
    },
    async execute(context) {
      if (!model.bindTools) {
        throw new Error("O modelo configurado não oferece suporte a tools");
      }

      const executor = model.bindTools([...tools]);
      const response = await executor.invoke([
        new SystemMessage(EXECUTOR_PROMPT),
        new HumanMessage(
          JSON.stringify({
            input: context.input,
            step: context.step,
            done: context.done,
          }),
        ),
      ]);

      if (!(response instanceof AIMessage)) {
        throw new Error("O executor retornou uma resposta inválida do modelo");
      }

      const actions: PlanExecutionAction[] = [];

      for (const call of response.tool_calls ?? []) {
        const selectedTool = tools.find(({ name }) => name === call.name);

        if (!selectedTool) {
          throw new Error(`O executor solicitou uma tool desconhecida: '${call.name}'`);
        }

        actions.push({
          tool: call.name,
          args: call.args,
          result: serializableResult(await selectedTool.invoke(call.args)),
        });
      }

      const result =
        actions.length > 0
          ? actions.map(({ tool, result: value }) => `${tool}: ${value}`).join("\n")
          : textFromContent(response.content).trim();

      if (!result) {
        throw new Error("O executor não retornou resultado nem chamou uma tool");
      }

      return {
        actions,
        result,
        inputTokens: inputTokensFromMessage(response),
      };
    },
    async replan(context) {
      const structuredModel = model.withStructuredOutput(replanSchema, {
        includeRaw: true,
      });
      const output = await structuredModel.invoke([
        new SystemMessage(REPLANNER_PROMPT),
        new HumanMessage(JSON.stringify(context)),
      ]);
      const parsed = "parsed" in output ? output.parsed : output;
      const raw = "raw" in output ? output.raw : null;
      return {
        ...replanSchema.parse(parsed),
        inputTokens: inputTokensFromMessage(raw),
      };
    },
  };
}

function createPlanGraph(
  operations: PlanAndExecuteOperations,
  maxSteps: number,
  enableReplanner: boolean,
) {
  const planner = async (state: PEStateType) => {
    const { value: planResult, fallbackEvents } = await runWithModelNode(
      "plan-and-execute",
      () => operations.plan(state.input),
    );
    const planned = planSchema.parse(planResult);
    const steps = planned.steps.slice(0, maxSteps);
    const trace: TraceEventDraft[] = [
      ...fallbackEvents,
      { node: "plan-and-execute", type: "plan", steps },
    ];

    if (planned.steps.length > steps.length) {
      trace.push({
        node: "plan-and-execute", type: "critique",
        content: `O plano foi limitado ao teto de ${maxSteps} passos.`,
      });
    }

    if (steps.length === 0) {
      const answer = "O plano não contém passos; nenhuma ação foi executada.";
      trace.push({ node: "plan-and-execute", type: "answer", content: answer });
      return {
        plan: JSON.stringify([]),
        answer,
        decision: "finish" as const,
        llmCalls: state.llmCalls + 1,
        inputTokenUsage: [planResult.inputTokens ?? null],
        trace,
      };
    }

    return {
      plan: JSON.stringify(steps),
      llmCalls: state.llmCalls + 1,
      inputTokenUsage: [planResult.inputTokens ?? null],
      trace,
    };
  };

  const executor = async (state: PEStateType) => {
    const [step, ...remainingSteps] = decodePlan(state.plan);

    if (!step) {
      throw new Error("O executor recebeu um plano sem passos");
    }

    const { value: execution, fallbackEvents } = await runWithModelNode(
      "plan-and-execute",
      () =>
        operations.execute({
          input: state.input,
          step,
          done: state.done,
        }),
    );
    const result = execution.result.trim();

    if (!result) {
      throw new Error(`O executor não produziu resultado para o passo '${step}'`);
    }

    const trace: TraceEventDraft[] = [...fallbackEvents];
    for (const action of execution.actions) {
      trace.push({
        node: "plan-and-execute", type: "action",
        action: { tool: action.tool, args: action.args },
      });
      trace.push({
        node: "plan-and-execute", type: "observation",
        observation: { tool: action.tool, result: action.result },
      });
    }

    if (execution.actions.length === 0) {
      trace.push({
        node: "plan-and-execute", type: "observation",
        observation: { tool: "executor", result },
      });
    }

    return {
      plan: JSON.stringify(remainingSteps),
      answer:
        !enableReplanner && remainingSteps.length === 0 ? result : "",
      done: [[step, result] as CompletedPlanStep],
      llmCalls: state.llmCalls + 1,
      inputTokenUsage: [execution.inputTokens ?? null],
      trace:
        !enableReplanner && remainingSteps.length === 0
          ? [...trace, { node: "plan-and-execute", type: "answer", content: result }]
          : trace,
    };
  };

  const replanner = async (state: PEStateType) => {
    const remainingPlan = decodePlan(state.plan);
    const { value: replanResult, fallbackEvents } = await runWithModelNode(
      "plan-and-execute",
      () =>
        operations.replan({
          input: state.input,
          plan: remainingPlan,
          done: state.done,
        }),
    );
    const replanned = replanSchema.parse(replanResult);
    const steps =
      replanned.decision === "finish"
        ? []
        : replanned.steps.slice(0, Math.max(0, maxSteps - state.done.length));
    const reachedLimit =
      state.done.length >= maxSteps && replanned.decision !== "finish";
    const decision: ReplanDecision =
      reachedLimit || replanned.decision === "finish" ? "finish" : replanned.decision;
    const answer =
      reachedLimit
        ? iterationLimitMessage(maxSteps)
        : decision === "finish"
          ? replanned.answer
          : "";
    const trace: TraceEventDraft[] = [
      ...fallbackEvents,
      { node: "plan-and-execute", type: "critique", content: replanned.critique },
      { node: "plan-and-execute", type: "plan", steps },
    ];

    if (answer) {
      trace.push({ node: "plan-and-execute", type: "answer", content: answer });
    }

    return {
      plan: JSON.stringify(steps),
      decision,
      answer,
      llmCalls: state.llmCalls + 1,
      inputTokenUsage: [replanResult.inputTokens ?? null],
      trace,
    };
  };

  return new StateGraph(PEState)
    .addNode("planner", planner)
    .addNode("executor", executor)
    .addNode("replanner", replanner)
    .addEdge(START, "planner")
    .addConditionalEdges("planner", (state) =>
      decodePlan(state.plan).length === 0 ? END : "executor",
    )
    .addConditionalEdges("executor", (state) => {
      if (enableReplanner) {
        return "replanner";
      }
      return decodePlan(state.plan).length === 0 ? END : "executor";
    })
    .addConditionalEdges("replanner", (state) =>
      state.decision === "finish" ? END : "executor",
    )
    .compile();
}

export function createPlanAndExecuteStrategy(
  dependencies: PlanAndExecuteDependencies,
): ReasoningStrategy {
  return {
    name: "plan-and-execute",
    async run(
      unvalidatedInput,
      context?: StrategyExecutionContext,
    ) {
      const input = parseStrategyInput(unvalidatedInput);
      const started = performance.now();
      const maxSteps = Math.min(input.maxIterations, MAX_PLAN_STEPS);
      const enableReplanner = dependencies.enableReplanner ?? true;
      const operations =
        "operations" in dependencies
          ? dependencies.operations
          : createLlmOperations(
              dependencies.modelFactory?.() ?? createModel(),
              [...dependencies.tools, ...(context?.tools ?? [])],
            );
      const graph = createPlanGraph(operations, maxSteps, enableReplanner);
      const result = await graph.invoke(
        {
          input: input.question,
          plan: JSON.stringify([]),
          done: [],
          answer: "",
          decision: "continue",
          llmCalls: 0,
          inputTokenUsage: [],
          trace: [],
        },
        { recursionLimit: maxSteps * 3 + 5 },
      );

      if (!result.answer) {
        throw new Error("Plan-and-Execute encerrou sem produzir uma resposta");
      }

      return {
        answer: result.answer,
        trace: sequenceTraceEvents(result.trace),
        metrics: {
          llmCalls: result.llmCalls,
          latencyMs: Math.max(0, performance.now() - started),
          promptTokens: sumReportedInputTokens(result.inputTokenUsage),
        },
      };
    },
  };
}
