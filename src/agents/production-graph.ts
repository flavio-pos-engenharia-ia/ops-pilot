import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { z } from "zod";
import { buildContext, type BuildContext, type BuildInput } from "../context/context-builder.js";
import { inputTokensFromMessage, sumReportedInputTokens } from "../context/tokens.js";
import { withReflection } from "./reflection.js";
import { createModel, runWithModelNode } from "./model.js";
import { routeName, type ReasoningStrategy, type Route, type RouteSource,
  type StrategyExecutionContext, type StrategyMetrics, type StrategyResult, type TraceEventDraft,
} from "./types.js";

const routeSchema = z.object({
  route: routeName,
  reason: z.string().trim().min(1).describe("Uma frase justificando a escolha"),
});

const SYSTEM_PROMPT = `Escolha uma estratégia para o pedido. Não responda ao pedido.
Rota | Critério
react | Consulta direta ou uso interativo de ferramentas para obter fatos atuais.
plan-and-execute | Várias etapas dependentes com plano explícito e síntese final.
reflect:react | Diagnóstico ou recomendação que exige revisar a resposta contra o pedido e as observações.
Justifique em uma frase operacional, sem expor raciocínio interno.`;

function createAutomaticRouter(modelFactory: () => BaseChatModel = createModel) {
  return async function automaticRouter(message: string) {
    const { raw, parsed } = await modelFactory()
      .withStructuredOutput(routeSchema, { includeRaw: true })
      .invoke([["system", SYSTEM_PROMPT], ["user", message]]);
    return { parsed, promptTokens: inputTokensFromMessage(raw) };
  };
}

export interface GraphDependencies {
  strategies: ReadonlyMap<string, ReasoningStrategy>;
  modelFactory?: () => BaseChatModel;
  router?: (message: string) => Promise<{ parsed: unknown; promptTokens: number | null }>;
  reflectionFactory?: (strategy: ReasoningStrategy) => ReasoningStrategy;
}

interface GraphRequest extends BuildInput {
  strategy?: string;
  reflect?: boolean;
  strategyContext?: StrategyExecutionContext;
}

const GraphState = Annotation.Root({
  request: Annotation<GraphRequest>(),
  started: Annotation<number>(),
  prepared: Annotation<BuildContext>(),
  route: Annotation<Route>(),
  routeSource: Annotation<RouteSource>(),
  reason: Annotation<string>(),
  routerTokens: Annotation<number | null>(),
  result: Annotation<StrategyResult>(),
  answer: Annotation<string>(),
  metrics: Annotation<StrategyMetrics>(),
  trace: Annotation<TraceEventDraft[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
});
type State = typeof GraphState.State;

function contextNode({ request }: State): Partial<State> {
  const started = performance.now();
  const prepared = buildContext(request);
  return {
    started, prepared,
    trace: [{ node: "context", type: "context", contextBreakdown: prepared.contextBreakdown }],
  };
}

function responseNode({ result, started, routerTokens, routeSource }: State): Partial<State> {
  const automatic = routeSource === "automatic";
  return {
    answer: result.answer,
    trace: [{ node: "response", type: "answer", content: result.answer }],
    metrics: {
      latencyMs: Math.round(performance.now() - started),
      llmCalls: result.metrics.llmCalls + Number(automatic),
      promptTokens: automatic
        ? sumReportedInputTokens([routerTokens, result.metrics.promptTokens])
        : result.metrics.promptTokens,
      ...(result.metrics.modelUsed !== undefined
        ? { modelUsed: result.metrics.modelUsed }
        : {}),
    },
  };
}

export function createProductionGraph({
  strategies,
  modelFactory = createModel,
  router = createAutomaticRouter(modelFactory),
  reflectionFactory = withReflection,
}: GraphDependencies) {
  async function routerNode({ request }: State): Promise<Partial<State>> {
    const { value: output, fallbackEvents } = request.strategy === undefined
      ? await runWithModelNode("router", () => router(request.message))
      : {
          value: {
            parsed: { route: request.strategy, reason: "Estratégia explicitamente solicitada pelo cliente." },
            promptTokens: null,
          },
          fallbackEvents: [],
        };
    const { route, reason } = routeSchema.parse(output.parsed);
    const source = request.strategy === undefined ? "automatic" : "override";
    return {
      route, reason, routeSource: source, routerTokens: output.promptTokens,
      trace: [...fallbackEvents, { node: "router", type: "route", route, reason, source }],
    };
  }

  async function strategyNode({ request, prepared, route }: State): Promise<Partial<State>> {
    const strategy = strategies.get(route);
    if (!strategy) throw new Error(`Missing registered strategy: ${route}`);
    const selected = request.reflect && route !== "reflect:react"
      ? reflectionFactory(strategy) : strategy;
    const result = await selected.run(
      { question: prepared.question, maxIterations: 8 },
      request.strategyContext,
    );
    // The response node owns the final answer; retain earlier reflection attempts.
    const last = result.trace.at(-1);
    const events = last?.type === "answer" && last.content === result.answer
      ? result.trace.slice(0, -1) : result.trace;
    return {
      result,
      trace: events.map(({ sequence, ...event }) => ({ ...event, node: route })),
    };
  }

  // LangGraph reserves ":" in node IDs; keep the public route in state and trace.
  return new StateGraph(GraphState)
    .addNode("context", contextNode)
    .addNode("router", routerNode)
    .addNode("react", strategyNode)
    .addNode("plan-and-execute", strategyNode)
    .addNode("reflect", strategyNode)
    .addNode("response", responseNode)
    .addEdge(START, "context")
    .addEdge("context", "router")
    .addConditionalEdges("router", state => state.route, {
      react: "react", "plan-and-execute": "plan-and-execute", "reflect:react": "reflect",
    })
    .addEdge("react", "response")
    .addEdge("plan-and-execute", "response")
    .addEdge("reflect", "response")
    .addEdge("response", END)
    .compile();
}
