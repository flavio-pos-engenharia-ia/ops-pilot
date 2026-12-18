import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { normalizeIncidentSeverity } from "../services/incident-service.js";
import type { MercadinhoSeedData } from "./ops-store.js";
import { SqliteOpsStore } from "./sqlite-ops-store.js";

const serviceSchema = z.object({
  id: z.number().int().positive(),
  slug: z.string().trim().min(1),
  name: z.string().trim().min(1),
  tier: z.enum(["tier-1", "tier-2", "tier-3"]),
});
const alertSchema = z.object({
  id: z.number().int().positive(),
  serviceId: z.number().int().positive(),
  seedKey: z.string().trim().min(1),
  status: z.enum(["firing", "resolved"]),
  severity: z.enum(["critical", "high", "medium", "low"]),
  title: z.string().trim().min(1),
});
const incidentSchema = z.object({
  id: z.number().int().positive(),
  serviceId: z.number().int().positive(),
  title: z.string().trim().min(1),
  severity: z.string().trim().min(1),
  status: z.enum(["open", "resolved"]),
  createdAt: z.string().datetime(),
  resolvedAt: z.string().datetime().nullable(),
  summary: z.string().nullable().optional(),
});
const fixtureSchema = z.object({
  services: z.array(serviceSchema),
  alerts: z.array(alertSchema),
  incidents: z.array(incidentSchema),
  runbooks: z.array(
    z.object({
      serviceSlug: z.string().trim().min(1),
      content: z.string().trim().min(1),
    }),
  ),
});

const fixturePath = fileURLToPath(
  new URL("../fixtures/mercadinho.json", import.meta.url),
);

export function loadMercadinhoFixture(): MercadinhoSeedData {
  const contents = readFileSync(fixturePath, "utf8");
  const fixture = fixtureSchema.parse(JSON.parse(contents));

  return {
    services: fixture.services,
    alerts: fixture.alerts,
    incidents: fixture.incidents.map((incident) => ({
      ...incident,
      severity: normalizeIncidentSeverity(incident.severity),
      createdAt: new Date(incident.createdAt),
      resolvedAt: incident.resolvedAt ? new Date(incident.resolvedAt) : null,
      summary: incident.summary ?? null,
    })),
    runbooks: fixture.runbooks,
  };
}

export function seedMercadinho(store: SqliteOpsStore): void {
  store.seedFixtureData(loadMercadinhoFixture());
}
