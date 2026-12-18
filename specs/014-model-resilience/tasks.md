# Tasks: Resiliência de Modelo

**Input**: Design documents from `/specs/014-model-resilience/`

**Prerequisites**: [plan.md](./plan.md) (required), [spec.md](./spec.md) (required for user stories), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/chat-api.md](./contracts/chat-api.md), [quickstart.md](./quickstart.md)

**Tests**: Automated `node:test` tests are explicitly required by `spec.md` (`FR-010`) and the project constitution (Principle III). Write focused tests first in each phase and confirm they fail before implementing the corresponding behavior.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`[US1]`, `[US2]`, `[US3]`)
- Include exact file paths in descriptions

## Path Conventions

- **Single TypeScript project**: configuration template in `.env.example`, source and `node:test` suites under `src/`, design artifacts under `specs/014-model-resilience/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Environment template configuration for the reserve model.

- [X] T001 Document `OPENROUTER_MODEL_FALLBACK=` alongside existing OpenRouter variables in `.env.example`, following `contracts/chat-api.md` and `data-model.md` field `ModelEnvironmentConfig.OPENROUTER_MODEL_FALLBACK`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared domain error, trace event contract, and trace formatting prerequisites required before implementing user stories.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T002 [P] Add failing unit tests for sequencing and human-readable formatting of `fallback` trace events in `src/agents/trace.test.ts`.
- [X] T003 [P] Define `ModelUnavailableError` in `src/services/domain-errors.ts`, following `data-model.md` fields `ModelUnavailableError.name`, `ModelUnavailableError.code`, `ModelUnavailableError.message`, and `ModelUnavailableError.cause`.
- [X] T004 [P] Add the `fallback` event variant to `TraceEventDraft` and optional `modelUsed` to `StrategyMetrics` in `src/agents/types.ts`, following `data-model.md` fields `Evento de trace fallback.type`, `Evento de trace fallback.node`, `Evento de trace fallback.sequence`, `Evento de trace fallback.fromModel`, `Evento de trace fallback.toModel`, `Evento de trace fallback.reason`, and `ChatMetrics.modelUsed`.
- [X] T005 Render the `fallback` event variant in `formatTrace` while preserving node and sequence metadata in `src/agents/trace.ts` (depends on T002, T004), following `data-model.md` fields `Evento de trace fallback.type`, `Evento de trace fallback.node`, `Evento de trace fallback.sequence`, `Evento de trace fallback.fromModel`, `Evento de trace fallback.toModel`, and `Evento de trace fallback.reason`.

**Checkpoint**: Foundation ready — `ModelUnavailableError`, `TraceEventDraft` (`fallback`), `StrategyMetrics.modelUsed`, and `formatTrace` compile and pass `src/agents/trace.test.ts`.

---

## Phase 3: User Story 1 - Manter o atendimento com nova tentativa e modelo reserva (Priority: P1) 🎯 MVP

**Goal**: Validate `OPENROUTER_MODEL_FALLBACK`, retry transient failures on the primary model via `withRetry`, and automatically switch to the reserve model via `withFallbacks([reserva])` across direct `invoke`, `bindTools`, and `withStructuredOutput` calls.

**Independent Test**: Run `node --import tsx --test src/agents/model.test.ts src/agents/production-graph.test.ts` with deterministic fake primary/reserve models: verify missing/blank `OPENROUTER_MODEL_FALLBACK` fails validation, transient primary failure recovers on retry without calling reserve, and exhausted primary retries automatically complete through the reserve model.

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T006 [P] [US1] Add failing unit tests for `OPENROUTER_MODEL_FALLBACK` validation, primary retry recovery without reserve activation, and automatic reserve fallback across `invoke`, `bindTools`, and `withStructuredOutput` in `src/agents/model.test.ts`.
- [X] T007 [P] [US1] Add failing graph tests verifying automatic routing and strategy execution complete when the primary model exhausts its retries and the reserve model responds via `modelFactory` in `src/agents/production-graph.test.ts`.

### Implementation for User Story 1

- [X] T008 [US1] Implement `parseModelConfig`, `ResilientChatModel extends BaseChatModel` (`withRetry` on primary + `withFallbacks([reserve])` across `_generate`, `bindTools`, and `withStructuredOutput`, with `maxRetries: 0` on underlying `ChatOpenAI` clients), and `AsyncLocalStorage`/`WeakMap` resilience scopes in `src/agents/model.ts` (depends on T006), following `data-model.md` fields `ModelEnvironmentConfig.OPENROUTER_API_KEY`, `ModelEnvironmentConfig.OPENROUTER_MODEL`, `ModelEnvironmentConfig.OPENROUTER_MODEL_FALLBACK`, `CreateModelOptions.maxPrimaryAttempts`, and `CreateModelOptions.clientFactory`.
- [X] T009 [US1] Accept optional `modelFactory` in `GraphDependencies` for `automaticRouter` in `src/agents/production-graph.ts` and bind `() => createModel(environment)` across runtime dependencies in `src/http/server.ts` (depends on T007, T008).

**Checkpoint**: User Story 1 is functional and independently testable — primary retries and reserve fallback work end-to-end across all `BaseChatModel` invocation modes.

---

## Phase 4: User Story 2 - Auditar o acionamento do reserva e o modelo utilizado (Priority: P2)

**Goal**: Emit node-attributed `fallback` events in `trace` whenever synchronous processing switches to the reserve model, and expose `metrics.modelUsed` in `ChatService` and `POST /chat`.

**Independent Test**: Run `node --import tsx --test src/agents/production-graph.test.ts src/services/chat-service.test.ts src/http/server.test.ts`: confirm primary direct/retry success reports primary in `metrics.modelUsed` with no `fallback` event, reserve activation reports reserve in `metrics.modelUsed` and emits a node-attributed `fallback` event when `includeTrace: true`, and `trace` remains omitted by default.

### Tests for User Story 2

- [X] T010 [P] [US2] Add failing graph and strategy tests checking chronological, node-attributed `fallback` trace events (`router`, `react`, `plan-and-execute`, `reflect:react`) and absence of `fallback` on primary retry recovery in `src/agents/production-graph.test.ts`, `src/agents/react.test.ts`, `src/agents/plan-and-execute.test.ts`, and `src/agents/reflection.test.ts`.
- [X] T011 [P] [US2] Add failing service tests for `metrics.modelUsed` (primary vs reserve across single- and multi-call turns, summarizer `context` fallback event, and isolation from background `learningReflector`) in `src/services/chat-service.test.ts`.
- [X] T012 [P] [US2] Update HTTP `metrics` expectations and add failing `POST /chat` contract tests for `metrics.modelUsed` and opt-in `fallback` trace events (`includeTrace: true` vs default omitted `trace`) in `src/http/server.test.ts`.

### Implementation for User Story 2

- [X] T013 [P] [US2] Wrap synchronous model calls with node-scoped resilience observers and emit chronological `fallback` trace drafts in `src/agents/production-graph.ts`, `src/agents/react.ts`, `src/agents/plan-and-execute.ts`, and `src/agents/reflection.ts` (depends on T010), following `data-model.md` fields `Evento de trace fallback.type`, `Evento de trace fallback.node`, `Evento de trace fallback.fromModel`, `Evento de trace fallback.toModel`, and `Evento de trace fallback.reason`.
- [X] T014 [P] [US2] Open turn-level and `"context"` summarization resilience scopes, prepend summarizer `fallback` events, and compute `metrics.modelUsed` in `src/services/chat-service.ts` (depends on T011), following `data-model.md` fields `ChatMetrics.llmCalls`, `ChatMetrics.historyMessages`, `ChatMetrics.promptTokens`, `ChatMetrics.modelUsed`, `ChatMetrics.contextBreakdown`, and `Evento de trace fallback.node`.
- [X] T015 [US2] Serialize `metrics.modelUsed` in `POST /chat` `200` responses in `src/controllers/chat-controller.ts` and inject validated `primaryModel` from `startServer` into `createChatApp` in `src/http/server.ts` (depends on T012, T013, T014), following `contracts/chat-api.md` and `data-model.md` fields `ChatMetrics.latencySeconds`, `ChatMetrics.modelUsed`, and `ModelEnvironmentConfig.OPENROUTER_MODEL`.

**Checkpoint**: User Stories 1 and 2 work independently — `metrics.modelUsed` and node-attributed `fallback` trace events accurately reflect primary vs reserve execution.

---

## Phase 5: User Story 3 - Sinalizar indisponibilidade quando nenhum modelo responder (Priority: P2)

**Goal**: Throw `ModelUnavailableError` when both the primary model (after retries) and the reserve model fail, prevent partial assistant message persistence, preserve `504`/`500` boundaries, and return sanitized HTTP `503` (`MODEL_UNAVAILABLE`) on `POST /chat`.

**Independent Test**: Run `node --import tsx --test src/agents/model.test.ts src/services/chat-service.test.ts src/http/server.test.ts`: simulate failure of all primary attempts and the reserve model and confirm `POST /chat` returns `503` (`MODEL_UNAVAILABLE`) with zero secret/provider diagnostic leakage and no assistant message stored.

### Tests for User Story 3

- [X] T016 [P] [US3] Add failing unit tests verifying `createModel` throws `ModelUnavailableError` when both primary retries and reserve fail (while preserving cancellation when `AbortSignal` is already aborted) in `src/agents/model.test.ts`.
- [X] T017 [P] [US3] Add failing service tests verifying `ModelUnavailableError` propagates from summarization, routing, and strategy execution without saving an assistant message (and background learning failure remains safely contained) in `src/services/chat-service.test.ts`.
- [X] T018 [P] [US3] Add failing HTTP tests verifying `POST /chat` maps `ModelUnavailableError` to sanitized `503` (`MODEL_UNAVAILABLE`) while preserving `504` timeout and `500` unexpected internal error handling in `src/http/server.test.ts`.

### Implementation for User Story 3

- [X] T019 [US3] Catch terminal failure of `primaryWithRetry.withFallbacks([reserve])` and throw `ModelUnavailableError` when the request `AbortSignal` is not aborted in `src/agents/model.ts` (depends on T016), following `data-model.md` fields `ModelUnavailableError.name`, `ModelUnavailableError.code`, `ModelUnavailableError.message`, and `ModelUnavailableError.cause`.
- [X] T020 [US3] Rethrow `ModelUnavailableError` from synchronous summarization and graph invocation prior to assistant message persistence in `src/services/chat-service.ts` and translate `ModelUnavailableError` to sanitized HTTP `503` (`MODEL_UNAVAILABLE`) in `src/http/server.ts` (depends on T017, T018, T019), following `contracts/chat-api.md` and `data-model.md` fields `ModelUnavailableError.code` and `ModelUnavailableError.message`.

**Checkpoint**: All user stories (US1, US2, US3) are independently functional and tested.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: End-to-end validation across all repository quality gates.

- [X] T021 Execute the validation suite in `specs/014-model-resilience/quickstart.md`, then run `npm test` and `npm run typecheck`, resolving any regressions in touched files under `src/`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately (`T001`).
- **Foundational (Phase 2)**: Can run after or alongside Setup; `T002`, `T003`, and `T004` run in parallel, followed by `T005`. **BLOCKS all user stories.**
- **User Story 1 (Phase 3 - P1 MVP)**: Depends on Phase 2 (`T003`, `T004`). Establishes `ResilientChatModel` and resilience execution scopes in `src/agents/model.ts`.
- **User Story 2 (Phase 4 - P2)**: Depends on Phase 2 and User Story 1 (`T008` resilience scopes in `src/agents/model.ts`).
- **User Story 3 (Phase 5 - P2)**: Depends on Phase 2 (`T003` `ModelUnavailableError`) and User Story 1 (`T008` resilient pipeline in `src/agents/model.ts`); can proceed in parallel with or immediately after User Story 2 (coordinating shared edits in `src/services/chat-service.ts` and `src/http/server.ts`).
- **Polish (Phase 6)**: Depends on completion of User Stories 1, 2, and 3 (`T021`).

### User Story Dependencies

- **User Story 1 (P1)**: Independent after Foundational — delivers automatic primary retry and reserve fallback.
- **User Story 2 (P2)**: Builds on `ResilientChatModel` from US1 to surface `fallback` trace events and `metrics.modelUsed`.
- **User Story 3 (P2)**: Builds on `ResilientChatModel` from US1 and `ModelUnavailableError` from Phase 2 to translate total model exhaustion into HTTP `503`.

### Within Each User Story

- Write tests first and verify they fail for the expected missing behavior before implementing.
- Keep `withRetry` + `withFallbacks` mechanics in `src/agents/model.ts`, lifecycle/metrics aggregation in `src/services/chat-service.ts`, and HTTP serialization/status translation in `src/controllers/chat-controller.ts` and `src/http/server.ts`.
- Never read or modify `.env` (Constitution Principle IV).

### Parallel Opportunities

- **Foundational**: `T002`, `T003`, and `T004` touch separate files (`src/agents/trace.test.ts`, `src/services/domain-errors.ts`, `src/agents/types.ts`).
- **User Story 1**: `T006` and `T007` touch separate test files (`src/agents/model.test.ts`, `src/agents/production-graph.test.ts`).
- **User Story 2**: `T010`, `T011`, and `T012` touch disjoint test suites; `T013` (agent strategy files) and `T014` (`src/services/chat-service.ts`) also touch disjoint implementation files.
- **User Story 3**: `T016`, `T017`, and `T018` touch separate test files (`src/agents/model.test.ts`, `src/services/chat-service.test.ts`, `src/http/server.test.ts`).

---

## Parallel Example: User Story 1

```bash
# Launch User Story 1 failing tests together:
Task: "T006 [US1] Model factory resilience tests in src/agents/model.test.ts"
Task: "T007 [US1] Production graph fallback routing tests in src/agents/production-graph.test.ts"
```

## Parallel Example: User Story 2

```bash
# Launch User Story 2 failing tests together:
Task: "T010 [US2] Node-attributed fallback trace tests in src/agents/production-graph.test.ts, src/agents/react.test.ts, src/agents/plan-and-execute.test.ts, and src/agents/reflection.test.ts"
Task: "T011 [US2] ChatService modelUsed and summarizer fallback tests in src/services/chat-service.test.ts"
Task: "T012 [US2] HTTP /chat modelUsed and opt-in fallback trace tests in src/http/server.test.ts"

