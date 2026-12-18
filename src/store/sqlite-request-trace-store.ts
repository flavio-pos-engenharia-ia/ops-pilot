import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import {
  extractTraceEventPayload,
  persistedRequestRecordSchema,
  persistedRequestSummarySchema,
  reconstructTraceEvent,
  type PersistedRequestRecord,
  type PersistedRequestSummary,
  type RequestTraceStore,
} from "./request-trace-store.js";

type SqlRow = Record<string, unknown>;

const REQUESTS_TABLE_COLUMNS_DDL = `
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
  conversation_id TEXT NOT NULL CHECK (length(trim(conversation_id)) > 0),
  user_id TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
  route TEXT CHECK (route IS NULL OR route IN ('react', 'plan-and-execute', 'reflect:react')),
  status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
  created_at TEXT NOT NULL CHECK (length(trim(created_at)) > 0),
  llm_calls INTEGER NOT NULL CHECK (llm_calls >= 0),
  latency_ms REAL NOT NULL CHECK (latency_ms >= 0),
  history_messages INTEGER NOT NULL CHECK (history_messages >= 0),
  prompt_tokens INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
  model_used TEXT CHECK (model_used IS NULL OR length(trim(model_used)) > 0),
  context_instructions INTEGER NOT NULL CHECK (context_instructions >= 0),
  context_memories INTEGER NOT NULL CHECK (context_memories >= 0),
  context_history INTEGER NOT NULL CHECK (context_history >= 0),
  context_user_message INTEGER NOT NULL CHECK (context_user_message >= 0),
  CHECK (status = 'error' OR route IS NOT NULL)
`;

function toRequestSummary(requestRow: SqlRow): PersistedRequestSummary {
  return persistedRequestSummarySchema.parse({
    requestId: String(requestRow.id),
    conversationId: String(requestRow.conversation_id),
    userId: String(requestRow.user_id),
    route: requestRow.route === null ? null : String(requestRow.route),
    status: String(requestRow.status),
    createdAt: String(requestRow.created_at),
    metrics: {
      llmCalls: Number(requestRow.llm_calls),
      latencyMs: Number(requestRow.latency_ms),
      historyMessages: Number(requestRow.history_messages),
      promptTokens:
        requestRow.prompt_tokens === null
          ? null
          : Number(requestRow.prompt_tokens),
      modelUsed:
        requestRow.model_used === null
          ? null
          : String(requestRow.model_used),
      contextBreakdown: {
        instructions: Number(requestRow.context_instructions),
        memories: Number(requestRow.context_memories),
        history: Number(requestRow.context_history),
        userMessage: Number(requestRow.context_user_message),
      },
    },
  });
}

export class SqliteRequestTraceStore implements RequestTraceStore {
  readonly _db: DatabaseSync;
  private readonly insertRequestStatement: StatementSync;
  private readonly insertTraceEventStatement: StatementSync;
  private readonly getRequestByIdStatement: StatementSync;
  private readonly getTraceEventsByRequestIdStatement: StatementSync;
  private readonly listRequestsSinceStatement: StatementSync;

