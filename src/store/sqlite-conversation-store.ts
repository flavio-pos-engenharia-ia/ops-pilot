import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import type {
  ConversationMessage,
  ConversationMessageRole,
  ConversationSummary,
  ConversationSummaryUpdate,
  ConversationStore,
} from "./conversation-store.js";

type SqlRow = Record<string, unknown>;

function toConversationMessage(row: SqlRow): ConversationMessage {
  return {
    id: Number(row.id),
    conversationId: String(row.conversation_id),
    role: String(row.role) as ConversationMessageRole,
    content: String(row.content),
  };
}

function toConversationSummary(row: SqlRow): ConversationSummary {
  return {
    conversationId: String(row.conversation_id),
    summary: String(row.summary),
    summarizedThroughMessageId: Number(row.summarized_through_message_id),
  };
}

export class SqliteConversationStore implements ConversationStore {
  readonly _db: DatabaseSync;
  private readonly createConversationStatement: StatementSync;
  private readonly findConversationStatement: StatementSync;
  private readonly appendMessageStatement: StatementSync;
  private readonly lastMessagesStatement: StatementSync;
  private readonly getSummaryStatement: StatementSync;
  private readonly summaryBatchStatement: StatementSync;
  private readonly insertSummaryStatement: StatementSync;
  private readonly updateSummaryStatement: StatementSync;

  constructor(path = process.env.OPSPILOT_DB ?? "./data/opspilot.db") {
    if (path !== ":memory:") {
      mkdirSync(dirname(resolve(path)), { recursive: true });
    }

    this._db = new DatabaseSync(path);
    this._db.exec("PRAGMA foreign_keys = ON");
    this._db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0)
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL CHECK (length(trim(content)) > 0)
      );
      CREATE INDEX IF NOT EXISTS messages_conversation_id_id_idx
      ON messages (conversation_id, id);
      CREATE TABLE IF NOT EXISTS conversation_summaries (
        conversation_id TEXT PRIMARY KEY NOT NULL REFERENCES conversations(id),
        summary TEXT NOT NULL CHECK (length(trim(summary)) > 0),
        summarized_through_message_id INTEGER NOT NULL
          CHECK (summarized_through_message_id >= 0)
      );
    `);

    this.createConversationStatement = this._db.prepare(
      "INSERT INTO conversations (id) VALUES (?)",
    );
    this.findConversationStatement = this._db.prepare(
      "SELECT id FROM conversations WHERE id = ?",
    );
    this.appendMessageStatement = this._db.prepare(
      "INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)",
    );
    this.lastMessagesStatement = this._db.prepare(`
      SELECT id, conversation_id, role, content
      FROM messages
      WHERE conversation_id = ?
      ORDER BY id DESC
      LIMIT ?
    `);
    this.getSummaryStatement = this._db.prepare(`
      SELECT conversation_id, summary, summarized_through_message_id
      FROM conversation_summaries
      WHERE conversation_id = ?
    `);
    this.summaryBatchStatement = this._db.prepare(`
      SELECT id, conversation_id, role, content
      FROM messages
      WHERE conversation_id = ?
        AND id > ?
        AND id < (
          SELECT id
          FROM messages
          WHERE conversation_id = ?
          ORDER BY id DESC
          LIMIT 1 OFFSET ?
        )
      ORDER BY id ASC
      LIMIT ?
    `);
    this.insertSummaryStatement = this._db.prepare(`
      INSERT INTO conversation_summaries
        (conversation_id, summary, summarized_through_message_id)
      VALUES (?, ?, ?)
    `);
    this.updateSummaryStatement = this._db.prepare(`
      UPDATE conversation_summaries
      SET summary = ?, summarized_through_message_id = ?
      WHERE conversation_id = ? AND summarized_through_message_id = ?
    `);
  }

  async create(): Promise<string> {
    const id = randomUUID();
    this.createConversationStatement.run(id);
    return id;
  }

  async append(
    conversationId: string,
    role: ConversationMessageRole,
    content: string,
  ): Promise<void> {
    this.appendMessageStatement.run(conversationId, role, content);
  }

  async lastMessages(
    conversationId: string,
    limit: number,
  ): Promise<ConversationMessage[] | null> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError("Message history limit must be a positive integer");
    }
    if (!this.findConversationStatement.get(conversationId)) {
      return null;
    }

    return this.lastMessagesStatement
      .all(conversationId, limit)
      .reverse()
      .map((row) => toConversationMessage(row as SqlRow));
  }

  async getSummary(
    conversationId: string,
  ): Promise<ConversationSummary | null> {
    const row = this.getSummaryStatement.get(conversationId);
    return row ? toConversationSummary(row as SqlRow) : null;
  }

  async summaryBatch(
    conversationId: string,
    afterMessageId: number,
    recentMessageLimit: number,
    batchSize: number,
  ): Promise<ConversationMessage[]> {
    if (!Number.isInteger(afterMessageId) || afterMessageId < 0) {
      throw new RangeError("Summary checkpoint must be a nonnegative integer");
    }
    if (!Number.isInteger(recentMessageLimit) || recentMessageLimit < 1) {
      throw new RangeError("Recent message limit must be a positive integer");
    }
    if (!Number.isInteger(batchSize) || batchSize < 1) {
      throw new RangeError("Summary batch size must be a positive integer");
    }

    const rows = this.summaryBatchStatement.all(
      conversationId,
      afterMessageId,
      conversationId,
      recentMessageLimit - 1,
      batchSize,
    );
    if (rows.length !== batchSize) {
      return [];
    }

    return rows.map((row) => toConversationMessage(row as SqlRow));
  }

  async saveSummary(update: ConversationSummaryUpdate): Promise<boolean> {
    const expectedCheckpoint = update.expectedSummarizedThroughMessageId;
    if (!Number.isInteger(expectedCheckpoint) || expectedCheckpoint < 0) {
      throw new RangeError("Expected summary checkpoint must be nonnegative");
    }
    if (
      !Number.isInteger(update.summarizedThroughMessageId) ||
      update.summarizedThroughMessageId <= expectedCheckpoint
    ) {
      throw new RangeError("Summary checkpoint must advance");
    }
    const summary = update.summary.trim();
    if (!summary) {
      throw new Error("Conversation summary must not be empty");
    }

    this._db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.getSummaryStatement.get(update.conversationId);
      const currentCheckpoint = current
        ? Number((current as SqlRow).summarized_through_message_id)
        : 0;
      if (currentCheckpoint !== expectedCheckpoint) {
        this._db.exec("ROLLBACK");
        return false;
      }

      if (current) {
        const result = this.updateSummaryStatement.run(
          summary,
          update.summarizedThroughMessageId,
          update.conversationId,
          expectedCheckpoint,
        );
        if (Number(result.changes) !== 1) {
          this._db.exec("ROLLBACK");
          return false;
        }
      } else {
        this.insertSummaryStatement.run(
          update.conversationId,
          summary,
          update.summarizedThroughMessageId,
        );
      }

      this._db.exec("COMMIT");
      return true;
    } catch (error) {
      this._db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this._db.close();
  }
}