# Launch User Story 2 agent and service implementations together:
Task: "T013 [US2] Node-scoped resilience observers in src/agents/production-graph.ts, src/agents/react.ts, src/agents/plan-and-execute.ts, and src/agents/reflection.ts"
Task: "T014 [US2] Turn/context scopes and metrics.modelUsed calculation in src/services/chat-service.ts"
```

## Parallel Example: User Story 3

```bash
# Launch User Story 3 failing tests together:
Task: "T016 [US3] Total model failure tests in src/agents/model.test.ts"
Task: "T017 [US3] Non-persistence on ModelUnavailableError tests in src/services/chat-service.test.ts"
Task: "T018 [US3] HTTP 503 MODEL_UNAVAILABLE tests in src/http/server.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (`T001`).
2. Complete Phase 2: Foundational (`T002`–`T005`).
3. Complete Phase 3: User Story 1 (`T006`–`T009`).
4. **STOP and VALIDATE**: Run `node --import tsx --test src/agents/model.test.ts src/agents/production-graph.test.ts` to verify primary retry and reserve fallback independently.

### Incremental Delivery

1. Setup + Foundational → shared types, `ModelUnavailableError`, and trace formatting ready.
2. Add User Story 1 → resilient `createModel` (`withRetry` + `withFallbacks`) operational (MVP).
3. Add User Story 2 → full auditability via `fallback` trace events and `metrics.modelUsed`.
4. Add User Story 3 → explicit, sanitized HTTP `503` (`MODEL_UNAVAILABLE`) when all models fail.
5. Run Phase 6 (`T021`) → `quickstart.md`, `npm test`, and `npm run typecheck` all green.
