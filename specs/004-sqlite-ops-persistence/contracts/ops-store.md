# OpsStore Contract

`OpsStore` is the domain persistence boundary shared by the SQLite runtime and in-memory test
adapter. Domain services depend on this contract, never on `DatabaseSync` or SQL statements.

## Records

- `ServiceRecord`: `id`, `slug`, `name`, `tier`.
- `AlertRecord`: `id`, `serviceId`, `seedKey`, `status`, `severity`, `title`.
- `AlertWithService`: alert record plus its service record.
- `IncidentRecord`: `id`, `serviceId`, `title`, canonical `severity`, `status`, `createdAt`,
  nullable `resolvedAt`, nullable `summary`.
- `IncidentWithService`: incident record plus its service record.
- `RunbookRecord`: `serviceSlug`, non-empty `content`.

## Operations

| Operation | Input | Result |
|---|---|---|
| `listAlerts` | `firing`, `resolved`, or `all` | Matching alerts with service data |
| `findServiceBySlug` | Service slug | Service or `null` |
| `createIncident` | Service, title, severity, optional summary | New open incident |
| `listIncidents` | `open`, `resolved`, or `all` | Matching incidents with service data |
| `resolveIncident` | Incident ID | Resolved incident or `null` |
| `findRunbookByService` | Service slug | Runbook or `null` |

`createIncident` accepts canonical severities and the legacy aliases listed in
[data-model.md](../data-model.md); service-layer normalization ensures only canonical severity
codes are stored. Invalid IDs, enum values, or missing required data fail explicitly.

`SqliteOpsStore` owns its `DatabaseSync` connection, initializes its idempotent schema during
construction, and exposes `close()`. Each query is a prepared statement with bound values.
The in-memory adapter implements the same contract for benchmark and unit-test scenarios.
