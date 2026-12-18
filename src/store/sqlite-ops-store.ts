import { mkdirSync } from "node:fs";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import type {
  AlertFilter,
  AlertRecord,
  AlertWithService,
  IncidentFilter,
  IncidentRecord,
  IncidentWithService,
  MercadinhoSeedData,
  NewIncident,
  OpsStore,
  RunbookRecord,
  ServiceRecord,
} from "./ops-store.js";

type SqlRow = Record<string, unknown>;

function toService(row: SqlRow): ServiceRecord {
  return {
    id: Number(row.id),
    slug: String(row.slug),
    name: String(row.name),
    tier: String(row.tier) as ServiceRecord["tier"],
  };
}

function toAlert(row: SqlRow): AlertRecord {
  return {
    id: Number(row.id),
    serviceId: Number(row.service_id),
    seedKey: String(row.seed_key),
    status: String(row.status) as AlertRecord["status"],
    severity: String(row.severity) as AlertRecord["severity"],
    title: String(row.title),
  };
}

function toIncident(row: SqlRow): IncidentRecord {
  return {
    id: Number(row.id),
    serviceId: Number(row.service_id),
    title: String(row.title),
    severity: String(row.severity) as IncidentRecord["severity"],
    status: String(row.status) as IncidentRecord["status"],
    createdAt: new Date(String(row.created_at)),
    resolvedAt: row.resolved_at === null ? null : new Date(String(row.resolved_at)),
    summary: row.summary === null ? null : String(row.summary),
  };
}

function toRunbook(row: SqlRow): RunbookRecord {
  return {
    serviceSlug: String(row.service_slug),
    content: String(row.content),
  };
}

export class SqliteOpsStore implements OpsStore {
  readonly _db: DatabaseSync;
  private readonly listAlertsStatement: StatementSync;
  private readonly findServiceStatement: StatementSync;
  private readonly createIncidentStatement: StatementSync;
  private readonly listIncidentsStatement: StatementSync;
  private readonly findIncidentStatement: StatementSync;
  private readonly resolveIncidentStatement: StatementSync;
  private readonly findRunbookStatement: StatementSync;
  private readonly seedServiceStatement: StatementSync;
  private readonly seedAlertStatement: StatementSync;
  private readonly seedIncidentStatement: StatementSync;
  private readonly seedRunbookStatement: StatementSync;

  constructor(
    path = process.env.OPSPILOT_DB ?? "./data/opspilot.db",
    private readonly now: () => Date = () => new Date(),
  ) {
    if (path !== ":memory:") {
      mkdirSync(dirname(resolve(path)), { recursive: true });
    }
    this._db = new DatabaseSync(path);
    this._db.exec("PRAGMA foreign_keys = ON");
    this._db.exec(`
      CREATE TABLE IF NOT EXISTS services (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE CHECK (length(slug) > 0),
        name TEXT NOT NULL CHECK (length(name) > 0),
        tier TEXT NOT NULL CHECK (tier IN ('tier-1', 'tier-2', 'tier-3'))
      );
      CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY,
        service_id INTEGER NOT NULL REFERENCES services(id),
        seed_key TEXT NOT NULL UNIQUE CHECK (length(seed_key) > 0),
        status TEXT NOT NULL CHECK (status IN ('firing', 'resolved')),
        severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
        title TEXT NOT NULL CHECK (length(title) > 0)
      );
      CREATE TABLE IF NOT EXISTS incidents (
        id INTEGER PRIMARY KEY,
        service_id INTEGER NOT NULL REFERENCES services(id),
        title TEXT NOT NULL CHECK (length(title) > 0),
        severity TEXT NOT NULL CHECK (severity IN ('sev1', 'sev2', 'sev3', 'sev4')),
        status TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
        created_at TEXT NOT NULL,
        resolved_at TEXT,
        summary TEXT
      );
      CREATE TABLE IF NOT EXISTS runbooks (
        service_slug TEXT PRIMARY KEY NOT NULL CHECK (length(service_slug) > 0),
        content TEXT NOT NULL CHECK (length(content) > 0)
      );
    `);

    this.listAlertsStatement = this._db.prepare(`
      SELECT a.id, a.service_id, a.seed_key, a.status, a.severity, a.title,
             s.id AS joined_service_id, s.slug, s.name, s.tier
      FROM alerts a
      JOIN services s ON s.id = a.service_id
      WHERE (? = 'all' OR a.status = ?)
      ORDER BY a.id
    `);
    this.findServiceStatement = this._db.prepare(
      "SELECT id, slug, name, tier FROM services WHERE slug = ?",
    );
    this.createIncidentStatement = this._db.prepare(`
      INSERT INTO incidents (service_id, title, severity, status, created_at, resolved_at, summary)
      VALUES (?, ?, ?, 'open', ?, NULL, ?)
    `);
    this.listIncidentsStatement = this._db.prepare(`
      SELECT i.id, i.service_id, i.title, i.severity, i.status, i.created_at,
             i.resolved_at, i.summary, s.id AS joined_service_id, s.slug, s.name, s.tier
      FROM incidents i
      JOIN services s ON s.id = i.service_id
      WHERE (? = 'all' OR i.status = ?)
      ORDER BY i.created_at, i.id
    `);
    this.findIncidentStatement = this._db.prepare(
      `SELECT id, service_id, title, severity, status, created_at, resolved_at, summary
       FROM incidents WHERE id = ?`,
    );
    this.resolveIncidentStatement = this._db.prepare(
      "UPDATE incidents SET status = 'resolved', resolved_at = ? WHERE id = ? AND status = 'open'",
    );
    this.findRunbookStatement = this._db.prepare(
      "SELECT service_slug, content FROM runbooks WHERE service_slug = ?",
    );
    this.seedServiceStatement = this._db.prepare(`
      INSERT INTO services (id, slug, name, tier) VALUES (?, ?, ?, ?)
      ON CONFLICT(slug) DO NOTHING
    `);
    this.seedAlertStatement = this._db.prepare(`
      INSERT INTO alerts (id, service_id, seed_key, status, severity, title)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(seed_key) DO NOTHING
    `);
    this.seedIncidentStatement = this._db.prepare(`
      INSERT INTO incidents
        (id, service_id, title, severity, status, created_at, resolved_at, summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `);
    this.seedRunbookStatement = this._db.prepare(`
      INSERT INTO runbooks (service_slug, content) VALUES (?, ?)
      ON CONFLICT(service_slug) DO NOTHING
    `);
  }

