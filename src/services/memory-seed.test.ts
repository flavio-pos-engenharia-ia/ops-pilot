import assert from "node:assert/strict";
import test from "node:test";
import { IncidentNotFoundError } from "./domain-errors.js";
import { IncidentService } from "./incident-service.js";
import { createSeededMemoryStore } from "./memory-seed.js";

test("seeded memory store contains five services and six alerts in the required states", async () => {
  const store = await createSeededMemoryStore();
  const alerts = await store.listAlerts("all");

  assert.equal(new Set(alerts.map(({ service }) => service.id)).size, 5);
  assert.equal(alerts.length, 6);
  assert.equal(alerts.filter(({ status }) => status === "firing").length, 3);
  assert.equal(alerts.filter(({ status }) => status === "resolved").length, 3);
});

test("each seeded memory store has independent mutable state", async () => {
  const [firstStore, secondStore] = await Promise.all([
    createSeededMemoryStore(),
    createSeededMemoryStore(),
  ]);
  const firstService = new IncidentService(firstStore);
  const secondService = new IncidentService(secondStore);
  const incident = await firstService.openIncident({
    title: "Payment requests failing",
    service: "payments",
    severity: "critical",
  });

  await assert.rejects(
    secondService.resolveIncident(incident.id),
    IncidentNotFoundError,
  );
});
