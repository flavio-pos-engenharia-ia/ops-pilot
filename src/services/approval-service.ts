import { performance } from "node:perf_hooks";
import { z } from "zod";
import { sequenceTraceEvents } from "../agents/trace.js";
import type { TraceEvent } from "../agents/types.js";
import { createTraceLogger, type TraceLogger } from "../obs/logger.js";
import type { ApprovalStore, MutatingOpsToolName } from "../store/approval-store.js";
import type { ConversationStore } from "../store/conversation-store.js";
import {
  MemoryRequestTraceStore,
  type PersistedRequestMetrics,
  type RequestTraceStore,
} from "../store/request-trace-store.js";
import {
  ApprovalAlreadyResolvedError,
  ApprovalNotFoundError,
  RequestTracePersistenceError,
} from "./domain-errors.js";
import type { IncidentService } from "./incident-service.js";

const openIncidentArgsSchema = z.object({
  title: z.string().trim().min(1),
  service: z.string().trim().min(1),
  severity: z.string().trim().min(1),
});

const resolveIncidentArgsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export type ApprovalMutationExecutor = (
  tool: MutatingOpsToolName,
  args: Record<string, unknown>,
) => Promise<{ resultJson: string; humanAnswer: string }>;

export function createIncidentMutationExecutor(
  incidents: IncidentService,
): ApprovalMutationExecutor {
  return async (tool, args) => {
    if (tool === "open_incident") {
      const parsed = openIncidentArgsSchema.parse(args);
      const created = await incidents.openIncident(parsed);
      return {
        resultJson: JSON.stringify(created),
        humanAnswer: `Ação aprovada e executada: incidente #${created.id} (${created.severity}) aberto para '${parsed.service}' — "${created.title}".`,
      };
    }

    const parsed = resolveIncidentArgsSchema.parse(args);
    const resolved = await incidents.resolveIncident(parsed.id);
    return {
      resultJson: JSON.stringify(resolved),
      humanAnswer: `Ação aprovada e executada: incidente #${resolved.id} marcado como resolvido.`,
    };
  };
}

export interface ApprovalDecisionInput {
  approvalId: string;
  userId: string;
  decision: "approve" | "deny";
}

export interface ApprovalDecisionResult {
  status: "approved" | "denied";
  approvalId: string;
  requestId: string;
  conversationId: string;
  answer: string;
  metrics: PersistedRequestMetrics;
  trace: TraceEvent[];
}

export interface ApprovalServiceDependencies {
  approvals: ApprovalStore;
  conversations: ConversationStore;
  requests?: RequestTraceStore;
  logger?: TraceLogger;
  executeMutation?: ApprovalMutationExecutor;
  now?: () => Date;
}

export class ApprovalService {
  private readonly requests: RequestTraceStore;
  private readonly logger: TraceLogger;
  private readonly now: () => Date;
  private readonly executeMutation: ApprovalMutationExecutor;

  constructor(private readonly dependencies: ApprovalServiceDependencies) {
    this.requests = dependencies.requests ?? new MemoryRequestTraceStore();
    this.logger = dependencies.logger ?? createTraceLogger();
    this.now = dependencies.now ?? (() => new Date());
    this.executeMutation =
      dependencies.executeMutation ??
      (async (tool, args) => ({
        resultJson: JSON.stringify({ executed: true, tool, args }),
        humanAnswer: `Ação aprovada e confirmada: ${tool}.`,
      }));
  }

  async decide(input: ApprovalDecisionInput): Promise<ApprovalDecisionResult> {
    const started = performance.now();
    const record = await this.dependencies.approvals.getById(input.approvalId);

    if (!record) {
      throw new ApprovalNotFoundError(input.approvalId);
    }

    if (record.status !== "pending") {
      throw new ApprovalAlreadyResolvedError(input.approvalId);
    }

    const decidedIso = this.now().toISOString();
    const targetStatus = input.decision === "approve" ? "approved" : "denied";
    const resolved = await this.dependencies.approvals.resolve(
      input.approvalId,
      targetStatus,
      decidedIso,
    );

    if (!resolved) {
      throw new ApprovalAlreadyResolvedError(input.approvalId);
    }

    let observationResult: string;
    let answer: string;

    if (targetStatus === "approved") {
      const outcome = await this.executeMutation(record.tool, record.args);
      observationResult = outcome.resultJson;
      answer = outcome.humanAnswer;
    } else {
      observationResult = JSON.stringify({
        approved: false,
        decidedBy: input.userId,
        tool: record.tool,
      });
      answer = `Ação negada pelo plantonista (${record.summary}). Nenhuma alteração foi aplicada.`;
    }

    const priorDrafts = record.traceBeforeApproval
      .filter(
        (event) =>
          !(
            event.type === "observation" &&
            event.observation.result.includes('"pendingApproval":true')
          ) && event.type !== "answer",
      )
      .map(({ sequence: _sequence, ...draft }) => draft);

    const finalTrace = sequenceTraceEvents([
      ...priorDrafts,
      {
        node: record.route,
        type: "observation",
        observation: {
          tool: record.tool,
          result: observationResult,
        },
      },
      {
        node: "response",
        type: "answer",
        content: answer,
      },
    ]);

    const decisionLatency = Math.max(0, Math.round(performance.now() - started));
    const finalMetrics: PersistedRequestMetrics = {
      ...record.metricsBeforeApproval,
      latencyMs: record.metricsBeforeApproval.latencyMs + decisionLatency,
    };

    try {
      await this.requests.save({
        requestId: record.requestId,
        conversationId: record.conversationId,
        userId: record.userId,
        route: record.route,
        status: "ok",
        createdAt: decidedIso,
        metrics: finalMetrics,
        trace: finalTrace,
      });
    } catch (error) {
      throw new RequestTracePersistenceError(error);
    }

    await this.dependencies.conversations.append(
      record.conversationId,
      "assistant",
      answer,
    );

    this.logger.logTrace(
      { requestId: record.requestId, conversationId: record.conversationId },
      finalTrace,
    );

    return {
      status: targetStatus,
      approvalId: record.approvalId,
      requestId: record.requestId,
      conversationId: record.conversationId,
      answer,
      metrics: finalMetrics,
      trace: finalTrace,
    };
  }
}
