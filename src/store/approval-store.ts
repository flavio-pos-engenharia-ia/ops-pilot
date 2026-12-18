import { z } from "zod";
import { routeName, type Route, type TraceEvent } from "../agents/types.js";
import {
  persistedRequestMetricsSchema,
  traceEventSchema,
  type PersistedRequestMetrics,
} from "./request-trace-store.js";

const nonEmptyTrimmedString = z.string().trim().min(1);

export const mutatingOpsToolNameSchema = z.enum([
  "open_incident",
  "resolve_incident",
]);
export type MutatingOpsToolName = z.infer<typeof mutatingOpsToolNameSchema>;

export const approvalStatusSchema = z.enum(["pending", "approved", "denied"]);
export type ApprovalStatus = z.infer<typeof approvalStatusSchema>;

export const pendingApprovalRecordSchema = z.object({
  approvalId: nonEmptyTrimmedString,
  requestId: nonEmptyTrimmedString,
  conversationId: nonEmptyTrimmedString,
  userId: nonEmptyTrimmedString,
  route: routeName,
  tool: mutatingOpsToolNameSchema,
  args: z.record(z.string(), z.unknown()),
  summary: nonEmptyTrimmedString,
  status: approvalStatusSchema,
  traceBeforeApproval: z.array(traceEventSchema),
  metricsBeforeApproval: persistedRequestMetricsSchema,
  createdAt: nonEmptyTrimmedString,
  decidedAt: nonEmptyTrimmedString.nullable(),
});

export interface PendingApprovalRecord {
  approvalId: string;
  requestId: string;
  conversationId: string;
  userId: string;
  route: Route;
  tool: MutatingOpsToolName;
  args: Record<string, unknown>;
  summary: string;
  status: ApprovalStatus;
  traceBeforeApproval: TraceEvent[];
  metricsBeforeApproval: PersistedRequestMetrics;
  createdAt: string;
  decidedAt: string | null;
}

export interface ApprovalStore {
  save(record: PendingApprovalRecord): Promise<void>;
  getById(approvalId: string): Promise<PendingApprovalRecord | null>;
  resolve(
    approvalId: string,
    status: "approved" | "denied",
    decidedAt: string,
  ): Promise<boolean>;
}

export class MemoryApprovalStore implements ApprovalStore {
  private readonly records = new Map<string, PendingApprovalRecord>();

  async save(record: PendingApprovalRecord): Promise<void> {
    const validated = pendingApprovalRecordSchema.parse(record);
    if (this.records.has(validated.approvalId)) {
      throw new Error(`Duplicate approval ID '${validated.approvalId}'`);
    }
    this.records.set(validated.approvalId, structuredClone(validated));
  }

  async getById(approvalId: string): Promise<PendingApprovalRecord | null> {
    const found = this.records.get(approvalId);
    return found ? structuredClone(found) : null;
  }

  async resolve(
    approvalId: string,
    status: "approved" | "denied",
    decidedAt: string,
  ): Promise<boolean> {
    const current = this.records.get(approvalId);
    if (!current || current.status !== "pending") {
      return false;
    }
    const updated = pendingApprovalRecordSchema.parse({
      ...current,
      status,
      decidedAt,
    });
    this.records.set(approvalId, structuredClone(updated));
    return true;
  }
}
