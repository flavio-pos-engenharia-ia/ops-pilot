# Data Model: OpsPilot MCP Server

## Existing domain entities

The MCP server introduces no persisted entities. It exposes the existing domain records and
service operations through an additional transport adapter.

### Alert

An existing alert associated with a service.

- **Source**: `AlertWithService` in `src/store/ops-store.ts`
- **Relevant fields**: numeric identifier, service identifier and details, status, severity,
  title, and seed key
- **`Alert.status` constraint**: `list_alerts` accepts the existing status filter (`firing`,
  `resolved`, or `all`; default `firing`) and returns the service's existing serialized alert
  results.

### Incident

An existing incident associated with a service.

- **Source**: `IncidentRecord` / `IncidentWithService` in `src/store/ops-store.ts`
- **Relevant fields**: numeric identifier, service identifier, title, canonical severity,
  status, creation and resolution timestamps, and optional summary
- **`Incident.title` constraint**: Opening requires a trimmed, non-empty title.
- **`Incident.service` constraint**: Opening requires a trimmed, non-empty slug that identifies
  an existing service.
- **`Incident.severity` constraint**: Opening requires `sev1`, `sev2`, `sev3`, `sev4`,
  `critical`, `high`, `warning`, `medium`, or `low`; the service validates and normalizes
  supported aliases before persistence.
- **`Incident.id` constraint**: Resolving requires a positive integer ID for an existing
  incident and uses the store's existing resolution behavior.

### MCP tool

A protocol-facing projection of an existing structured tool. The projection preserves that
tool's name, description, Zod input schema, handler, and serialized result; it adds no
independent domain state.

- `list_alerts`
- `open_incident`
- `resolve_incident`

## State and validation

- The MCP runtime creates one `SqliteOpsStore`, one `IncidentService`, and one set of existing
  structured tools for the process.
- The tool schemas in `src/agents/tools.ts` remain the single source of input validation and
  client-visible parameter definitions; the MCP adapter must not redeclare them.
- Existing service domain errors remain operation failures and must be represented as
  explicit MCP tool errors, not successful domain results.
- The existing store and seed data are unchanged. Test processes use an isolated database and
  close the runtime after the protocol session.
