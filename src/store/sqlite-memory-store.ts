import { mkdirSync } from "node:fs";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import {
  embedText,
  validateEmbedding,
  type EmbeddingFunction,
} from "../memory/embeddings.js";
import type { MemoryMatch, MemoryStore } from "../memory/memory-store.js";

const EMBEDDING_DIMENSIONS = 384;
const EMBEDDING_BYTES = EMBEDDING_DIMENSIONS * Float32Array.BYTES_PER_ELEMENT;
const MAX_RECALL_LIMIT = 3;
const DEDUPLICATION_THRESHOLD = Math.fround(0.92);

const rememberInputSchema = z.object({
  userId: z.string().trim().min(1),
  fact: z.string().trim().min(1),
});

const recallInputSchema = z.object({
  userId: z.string().trim().min(1),
  query: z.string().trim().min(1),
  limit: z.number().int().positive().default(MAX_RECALL_LIMIT),
});

const forgetInputSchema = z.object({
  userId: z.string().trim().min(1),
  memoryId: z.number().int().positive(),
});

type SqlRow = Record<string, unknown>;

function encodeEmbedding(embedding: Float32Array): Uint8Array {
  const bytes = new Uint8Array(EMBEDDING_BYTES);
  const view = new DataView(bytes.buffer);

  for (let index = 0; index < EMBEDDING_DIMENSIONS; index += 1) {
    view.setFloat32(index * Float32Array.BYTES_PER_ELEMENT, embedding[index]!, true);
  }

  return bytes;
}

function decodeEmbedding(value: unknown): Float32Array {
  if (!(value instanceof Uint8Array) || value.byteLength !== EMBEDDING_BYTES) {
    throw new TypeError("Stored embedding has an invalid BLOB size");
  }

  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  const embedding = new Float32Array(EMBEDDING_DIMENSIONS);

  for (let index = 0; index < EMBEDDING_DIMENSIONS; index += 1) {
    embedding[index] = view.getFloat32(
      index * Float32Array.BYTES_PER_ELEMENT,
      true,
    );
  }

  return validateEmbedding(embedding);
}

function dot(left: Float32Array, right: Float32Array): number {
  let score = 0;
  for (let index = 0; index < EMBEDDING_DIMENSIONS; index += 1) {
    score += left[index]! * right[index]!;
  }
  return score;
}

function toMemoryMatch(row: SqlRow, score: number): MemoryMatch {
  return {
    id: Number(row.id),
    fact: String(row.fact),
    createdAt: String(row.created_at),
    score,
  };
}

export class SqliteMemoryStore implements MemoryStore {
  readonly _db: DatabaseSync;
  private readonly insertMemoryStatement: StatementSync;
  private readonly listUserMemoriesStatement: StatementSync;
  private readonly deleteMemoryStatement: StatementSync;

  constructor(
    path = process.env.OPSPILOT_DB ?? "./data/opspilot.db",
    private readonly embed: EmbeddingFunction = embedText,
    private readonly now: () => Date = () => new Date(),
  ) {
    if (path !== ":memory:") {
      mkdirSync(dirname(resolve(path)), { recursive: true });
    }

    this._db = new DatabaseSync(path);
    this._db.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
        fact TEXT NOT NULL CHECK (length(trim(fact)) > 0),
        embedding BLOB NOT NULL CHECK (length(embedding) = ${EMBEDDING_BYTES}),
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS memories_user_id_created_at_id_idx
      ON memories (user_id, created_at, id);
    `);

    this.insertMemoryStatement = this._db.prepare(`
      INSERT INTO memories (user_id, fact, embedding, created_at)
      VALUES (?, ?, ?, ?)
    `);
    this.listUserMemoriesStatement = this._db.prepare(`
      SELECT id, user_id, fact, embedding, created_at
      FROM memories
      WHERE user_id = ?
      ORDER BY created_at ASC, id ASC
    `);
    this.deleteMemoryStatement = this._db.prepare(
      "DELETE FROM memories WHERE id = ? AND user_id = ?",
    );
  }

  async remember(userId: string, fact: string): Promise<boolean> {
    const input = rememberInputSchema.parse({ userId, fact });
    const embedding = validateEmbedding(await this.embed(input.fact));
    const createdAt = this.now();
    if (Number.isNaN(createdAt.getTime())) {
      throw new Error("The memory clock returned an invalid date");
    }

    this._db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.listUserMemoriesStatement.all(input.userId);
      const duplicate = existing.some((value) => {
        const row = value as SqlRow;
        return (
          dot(embedding, decodeEmbedding(row.embedding)) >
          DEDUPLICATION_THRESHOLD
        );
      });

      if (duplicate) {
        this._db.exec("ROLLBACK");
        return false;
      }

      this.insertMemoryStatement.run(
        input.userId,
        input.fact,
        encodeEmbedding(embedding),
        createdAt.toISOString(),
      );
      this._db.exec("COMMIT");
      return true;
    } catch (error) {
      this._db.exec("ROLLBACK");
      throw error;
    }
  }

  async recall(
    userId: string,
    query: string,
    limit = MAX_RECALL_LIMIT,
  ): Promise<MemoryMatch[]> {
    const input = recallInputSchema.parse({ userId, query, limit });
    const queryEmbedding = validateEmbedding(await this.embed(input.query));
    const rows = this.listUserMemoriesStatement.all(input.userId);
    const matches = rows.map((value) => {
      const row = value as SqlRow;
      const embedding = decodeEmbedding(row.embedding);
      return toMemoryMatch(row, dot(queryEmbedding, embedding));
    });

    return matches
      .filter(({ score }) => score >= 0.3)
      .sort(
        (left, right) =>
          right.score - left.score ||
          left.createdAt.localeCompare(right.createdAt) ||
          left.id - right.id,
      )
      .slice(0, Math.min(input.limit, MAX_RECALL_LIMIT));
  }

  async forget(userId: string, memoryId: number): Promise<boolean> {
    const input = forgetInputSchema.parse({ userId, memoryId });
    const result = this.deleteMemoryStatement.run(input.memoryId, input.userId);
    return Number(result.changes) > 0;
  }

  close(): void {
    this._db.close();
  }
}
