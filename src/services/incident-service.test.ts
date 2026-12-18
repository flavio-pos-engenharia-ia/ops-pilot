import assert from "node:assert/strict";
import test from "node:test";
import { IncidentNotFoundError, ServiceNotFoundError } from "./domain-errors.js";
import { IncidentService } from "./incident-service.js";
import { MemoryIncidentStore } from "./memory-incident-store.js";

function createService() {
  const store = new MemoryIncidentStore(
    {
      services: [{ id: 1, slug: "payments", name: "Payments", tier: "tier-1" }],
      alerts: [
        {
          id: 1,
          serviceId: 1,
          seedKey: "payments-latency",
          status: "firing",
          severity: "critical",
          title: "High payment latency",
        },
        {
          id: 2,
          serviceId: 1,
          seedKey: "payments-queue",
          status: "resolved",
          severity: "medium",
          title: "Payment queue recovered",
        },
      ],
    },
    () => new Date("2026-01-01T00:00:00.000Z"),
  );

  return { store, service: new IncidentService(store) };
}

test("memory store lists alerts by status and all", async () => {
  const { service } = createService();

  assert.deepEqual(
    (await service.listAlerts("firing")).map((alert) => alert.status),
    ["firing"],
  );
  assert.equal((await service.listAlerts("all")).length, 2);
});

test("incident service opens and resolves an incident", async () => {
  const { service } = createService();
  const incident = await service.openIncident({
    title: "Payment requests failing",
    service: "payments",
    severity: "critical",
  });

  assert.equal(incident.status, "open");
  assert.equal(incident.serviceId, 1);
  assert.equal(incident.severity, "sev1");

  const resolved = await service.resolveIncident(incident.id);

  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.resolvedAt?.toISOString(), "2026-01-01T00:00:00.000Z");
});

test("incident service normalizes legacy severities and filters incidents", async () => {
  const { service } = createService();
  const opened = await service.openIncident({
    title: "Payment requests failing",
    service: "payments",
    severity: "warning",
  });
  const resolved = await service.resolveIncident(opened.id);
  const another = await service.openIncident({
    title: "Payment requests delayed",
    service: "payments",
    severity: "low",
  });

  assert.equal(opened.severity, "sev3");
  assert.equal(resolved.severity, "sev3");
  assert.equal((await service.listIncidents()).length, 1);
  assert.deepEqual(
    (await service.listIncidents("resolved")).map(({ id }) => id),
    [opened.id],
  );
  assert.deepEqual(
    (await service.listIncidents("all")).map(({ id }) => id),
    [opened.id, another.id],
  );
  assert.equal(another.severity, "sev4");
});

test("incident service accepts every canonical severity and legacy alias", async () => {
  const { service } = createService();
  const cases = [
    ["sev1", "sev1"],
    ["sev2", "sev2"],
    ["sev3", "sev3"],
    ["sev4", "sev4"],
    ["critical", "sev1"],
    ["high", "sev2"],
    ["warning", "sev3"],
    ["medium", "sev3"],
    ["low", "sev4"],
  ] as const;

  for (const [severity, expected] of cases) {
    const incident = await service.openIncident({
      title: `Severity ${severity}`,
      service: "payments",
      severity,
    });
    assert.equal(incident.severity, expected);
  }
});

test("incident service reports unknown services and incident IDs", async () => {
  const { service } = createService();

  await assert.rejects(
    service.openIncident({
      title: "Unknown service incident",
      service: "unknown",
      severity: "high",
    }),
    ServiceNotFoundError,
  );
  await assert.rejects(service.resolveIncident(404), IncidentNotFoundError);
});
