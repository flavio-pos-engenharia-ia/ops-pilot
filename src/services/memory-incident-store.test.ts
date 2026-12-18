import assert from "node:assert/strict";
import test from "node:test";
import { MemoryIncidentStore } from "./memory-incident-store.js";

test("memory store snapshots expose copied current state for verification", async () => {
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
      ],
    },
    () => new Date("2026-01-01T00:00:00.000Z"),
  );
  const before = store.snapshot();
  const opened = await store.createIncident({
    serviceId: 1,
    title: "Payment latency incident",
    severity: "sev2",
  });
  await store.resolveIncident(opened.id);
  const after = store.snapshot();

  assert.equal(before.incidents.length, 0);
  assert.equal(after.incidents.length, 1);
  assert.equal(after.incidents[0]?.status, "resolved");
  assert.equal(after.incidents[0]?.resolvedAt?.toISOString(), "2026-01-01T00:00:00.000Z");

  after.services[0]!.name = "Modified copy";
  after.alerts[0]!.title = "Modified copy";
  after.incidents[0]!.createdAt.setFullYear(2000);
  const fresh = store.snapshot();
  assert.equal(fresh.services[0]?.name, "Payments");
  assert.equal(fresh.alerts[0]?.title, "High payment latency");
  assert.equal(fresh.incidents[0]?.createdAt.toISOString(), "2026-01-01T00:00:00.000Z");
});
