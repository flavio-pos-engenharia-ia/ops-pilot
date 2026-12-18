# Operations Tools Contract

Tools are structured operations exposed to the reasoning agent. Every Zod input field has a
`.describe()` value. Descriptions state purpose, invocation conditions, preconditions, field
meaning, accepted enums/defaults, and expected result or side effect.

| Tool | Input | Behavior |
|---|---|---|
| `list_alerts` | `status`: `firing` \| `resolved` \| `all`, default `firing` | Return matching alerts and service details |
| `open_incident` | `title`, `service`, `severity`; severity accepts `sev1`–`sev4` and legacy aliases | Open an incident for a known service; normalize legacy severity before persistence |
| `resolve_incident` | Positive integer `id` | Resolve the identified incident; unknown ID is an explicit error |
| `list_incidents` | `status`: `open` \| `resolved` \| `all`, default `open` | Return incidents matching the requested state and service details |
| `get_runbook` | Non-empty service slug | Return that service's runbook or an explicit not-found result |

## Invocation guidance

- `open_incident` is for an explicit request to register a new incident or to record a
  confirmed incident. Do not call it merely to answer questions about current alerts or
  service state.
- `list_alerts` answers questions about firing/recovered alerts; it does not create incidents.
- `list_incidents` defaults to open incidents. Use `all` only when the caller asks for both
  open and resolved records.
- `resolve_incident` changes incident state; do not invoke it based only on an alert resolving.
- `get_runbook` retrieves only the requested service's procedure; it must not substitute a
  different service's runbook when no match exists.

Tool results remain JSON-serializable records or explicit domain errors. No tool may silently
return an empty success-shaped substitute for an invalid service or incident.