  async listAlerts(status: AlertFilter): Promise<AlertWithService[]> {
    return this.listAlertsStatement.all(status, status).map((value) => {
      const row = value as SqlRow;
      return {
        ...toAlert(row),
        service: toService({
          id: row.joined_service_id,
          slug: row.slug,
          name: row.name,
          tier: row.tier,
        }),
      };
    });
  }

  async findServiceBySlug(slug: string): Promise<ServiceRecord | null> {
    const row = this.findServiceStatement.get(slug);
    return row ? toService(row as SqlRow) : null;
  }

  async createIncident(input: NewIncident): Promise<IncidentRecord> {
    const createdAt = this.now();
    if (Number.isNaN(createdAt.getTime())) {
      throw new Error("The incident clock returned an invalid date");
    }

    const result = this.createIncidentStatement.run(
      input.serviceId,
      input.title,
      input.severity,
      createdAt.toISOString(),
      input.summary ?? null,
    );
    const row = this.findIncidentStatement.get(Number(result.lastInsertRowid));
    if (!row) {
      throw new Error("SQLite did not return the incident that was just created");
    }
    return toIncident(row as SqlRow);
  }

  async listIncidents(status: IncidentFilter): Promise<IncidentWithService[]> {
    return this.listIncidentsStatement.all(status, status).map((value) => {
      const row = value as SqlRow;
      return {
        ...toIncident(row),
        service: toService({
          id: row.joined_service_id,
          slug: row.slug,
          name: row.name,
          tier: row.tier,
        }),
      };
    });
  }

  async resolveIncident(id: number): Promise<IncidentRecord | null> {
    const existing = this.findIncidentStatement.get(id);
    if (!existing) {
      return null;
    }

    const incident = toIncident(existing as SqlRow);
    if (incident.status === "open") {
      const resolvedAt = this.now();
      if (Number.isNaN(resolvedAt.getTime())) {
        throw new Error("The incident clock returned an invalid date");
      }
      this.resolveIncidentStatement.run(resolvedAt.toISOString(), id);
    }

    const resolved = this.findIncidentStatement.get(id);
    if (!resolved) {
      throw new Error(`Incident '${id}' disappeared during resolution`);
    }
    return toIncident(resolved as SqlRow);
  }

  async findRunbookByService(serviceSlug: string): Promise<RunbookRecord | null> {
    const row = this.findRunbookStatement.get(serviceSlug);
    return row ? toRunbook(row as SqlRow) : null;
  }

  seedFixtureData(data: MercadinhoSeedData): void {
    this._db.exec("BEGIN");
    try {
      for (const service of data.services) {
        this.seedServiceStatement.run(
          service.id,
          service.slug,
          service.name,
          service.tier,
        );
      }
      for (const alert of data.alerts) {
        this.seedAlertStatement.run(
          alert.id,
          alert.serviceId,
          alert.seedKey,
          alert.status,
          alert.severity,
          alert.title,
        );
      }
      for (const incident of data.incidents) {
        this.seedIncidentStatement.run(
          incident.id,
          incident.serviceId,
          incident.title,
          incident.severity,
          incident.status,
          incident.createdAt.toISOString(),
          incident.resolvedAt?.toISOString() ?? null,
          incident.summary,
        );
      }
      for (const runbook of data.runbooks) {
        this.seedRunbookStatement.run(runbook.serviceSlug, runbook.content);
      }
      this._db.exec("COMMIT");
    } catch (error) {
      this._db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this._db.close();
  }
}
