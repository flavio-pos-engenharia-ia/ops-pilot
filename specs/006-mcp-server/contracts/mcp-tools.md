# MCP Tool Contract

The server identifies itself as `opspilot` during protocol initialization and exposes exactly
the three tools below. Client-visible descriptions and input schemas are sourced from the
existing structured tools in `src/agents/tools.ts`; this document summarizes their current
contract and is not a second schema definition.

## `list_alerts`

- **Purpose**: List alerts matching the requested status.
- **Input**:
  - `status`: optional enum `firing | resolved | all`; defaults to `firing`.
- **Result**: Existing alert results serialized as JSON text.
- **Failure**: Invalid input or a service/store failure is an explicit tool error.

## `open_incident`

- **Purpose**: Open an incident for an existing service.
- **Input**:
  - `title`: required non-empty, trimmed string.
  - `service`: required non-empty, trimmed existing service slug.
  - `severity`: required enum `sev1 | sev2 | sev3 | sev4 | critical | high | warning | medium | low`.
- **Result**: Existing created incident serialized as JSON text, with aliases normalized by
  the service.
- **Failure**: Invalid input, unknown service, invalid severity, or a store failure is an
  explicit tool error.

## `resolve_incident`

- **Purpose**: Resolve an incident by ID.
- **Input**:
  - `id`: required positive integer.
- **Result**: Existing resolved incident serialized as JSON text.
- **Failure**: Invalid input, unknown incident, or a store failure is an explicit tool error.

## Transport and output

- Transport: stdio.
- Stdout: protocol messages only; no startup, request, or shutdown diagnostics.
- Stderr: diagnostics and startup/shutdown failures.
- `tools/list` returns the three names above and their existing descriptions and schemas.
- `tools/call` uses the existing tool handler and returns its result as MCP text content.
  Failures are marked as tool errors and do not masquerade as successful domain results.

## Scope

No other existing agent tools are exposed. No HTTP, network service, external credentials, or
additional authorization mechanism is introduced by this contract.
