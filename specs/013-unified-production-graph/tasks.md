# Tasks: Unified Production Graph

**Input**: Design documents from `specs/013-unified-production-graph/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Tests are required by the project constitution. Add focused `node:test` cases first and verify they fail before implementing the corresponding behavior.

**Organization**: Tasks are grouped by user story after shared foundational work so each story can be independently validated.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel with another task in the same phase because it edits different files and has no incomplete prerequisite.
- **[Story]**: User-story label for story-phase tasks only.
- Every task names its target file path.

## Path Conventions

- Single TypeScript project: source and tests live under `src/`; feature design documents live under `specs/013-unified-production-graph/`.

## Phase 1: Setup

**Purpose**: Project initialization and shared infrastructure.

No setup tasks are needed: the project already has Node.js/TypeScript, LangGraph, LangChain, Zod, Express, `tsx`, and the `node:test` runner. No dependency or persistence changes are planned.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Make trace events node-aware and establish the event types required by every graph story.

- [X] T001 [P] Add failing assertions that strategy and sequence trace events include their source node in `src/agents/react.test.ts`, `src/agents/plan-and-execute.test.ts`, `src/agents/reflection.test.ts`, and `src/agents/trace.test.ts`.
- [X] T002 [P] Update trace fixtures and expected event objects to require a node in `src/services/chat-service.test.ts`, `src/services/chat-service.persistence.test.ts`, `src/http/server.test.ts`, `src/bench.test.ts`, and `src/controllers/arena-controller.test.ts`.
- [X] T003 Define graph-node names and require `node` on every trace event; add `context` and `route` event variants in `src/agents/types.ts`, following `data-model.md` fields `Evento de trace.type`, `Evento de trace.node`, `Evento de trace.sequence`, `Rota e decisão.route`, `Rota e decisão.reason`, and `Rota e decisão.source`.
- [X] T004 [P] Add source-node attribution to existing ReAct, plan-and-execute, reflection, and context-summary event producers in `src/agents/react.ts`, `src/agents/plan-and-execute.ts`, `src/agents/reflection.ts`, and `src/services/chat-service.ts`, following `data-model.md` field `Evento de trace.node`.
- [X] T005 [P] Preserve node metadata through sequencing and handle the `context` and `route` event variants in `src/agents/trace.ts`, following `data-model.md` fields `Evento de trace.type`, `Evento de trace.node`, and `Evento de trace.sequence`.

**Checkpoint**: Existing trace producers and fixtures compile with required node attribution; graph stories can build on the shared trace contract.

---

## Phase 3: User Story 1 - Processar conversas com estratégia adequada (Priority: P1) 🎯 MVP

**Goal**: Automatically choose a supported strategy from context, execute it, and return a response through the unified graph.

**Independent Test**: With a deterministic router and fake strategies, submit a chat without `strategy`; verify the context reaches the graph, a supported route and reason are selected, the corresponding strategy runs, and a response is returned.

### Tests for User Story 1

- [X] T006 [P] [US1] Add a failing registry test that verifies all three graph strategies are available without eagerly creating a model in `src/agents/index.test.ts`.
- [X] T007 [P] [US1] Add deterministic graph tests for context preparation, each automatic route, structured route/reason validation, strategy execution, response, and metrics in `src/agents/production-graph.test.ts`.
- [X] T008 [P] [US1] Add a `ChatService` integration test for automatic graph selection, existing conversation context, and returned answer/metrics in `src/services/chat-service.test.ts`.

### Implementation for User Story 1

- [X] T009 [P] [US1] Register the existing `react`, `plan-and-execute`, and `reflect:react` strategies in `src/agents/index.ts`, with route names matching `data-model.md` field `Rota e decisão.route`.
- [X] T010 [P] [US1] Implement the context-router-strategy-response `StateGraph`, structured `{ route, reason }` selection, decision-table prompt, conditional edges, and route/context/response events in `src/agents/production-graph.ts`; validate `data-model.md` fields `Estado do grafo.context`, `Estado do grafo.contextBreakdown`, `Estado do grafo.route`, `Estado do grafo.routeSource`, `Estado do grafo.reason`, `Estado do grafo.result`, `Estado do grafo.answer`, `Estado do grafo.trace`, `Estado do grafo.metrics`, `Rota e decisão.route`, `Rota e decisão.reason`, `Rota e decisão.source`, and `Evento de trace.node`.
- [X] T011 [US1] Invoke the production graph from `ChatService`, pass loaded context sources, preserve timeout and summary handling, and combine graph metrics and response in `src/services/chat-service.ts`, following `data-model.md` fields `Estado do grafo.context`, `Estado do grafo.contextBreakdown`, `Estado do grafo.result`, `Estado do grafo.answer`, `Estado do grafo.trace`, and `Estado do grafo.metrics`.

**Checkpoint**: A chat request without an override automatically selects and executes a strategy and returns a response.

---

## Phase 4: User Story 2 - Fornecer uma estratégia explicitamente (Priority: P2)

**Goal**: Let callers override automatic selection with a supported strategy and identify that choice in the trace.

**Independent Test**: Send a request for each supported strategy; verify the selected strategy runs, the router model is not called, and the route event identifies an override. Verify an unsupported value returns an explicit error.

### Tests for User Story 2

- [X] T012 [P] [US2] Add graph and service tests proving a supported `strategy` bypasses model routing and produces an override route event in `src/agents/production-graph.test.ts` and `src/services/chat-service.test.ts`.
- [X] T013 [P] [US2] Add HTTP tests proving `/chat` accepts a supported override and returns `422` for an unsupported value without automatic fallback in `src/http/server.test.ts`.

### Implementation for User Story 2

- [X] T014 [US2] Make the router node honor the optional explicit strategy, skip the routing-model call, and record `source: "override"` with a factual reason in `src/agents/production-graph.ts`, following `data-model.md` fields `Solicitação de chat.strategy`, `Estado do grafo.route`, `Estado do grafo.routeSource`, `Estado do grafo.reason`, `Rota e decisão.route`, `Rota e decisão.reason`, and `Rota e decisão.source`.
- [X] T015 [US2] Pass `ChatRequest.strategy` into graph state, reject unsupported strategies through the existing `UnknownStrategyError`/HTTP `422` path, and preserve the `reflect` option without double-wrapping `reflect:react` in `src/services/chat-service.ts` and `src/http/server.ts`, following `data-model.md` field `Solicitação de chat.strategy`.

**Checkpoint**: Explicit strategy values override auto-routing, while absent values retain the automatic route and invalid values fail clearly.

---

## Phase 5: User Story 3 - Acompanhar o fluxo de processamento (Priority: P3)

**Goal**: Make the complete trace understandable and ensure every returned event identifies its graph node.

**Independent Test**: Request a trace for a completed chat; verify the `route` event has strategy and reason, every event has `node`, event sequence is ordered, and `includeTrace: false` still omits the HTTP trace.

### Tests for User Story 3

- [X] T016 [P] [US3] Add trace-rendering tests for node attribution and readable `context` and `route` events in `src/agents/trace.test.ts`, following `data-model.md` fields `Evento de trace.type`, `Evento de trace.node`, and `Evento de trace.sequence`.
- [X] T017 [P] [US3] Add an HTTP integration test that checks every returned event has `node`, the route event is present, and trace inclusion remains opt-in in `src/http/server.test.ts`.

### Implementation for User Story 3

- [X] T018 [US3] Include each event's node in formatted trace output and render the new `context` and `route` events in `src/agents/trace.ts`, following `data-model.md` fields `Evento de trace.type` and `Evento de trace.node`.

**Checkpoint**: The full chat trace is inspectable, node-attributed, ordered, and returned only when requested.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validate the finished feature and update runnable guidance.

- [X] T019 Run the scenarios in `specs/013-unified-production-graph/quickstart.md`, then run `npm test` and `npm run typecheck`; correct regressions only in the feature's touched source and test files.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No changes required; project dependencies and test infrastructure already exist.
- **Foundational (Phase 2)**: Starts with T001 and T002; T003 follows both. T004 and T005 depend on T003 and can then run in parallel. This phase blocks all user stories.
- **User Story 1 (Phase 3)**: Depends on the foundation. Tests T006-T008 can run in parallel; T009 and T010 follow their matching tests and can run in parallel; T011 depends on both implementations and its service test.
- **User Story 2 (Phase 4)**: Depends on User Story 1. Tests T012 and T013 can run in parallel; T014 follows the graph tests; T015 follows the HTTP tests and graph override implementation.
- **User Story 3 (Phase 5)**: Depends on the graph and override flows. Tests T016 and T017 can run in parallel; T018 follows the trace-rendering test.
- **Polish (Phase 6)**: T019 follows all desired stories.

### User Story Dependencies

- **User Story 1 (P1)**: Can start after Phase 2; delivers automatic routing and response as the MVP.
- **User Story 2 (P2)**: Depends on User Story 1 because it overrides the graph router and uses its route event.
- **User Story 3 (P3)**: Depends on User Stories 1 and 2 for end-to-end validation of automatic and override traces; the foundational node-aware type work is already complete.

### Within Each User Story

- Add the focused tests before implementation and verify they fail for the missing behavior.
- Keep graph construction in `src/agents/`, chat lifecycle in `src/services/`, and transport behavior in `src/http/`.
- Preserve existing persistence, error translation, timeout, and optional trace response behavior.

### Parallel Opportunities

- T001 and T002 edit separate test groups and can run in parallel.
- After T003, T004 and T005 edit separate source files and can run in parallel.
- In User Story 1, T006, T007, and T008 use separate test files; after they pass, T009 and T010 can be implemented in parallel.
- In User Story 2, T012 and T013 can be written in parallel.
- In User Story 3, T016 and T017 can be written in parallel.

## Parallel Examples

### User Story 1

```text
Task: T006 strategy-registry tests in src/agents/index.test.ts
Task: T007 automatic graph tests in src/agents/production-graph.test.ts
Task: T008 ChatService integration tests in src/services/chat-service.test.ts
```

### User Story 2

```text
Task: T012 graph/service override tests in src/agents/production-graph.test.ts and src/services/chat-service.test.ts
Task: T013 HTTP override and invalid-strategy tests in src/http/server.test.ts
```

### User Story 3

```text
Task: T016 trace formatting tests in src/agents/trace.test.ts
Task: T017 complete trace HTTP tests in src/http/server.test.ts
```

## Implementation Strategy

### MVP First (User Story 1)

1. Complete Phase 2 so all existing trace sources satisfy the node-aware contract.
2. Implement and independently test User Story 1 automatic context-to-strategy-to-response flow.
3. Stop and validate with the User Story 1 tests before adding caller overrides.

### Incremental Delivery

1. Add User Story 1 for automatic routing and response.
2. Add User Story 2 for explicit selection and invalid-value handling.
3. Add User Story 3 for readable, complete trace verification.
4. Run quickstart scenarios, `npm test`, and `npm run typecheck`.

## Notes

- `[P]` means the task can run in parallel without editing the same files or depending on incomplete work.
- `[US1]`, `[US2]`, and `[US3]` map to the prioritized stories in `spec.md`.
- The planned third route is `reflect:react`, an explicit assumption from `plan.md` and `research.md`; revisit the route registry, prompt table, contract, and tests if the intended strategy differs.