  constructor(path = process.env.OPSPILOT_DB ?? "./data/opspilot.db") {
    if (path !== ":memory:") {
      mkdirSync(dirname(resolve(path)), { recursive: true });
    }

    this._db = new DatabaseSync(path);
    this._db.exec("PRAGMA foreign_keys = ON");
    this._db.exec("PRAGMA busy_timeout = 5000");
    this.migrateLegacyRequestsTableIfNeeded();
    this._db.exec(`
      CREATE TABLE IF NOT EXISTS requests (${REQUESTS_TABLE_COLUMNS_DDL});
      CREATE INDEX IF NOT EXISTS requests_created_at_idx
      ON requests (created_at ASC);
      CREATE TABLE IF NOT EXISTS trace_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL CHECK (sequence >= 1),
        node TEXT NOT NULL CHECK (length(trim(node)) > 0),
        type TEXT NOT NULL CHECK (type IN (
          'context',
          'route',
          'fallback',
          'thought',
          'action',
          'observation',
          'plan',
          'critique',
          'summarize',
          'answer'
        )),
        payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
        UNIQUE (request_id, sequence)
      );
      CREATE INDEX IF NOT EXISTS trace_events_request_id_sequence_idx
      ON trace_events (request_id, sequence ASC);
    `);

    this.insertRequestStatement = this._db.prepare(`
      INSERT INTO requests (
        id,
        conversation_id,
        user_id,
        route,
        status,
        created_at,
        llm_calls,
        latency_ms,
        history_messages,
        prompt_tokens,
        model_used,
        context_instructions,
        context_memories,
        context_history,
        context_user_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    this.insertTraceEventStatement = this._db.prepare(`
      INSERT INTO trace_events (
        request_id,
        sequence,
        node,
        type,
        payload
      ) VALUES (?, ?, ?, ?, ?)
    `);

    this.getRequestByIdStatement = this._db.prepare(`
      SELECT
        id,
        conversation_id,
        user_id,
        route,
        status,
        created_at,
        llm_calls,
        latency_ms,
        history_messages,
        prompt_tokens,
        model_used,
        context_instructions,
        context_memories,
        context_history,
        context_user_message
      FROM requests
      WHERE id = ?
    `);

    this.getTraceEventsByRequestIdStatement = this._db.prepare(`
      SELECT sequence, node, type, payload
      FROM trace_events
      WHERE request_id = ?
      ORDER BY sequence ASC
    `);

    this.listRequestsSinceStatement = this._db.prepare(`
      SELECT
        id,
        conversation_id,
        user_id,
        route,
        status,
        created_at,
        llm_calls,
        latency_ms,
        history_messages,
        prompt_tokens,
        model_used,
        context_instructions,
        context_memories,
        context_history,
        context_user_message
      FROM requests
      WHERE created_at >= ?
      ORDER BY created_at ASC, id ASC
    `);
  }

  private migrateLegacyRequestsTableIfNeeded(): void {
    const existing = this._db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'requests'",
      )
      .get() as { sql?: string } | undefined;

    if (!existing?.sql || existing.sql.includes("'error'")) {
      return;
    }

    this._db.exec("PRAGMA foreign_keys = OFF");
    this._db.exec("BEGIN IMMEDIATE");
    try {
      this._db.exec(`
        CREATE TABLE requests_v2 (${REQUESTS_TABLE_COLUMNS_DDL});
        INSERT INTO requests_v2 (
          id,
          conversation_id,
          user_id,
          route,
          status,
          created_at,
          llm_calls,
          latency_ms,
          history_messages,
          prompt_tokens,
          model_used,
          context_instructions,
          context_memories,
          context_history,
          context_user_message
        )
        SELECT
          id,
          conversation_id,
          user_id,
          route,
          status,
          created_at,
          llm_calls,
          latency_ms,
          history_messages,
          prompt_tokens,
          model_used,
          context_instructions,
          context_memories,
          context_history,
          context_user_message
        FROM requests;
        DROP TABLE requests;
        ALTER TABLE requests_v2 RENAME TO requests;
      `);
      this._db.exec("COMMIT");
    } catch (error) {
      this._db.exec("ROLLBACK");
      throw error;
    } finally {
      this._db.exec("PRAGMA foreign_keys = ON");
    }
  }

  async save(record: PersistedRequestRecord): Promise<void> {
    const validated = persistedRequestRecordSchema.parse(record);

    this._db.exec("BEGIN IMMEDIATE");
    try {
      this.insertRequestStatement.run(
        validated.requestId,
        validated.conversationId,
        validated.userId,
        validated.route,
        validated.status,
        validated.createdAt,
        validated.metrics.llmCalls,
        validated.metrics.latencyMs,
        validated.metrics.historyMessages,
        validated.metrics.promptTokens,
        validated.metrics.modelUsed,
        validated.metrics.contextBreakdown.instructions,
        validated.metrics.contextBreakdown.memories,
        validated.metrics.contextBreakdown.history,
        validated.metrics.contextBreakdown.userMessage,
      );

      for (const event of validated.trace) {
        const payload = JSON.stringify(extractTraceEventPayload(event));
        this.insertTraceEventStatement.run(
          validated.requestId,
          event.sequence,
          event.node,
          event.type,
          payload,
        );
      }

      this._db.exec("COMMIT");
    } catch (error) {
      this._db.exec("ROLLBACK");
      throw error;
    }
  }

  async getById(requestId: string): Promise<PersistedRequestRecord | null> {
    const requestRow = this.getRequestByIdStatement.get(requestId) as
      | SqlRow
      | undefined;
    if (!requestRow) {
      return null;
    }

    const summary = toRequestSummary(requestRow);
    const eventRows = this.getTraceEventsByRequestIdStatement.all(
      requestId,
    ) as SqlRow[];
    const trace = eventRows.map((row) =>
      reconstructTraceEvent({
        sequence: Number(row.sequence),
        node: String(row.node),
        type: String(row.type),
        payload: JSON.parse(String(row.payload)) as unknown,
      }),
    );

    return persistedRequestRecordSchema.parse({
      ...summary,
      trace,
    });
  }

  async listSince(sinceIso: string): Promise<PersistedRequestSummary[]> {
    if (Number.isNaN(Date.parse(sinceIso))) {
      throw new RangeError(`Invalid ISO timestamp '${sinceIso}'`);
    }

    const rows = this.listRequestsSinceStatement.all(sinceIso) as SqlRow[];
    return rows.map((row) => toRequestSummary(row));
  }

  close(): void {
    this._db.close();
  }
}
