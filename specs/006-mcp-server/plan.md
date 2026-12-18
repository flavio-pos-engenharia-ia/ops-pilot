# Implementation Plan: OpsPilot MCP Server

**Branch**: `006-mcp-server` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/006-mcp-server/spec.md`

## Summary

Expose the existing OpsPilot alert and incident tools to MCP clients over stdio. The MCP
adapter will use the existing structured tools created by `createOpsTools`, preserving their
Zod input schemas, descriptions, handlers, service behavior, and shared `OpsStore`. A single
SQLite-backed runtime will be created and closed with the server lifecycle. Add an `npm run
mcp` script that loads optional `.env` values through Node's native env-file support before
starting the TypeScript entry point. Protocol output will be the only content on stdout;
diagnostics will use stderr.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, strict mode

**Primary Dependencies**: `@modelcontextprotocol/sdk` v1 (starting at 1.32.2),
existing `@langchain/core`, Zod 4, and `tsx`

**Storage**: Existing SQLite `SqliteOpsStore` implementing `OpsStore`; no schema changes

**Testing**: `node:test` through `tsx`; SDK `Client` with `StdioClientTransport` for a
protocol-level startup and tool-discovery test using an isolated SQLite database

**Target Platform**: Node.js 24 environments that support the stdio MCP transport

**Project Type**: TypeScript Node.js service with a stdio entry point

**Performance Goals**: No new latency target; tool execution continues to follow the existing
OpsPilot service behavior

**Constraints**: Expose only `list_alerts`, `open_incident`, and `resolve_incident`; preserve
the current tool schemas and behavior; use one store/runtime; stdout is protocol-only and
diagnostics go to stderr; load optional environment configuration using the project's native
Node.js env-file convention

**Scale/Scope**: One local MCP server process and the three specified tools; no new persistence
model, remote service, or tool behavior

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Assessment |
|---|---|---|
| I. Layered architecture and contracts | MCP is an edge adapter and delegates through the existing tools, service, and store; it does not introduce a parallel business-logic path. | PASS |
| II. Boundary validation | Reuse the Zod schemas attached to the existing structured tools; invalid requests remain rejected at the tool boundary. | PASS |
| III. Tests and quality | Add a focused `node:test` protocol test using isolated storage; run typecheck and tests before implementation is considered complete. | PASS |
| IV. Security and secrets | No credentials are required; optional environment values use native Node.js env loading. Never emit diagnostics or secrets on protocol stdout. | PASS |
| V. Simplicity and controlled effects | Adapt existing tools and one runtime/store; avoid new persistence or duplicated schemas. Isolate process and store lifecycle at startup/shutdown. | PASS |

No constitution violations identified.

## Project Structure

### Documentation (this feature)

```text
specs/006-mcp-server/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    └── mcp-tools.md
```

### Source Code (repository root)

```text
src/
├── agents/
│   └── tools.ts                 # Existing schemas, descriptions, and tool handlers
├── mcp/
│   ├── server.ts                # MCP stdio entry point and tool adapter
│   └── server.test.ts           # Isolated protocol startup/discovery coverage
├── services/
│   └── incident-service.ts      # Existing business operations
└── store/
    ├── ops-store.ts             # Existing persistence contract
    └── sqlite-ops-store.ts      # Existing SQLite implementation
```

**Structure Decision**: Add a small MCP adapter and its test under `src/mcp/`, while
reusing the current `src/agents/tools.ts` definitions and service/store composition. Keep the
MCP protocol contract in `specs/006-mcp-server/contracts/`; no new layers or database
entities are required.

## Post-Design Constitution Check

**Gate: PASS.** The design continues to route requests through the existing structured tools,
service, and store; keeps Zod schemas authoritative; adds isolated protocol-level tests; and
confines process I/O to the server boundary. No new persistence, credentials, or parallel
business rules are introduced.

## Complexity Tracking

No constitution violations require justification.
