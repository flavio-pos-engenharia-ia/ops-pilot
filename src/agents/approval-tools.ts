import { AsyncLocalStorage } from "node:async_hooks";
import { tool, type StructuredToolInterface } from "@langchain/core/tools";
import type { MutatingOpsToolName } from "../store/approval-store.js";

export interface InterceptedMutation {
  tool: MutatingOpsToolName;
  args: Record<string, unknown>;
  summary: string;
}

interface ApprovalGateContext {
  requireApproval: boolean;
  intercepted: InterceptedMutation | null;
}

const approvalGateStorage = new AsyncLocalStorage<ApprovalGateContext>();

const MUTATING_TOOL_NAMES = new Set<MutatingOpsToolName>([
  "open_incident",
  "resolve_incident",
]);

function isMutatingOpsToolName(name: string): name is MutatingOpsToolName {
  return MUTATING_TOOL_NAMES.has(name as MutatingOpsToolName);
}

export function buildMutationSummary(
  toolName: MutatingOpsToolName,
  args: Record<string, unknown>,
): string {
  if (toolName === "open_incident") {
    const severity = String(args.severity ?? "sev").toUpperCase();
    const service = String(args.service ?? "serviço");
    const title = String(args.title ?? "Incidente operacional");
    return `Abrir incidente ${severity} no serviço '${service}': ${title}`;
  }

  const incidentId = args.id ?? "?";
  return `Resolver incidente #${String(incidentId)}`;
}

export async function runWithApprovalGate<T>(
  requireApproval: boolean,
  fn: () => Promise<T>,
): Promise<{ result: T; intercepted: InterceptedMutation | null }> {
  const context: ApprovalGateContext = {
    requireApproval,
    intercepted: null,
  };

  const result = await approvalGateStorage.run(context, fn);
  return {
    result,
    intercepted: context.intercepted,
  };
}

export function wrapToolsWithApprovalGate<T extends readonly StructuredToolInterface[]>(
  tools: T,
): StructuredToolInterface[] {
  return tools.map((originalTool) => {
    if (!isMutatingOpsToolName(originalTool.name)) {
      return originalTool;
    }

    const toolName = originalTool.name;
    return tool(
      async (rawArgs: unknown) => {
        const gate = approvalGateStorage.getStore();
        const argsObject =
          typeof rawArgs === "object" && rawArgs !== null && !Array.isArray(rawArgs)
            ? (rawArgs as Record<string, unknown>)
            : {};

        if (gate?.requireApproval) {
          const summary = buildMutationSummary(toolName, argsObject);
          if (!gate.intercepted) {
            gate.intercepted = {
              tool: toolName,
              args: structuredClone(argsObject),
              summary,
            };
          }
          return JSON.stringify({
            pendingApproval: true,
            tool: toolName,
            summary,
            message:
              "Operação retida para aprovação humana na War Room (HTTP 202). Confirme ao operador que a ação aguarda aprovação.",
          });
        }

        return originalTool.invoke(rawArgs);
      },
      {
        name: originalTool.name,
        description: originalTool.description,
        schema: originalTool.schema,
      },
    );
  });
}
