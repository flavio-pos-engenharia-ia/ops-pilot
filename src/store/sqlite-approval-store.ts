import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import {
  pendingApprovalRecordSchema,
  type ApprovalStore,
  type PendingApprovalRecord,
} from "./approval-store.js";

type SqlRow = Record<string, unknown>;

export class SqliteApprovalStore implements ApprovalStore {
  readonly _db: DatabaseSync;
  private readonly insertStatement: StatementSync;
  private readonly getByIdStatement: StatementSync;
  private readonly resolveStatement: StatementSync;

  constructor(path = process.env.OPSPILOT_DB ?? "./data/opspilot.db") {
    if (path !== ":memory:") {
      mkdirSync(dirname(resolve(path)), { recursive: true });
    }

    this._db = new DatabaseSync(path);
    this._db.exec("PRAGMA foreign_keys = ON");
    this._db.exec("PRAGMA busy_timeout = 5000");
    this._db.exec(`
      CREATE TABLE IF NOT EXISTS pending_approvals (
        approval_id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(approval_id)) > 0),
        request_id TEXT NOT NULL CHECK (length(trim(request_id)) > 0),
        conversation_id TEXT NOT NULL CHECK (length(trim(conversation_id)) > 0),
        user_id TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
        route TEXT NOT NULL CHECK (route IN ('react', 'plan-and-execute', 'reflect:react')),
        tool TEXT NOT NULL CHECK (tool IN ('open_incident', 'resolve_incident')),
        args_json TEXT NOT NULL CHECK (json_valid(args_json) = 1 AND json_type(args_json) = 'object'),
        summary TEXT NOT NULL CHECK (length(trim(summary)) > 0),
        status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied')),
        trace_json TEXT NOT NULL CHECK (json_valid(trace_json) = 1 AND json_type(trace_json) = 'array'),
        metrics_json TEXT NOT NULL CHECK (json_valid(metrics_json) = 1 AND json_type(metrics_json) = 'object'),
        created_at TEXT NOT NULL CHECK (length(trim(created_at)) > 0),
        decided_at TEXT CHECK (decided_at IS NULL OR length(trim(decided_at)) > 0)
      );
    `);

    this.insertStatement = this._db.prepare(`
      INSERT INTO pending_approvals (
        approval_id,
        request_id,
        conversation_id,
        user_id,
        route,
        tool,
        args_json,
        summary,
        status,
        trace_json,
        metrics_json,
        created_at,
        decided_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    this.getByIdStatement = this._db.prepare(`
      SELECT
        approval_id,
        request_id,
        conversation_id,
        user_id,
        route,
        tool,
        args_json,
        summary,
        status,
        trace_json,
        metrics_json,
        created_at,
        decided_at
      FROM pending_approvals
      WHERE approval_id = ?
    `);

    this.resolveStatement = this._db.prepare(`
      UPDATE pending_approvals
      SET status = ?, decided_at = ?
      WHERE approval_id = ? AND status = 'pending'
    `);
  }

  async save(record: PendingApprovalRecord): Promise<void> {
    const validated = pendingApprovalRecordSchema.parse(record);
    this.insertStatement.run(
      validated.approvalId,
      validated.requestId,
      validated.conversationId,
      validated.userId,
      validated.route,
      validated.tool,
      JSON.stringify(validated.args),
      validated.summary,
      validated.status,
      JSON.stringify(validated.traceBeforeApproval),
      JSON.stringify(validated.metricsBeforeApproval),
      validated.createdAt,
      validated.decidedAt,
    );
  }

  async getById(approvalId: string): Promise<PendingApprovalRecord | null> {
    const row = this.getByIdStatement.get(approvalId) as SqlRow | undefined;
    if (!row) {
      return null;
    }

    return pendingApprovalRecordSchema.parse({
      approvalId: String(row.approval_id),
      requestId: String(row.request_id),
      conversationId: String(row.conversation_id),
      userId: String(row.user_id),
      route: String(row.route),
      tool: String(row.tool),
      args: JSON.parse(String(row.args_json)),
      summary: String(row.summary),
      status: String(row.status),
      traceBeforeApproval: JSON.parse(String(row.trace_json)),
      metricsBeforeApproval: JSON.parse(String(row.metrics_json)),
      createdAt: String(row.created_at),
      decidedAt: row.decided_at === null ? null : String(row.decided_at),
    });
  }

  async resolve(
    approvalId: string,
    status: "approved" | "denied",
    decidedAt: string,
  ): Promise<boolean> {
    const outcome = this.resolveStatement.run(status, decidedAt, approvalId);
    return Number(outcome.changes) > 0;
  }

  close(): void {
    this._db.close();
  }
}
