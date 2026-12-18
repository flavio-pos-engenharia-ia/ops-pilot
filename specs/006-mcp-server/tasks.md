# Tasks: OpsPilot MCP Server

**Input**: Design documents from `specs/006-mcp-server/`

**Prerequisites**: `plan.md`, `spec.md`; `research.md`, `data-model.md`,
`contracts/mcp-tools.md`, and `quickstart.md`

**Tests**: Protocol-level tests are required by `spec.md`. Use `node:test` and the SDK client
over stdio with a temporary SQLite database; do not use external services.

**Organization**: Tasks are grouped by the three user stories in `spec.md`. Shared SDK and
test-process setup precedes story work.

## Phase 1: Setup

**Purpose**: Add the requested SDK dependency and runnable server command.

- [X] T001 Add `@modelcontextprotocol/sdk` v1 (starting at 1.32.2) and configure `mcp` as `node --env-file-if-exists=.env --import tsx src/mcp/server.ts` in `package.json` and `package-lock.json`.

---

## Phase 2: Foundational

**Purpose**: Provide a reusable, isolated test harness needed by the protocol tests.

**⚠️ CRITICAL**: Complete this phase before user-story test work.

- [X] T002 Create `src/mcp/test-helpers.ts` with a helper that launches the server as a child process using `StdioClientTransport`, assigns a temporary `OPSPILOT_DB`, connects an SDK `Client`, and reliably closes the client, process, and temporary storage.

**Checkpoint**: Dependencies and the stdio test harness are ready.

---

## Phase 3: User Story 1 - Discover alert and incident actions (Priority: P1) 🎯 MVP

**Goal**: Start the `opspilot` stdio server and let clients discover exactly the three
existing tools, without diagnostics corrupting protocol output.

**Independent Test**: Initialize an isolated SDK client session, check server identity and
the exact tool list and metadata, and complete discovery without stdout parse errors.

### Tests for User Story 1

- [X] T003 [US1] Add `src/mcp/server.test.ts` to verify initialization identifies `opspilot`, `tools/list` returns exactly `list_alerts`, `open_incident`, and `resolve_incident` with descriptions and input schemas, and no diagnostic text contaminates stdio.

### Implementation for User Story 1

- [X] T004 [US1] Implement `src/mcp/server.ts`: create one runtime with `createRuntimeOpsTools`, select and register only the three existing structured tools, and use each tool's name, description, Zod schema, and `invoke` handler; cite `data-model.md` definitions for `Alert.status`, `Incident.title`, `Incident.service`, `Incident.severity`, and `Incident.id` rather than duplicating their constraints. Set server identity to `opspilot`, connect `StdioServerTransport`, convert tool failures to explicit MCP error results, keep diagnostics on stderr only, and close the runtime on shutdown.

**Checkpoint**: The process starts over stdio and advertises the exact shared tool contracts.

---

## Phase 4: User Story 2 - Consult alerts (Priority: P1)

**Goal**: Retrieve alert results through the MCP server using the existing filter behavior.

**Independent Test**: Call `list_alerts` through an isolated client session and verify its
default and explicit status-filter results match the seeded OpsPilot store.

### Tests for User Story 2

- [X] T005 [P] [US2] Add `src/mcp/list-alerts.test.ts` to call `list_alerts` through `StdioClientTransport` and verify the default `firing` results, the `all` results, and JSON text content from the existing tool.

**Checkpoint**: Alert queries are usable through MCP and preserve existing results.

---

## Phase 5: User Story 3 - Open and resolve incidents (Priority: P1)

**Goal**: Perform incident operations through MCP while preserving existing validation,
domain behavior, and explicit error reporting.

**Independent Test**: Open an incident, resolve it by returned ID, and verify invalid inputs
or domain failures are MCP errors and do not apply invalid changes.

### Tests for User Story 3

- [X] T006 [P] [US3] Add `src/mcp/incident-tools.test.ts` to open an incident and resolve it through the protocol, then verify invalid input or an unknown service/incident produces an MCP error without a successful-looking result.

**Checkpoint**: Both incident mutations are available through MCP and failures remain explicit.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Keep run instructions and repository quality gates aligned with the finished
server.

- [X] T007 Update `specs/006-mcp-server/quickstart.md` with the runnable `mcp` command and test commands, then run its validation steps, `npm run typecheck`, and `npm test`; resolve MCP-related failures in the relevant source or test files.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies.
- **Foundational (Phase 2)**: Depends on T001; blocks all user-story tests.
- **User Story 1 (Phase 3)**: Depends on T002; T003 must fail before implementing T004.
- **User Story 2 (Phase 4)**: Depends on T004, which supplies the shared tool adapter.
- **User Story 3 (Phase 5)**: Depends on T004, which supplies the shared tool adapter.
- **Polish (Phase 6)**: Depends on T005 and T006.

### User Story Dependencies

- **US1 (P1)**: First increment; no dependency on another story.
- **US2 (P1)**: Uses the shared adapter from US1; its alert behavior can be tested independently.
- **US3 (P1)**: Uses the shared adapter from US1; incident behavior can be tested independently.
- **US2 and US3**: May be validated in parallel after T004 because their tests are in separate files and use isolated child processes/databases.

### Within Each User Story

- Write and run the story's test before implementing or adjusting its behavior.
- Keep server behavior delegated to existing structured tools, services, and store.
- Do not duplicate Zod constraints in MCP-only schemas.

## Parallel Opportunities

- T005 and T006 can run in parallel after T004; they modify separate test files and each starts isolated test state.
- T003 and T004 are intentionally sequential because the discovery test should fail before the server implementation.
- No other tasks are marked parallel because they share prerequisites or implementation files.

## Parallel Examples

### User Story 1

```text
T003: Add the stdio discovery test in src/mcp/server.test.ts
Then T004: Implement the server and tool registration in src/mcp/server.ts
```

### User Story 2

```text
After T004:
T005: Add the independent alert-call test in src/mcp/list-alerts.test.ts
This can run alongside T006 for User Story 3.
```

### User Story 3

```text
After T004:
T006: Add the independent incident-call test in src/mcp/incident-tools.test.ts
This can run alongside T005 for User Story 2.
```

## Implementation Strategy

### MVP First

1. Complete T001 and T002.
2. Complete User Story 1, including the failing-first discovery test and server implementation.
3. Validate server identity, exact tool discovery, and protocol-clean stdout.
4. The server exposes all three existing operations through their shared handlers; complete
   US2 and US3 tests before considering all acceptance criteria covered.

### Incremental Delivery

1. Add SDK dependency, startup script, and isolated stdio test harness.
2. Deliver server discovery and the shared three-tool adapter (US1).
3. Validate alert queries independently (US2).
4. Validate incident opening, resolution, and errors independently (US3).
5. Run quickstart, typecheck, and full test suite.

## Format Validation

All task entries use `- [ ] Tnnn`, include `[P]` only where tasks can run independently,
include story labels only for story-phase tasks, and name the relevant file path(s).

## Validation Results

- MCP protocol tests: 3/3 passed.
- `npm run typecheck`: passed.
- `npm test`: 62/63 passed. The unrelated existing Cloudflare provider-status test fails
  because its URL-matching fake expects `cloudflarestatus`, while `src/agents/tools.ts`
  currently contains `claudflarestatus`; this MCP change does not modify that code.
