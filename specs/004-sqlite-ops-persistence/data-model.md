# Data Model: Persistência Real de Operações

## Overview

O SQLite mantém quatro entidades operacionais. `services` é a referência de alertas e
incidentes; `runbooks` é indexado pelo slug do serviço e permanece independente da tabela
`services` porque o cenário exige um runbook `auth`, mas conserva exatamente cinco serviços.

## Entities

### Service (`services`)

| Field | Type | Constraints |
|---|---|---|
| `id` | integer | Primary key |
| `slug` | text | Required, unique, stable domain identifier |
| `name` | text | Required |
| `tier` | text | Required; `tier-1`, `tier-2`, or `tier-3` |

Relationships: one service can have many alerts and incidents.

Validation: `tier` has both `NOT NULL` and a matching `CHECK` constraint. Existing service
IDs/slugs/names remain unchanged; each fixture row receives one valid tier.

### Alert (`alerts`)

| Field | Type | Constraints |
|---|---|---|
| `id` | integer | Primary key |
| `service_id` | integer | Required; references `services.id` |
| `seed_key` | text | Required, unique |
| `status` | text | Required; `firing` or `resolved` |
| `severity` | text | Required; `critical`, `high`, `medium`, or `low` |
| `title` | text | Required |

Validation: `status` and `severity` have `NOT NULL` and `CHECK` constraints.

### Incident (`incidents`)

| Field | Type | Constraints |
|---|---|---|
| `id` | integer | Primary key |
| `service_id` | integer | Required; references `services.id` |
| `title` | text | Required |
| `severity` | text | Required; canonical values `sev1`, `sev2`, `sev3`, `sev4` |
| `status` | text | Required; `open` or `resolved` |
| `created_at` | text | Required; UTC ISO-8601 |
| `resolved_at` | text or null | Null while open; UTC ISO-8601 after resolution |
| `summary` | text or null | Optional operational summary |

Validation: `severity` and `status` have `NOT NULL` and `CHECK` constraints. `resolved_at`
and `summary` are nullable. Legacy severity aliases are normalized before persistence:

| Incoming value | Stored value |
|---|---|
| `critical` | `sev1` |
| `high` | `sev2` |
| `warning` | `sev3` |
| `medium` | `sev3` |
| `low` | `sev4` |
| `sev1`–`sev4` | unchanged |

State transition: `open` → `resolved`. The first resolution sets `resolved_at`; resolving an
already resolved incident preserves its existing resolution time. Unknown IDs retain the
existing `IncidentNotFoundError` behavior.

### Runbook (`runbooks`)

| Field | Type | Constraints |
|---|---|---|
| `service_slug` | text | Primary key; non-empty |
| `content` | text | Required; non-empty fixture content |

Seeded service slugs: `checkout`, `payments`, `auth`. `service_slug` intentionally has no
foreign key to `services`; the initial five-service fixture has no `auth` service.

## Relationships

```text
services 1 ─── * alerts
services 1 ─── * incidents
runbooks (service_slug key; independent lookup)
```

## Seeded Scenario

- Five existing services, preserving IDs and slugs and adding a valid tier.
- Six existing alerts: three `firing`, three `resolved`.
- Existing Mercadinho incident rows from the mock fixture; legacy severity strings are
  canonicalized before insertion.
- One fixture runbook each for `checkout`, `payments`, and `auth`.
- Repeated seed application adds missing fixture rows but does not reset incidents already
  changed during runtime.

The fixture must live outside `data/`, because `data/` contains ignored runtime files.
