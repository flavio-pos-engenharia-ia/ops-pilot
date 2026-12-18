import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { seedMercadinho } from "./seed-mercadinho.js";
import { SqliteOpsStore } from "./sqlite-ops-store.js";

test("SQLite store initializes repeatedly and preserves records after reopening", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "opspilot-sqlite-"));
  const path = join(directory, "nested", "ops.db");
  context.after(async () => rm(directory, { recursive: true, force: true }));

  const first = new SqliteOpsStore(path);
  await seedMercadinho(first);
  await first.createIncident({
    serviceId: 3,
    title: "Persistent payment incident",
    severity: "sev2",
  });
  const firstCount = Number(
    first._db.prepare("SELECT COUNT(*) AS count FROM incidents").get()?.count,
  );
  first.close();

  const reopened = new SqliteOpsStore(path);
  await seedMercadinho(reopened);
  const incidents = await reopened.listIncidents("all");

  assert.equal(incidents.length, firstCount);
  assert.ok(incidents.some(({ title }) => title === "Persistent payment incident"));
  assert.equal((await reopened.listAlerts("all")).length, 6);
  reopened.close();
});

test("SQLite store supports isolated in-memory databases and idempotent fixture seeding", async () => {
  const store = new SqliteOpsStore(":memory:");
  const isolated = new SqliteOpsStore(":memory:");
  try {
    await seedMercadinho(store);
    await seedMercadinho(store);
    store._db
      .prepare("UPDATE incidents SET status = 'resolved', resolved_at = ? WHERE id = ?")
      .run("2026-01-01T00:00:00.000Z", 1);
    await seedMercadinho(store);

    const alerts = await store.listAlerts("all");
    const incidents = await store.listIncidents("all");
    const serviceSlugs = new Set(alerts.map(({ service }) => service.slug));

    assert.equal(serviceSlugs.size, 5);
    assert.equal(alerts.length, 6);
    assert.equal(alerts.filter(({ status }) => status === "firing").length, 3);
    assert.equal(alerts.filter(({ status }) => status === "resolved").length, 3);
    assert.equal(incidents.length, 7);
    assert.equal(incidents.find(({ id }) => id === 1)?.status, "resolved");
    assert.equal(incidents.find(({ id }) => id === 1)?.resolvedAt?.toISOString(), "2026-01-01T00:00:00.000Z");
    assert.deepEqual(
      (await store.findRunbookByService("checkout"))?.serviceSlug,
      "checkout",
    );
    assert.equal(await store.findRunbookByService("unknown"), null);
    assert.equal((await isolated.listAlerts("all")).length, 0);
  } finally {
    store.close();
    isolated.close();
  }
});

test("SQLite schema rejects invalid or missing required values and missing service relations", () => {
  const store = new SqliteOpsStore(":memory:");
  try {
    const insertService = store._db.prepare(
      "INSERT INTO services (id, slug, name, tier) VALUES (?, ?, ?, ?)",
    );
    assert.throws(() => insertService.run(1, "bad", "Bad", "tier-4"));
    assert.throws(() => insertService.run(1, "bad", "Bad", null));
    assert.throws(() => insertService.run(1, "bad", null, "tier-1"));
    insertService.run(1, "checkout", "Checkout", "tier-1");

    const insertAlert = store._db.prepare(
      `INSERT INTO alerts (id, service_id, seed_key, status, severity, title)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    assert.throws(() =>
      insertAlert.run(1, 1, "bad-status", "open", "critical", "Bad status"),
    );
    assert.throws(() =>
      insertAlert.run(2, 1, "bad-severity", "firing", "sev1", "Bad severity"),
    );
    assert.throws(() =>
      insertAlert.run(3, 99, "bad-service", "firing", "critical", "Unknown service"),
    );
    assert.throws(() =>
      insertAlert.run(4, 1, "missing-title", "firing", "critical", null),
    );

    const insertIncident = store._db.prepare(
      `INSERT INTO incidents
       (id, service_id, title, severity, status, created_at, resolved_at, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    assert.throws(() =>
      insertIncident.run(1, 1, "Bad severity", "critical", "open", "2026-01-01T00:00:00.000Z", null, null),
    );
    assert.throws(() =>
      insertIncident.run(2, 1, "Bad status", "sev1", "mitigated", "2026-01-01T00:00:00.000Z", null, null),
    );
    assert.throws(() =>
      insertIncident.run(3, 1, null, "sev1", "open", "2026-01-01T00:00:00.000Z", null, null),
    );
    assert.throws(() =>
      insertIncident.run(4, 99, "Unknown service", "sev1", "open", "2026-01-01T00:00:00.000Z", null, null),
    );

    const insertRunbook = store._db.prepare(
      "INSERT INTO runbooks (service_slug, content) VALUES (?, ?)",
    );
    assert.throws(() => insertRunbook.run("", "Fixture"));
    assert.throws(() => insertRunbook.run("checkout", null));
  } finally {
    store.close();
  }
});
