# Tasks: Trace Persistido e Logs Estruturados

**Input**: Design documents from `/specs/015-persisted-trace-logs/`

**Prerequisites**: [plan.md](./plan.md) (required), [spec.md](./spec.md) (required for user stories), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/requests-and-trace-api.md](./contracts/requests-and-trace-api.md), [quickstart.md](./quickstart.md)

**Tests**: Automated `node:test` suites are explicitly required by `spec.md` (`FR-011`) and the project constitution (Principle III). Write the failing tests first in each user story phase and confirm they fail before implementing the corresponding production code.

**Organization**: Tasks are grouped by user story to enable independent implementation, verification, and incremental delivery.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`[US1]`, `[US2]`, `[US3]`)
- Include exact file paths in descriptions

## Path Conventions

- **Single TypeScript ESM project**: production modules and co-located `*.test.ts` suites under `src/`, feature design artifacts under `specs/015-persisted-trace-logs/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Shared HTTP metrics serializer and observability module layout required by the implementation plan.

- [X] T001 Extract and export a pure `toPublicChatMetrics` helper in `src/controllers/chat-controller.ts` so `POST /chat` and `GET /requests/:id` share identical public `metrics` formatting (`latencyMs` to `latencySeconds` plus existing fields) per `plan.md` and `contracts/requests-and-trace-api.md`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared domain error classes, persistence contracts, Zod boundary schemas for persisted `TraceEvent` variants, and in-memory default store required before user story implementation.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T002 [P] Define `RequestNotFoundError` and `RequestTracePersistenceError` extending `DomainError` in `src/services/domain-errors.ts`, following `data-model.md` fields `RequestNotFoundError.code` and `RequestTracePersistenceError.code`.
- [X] T003 [P] Define `PersistedRequestMetrics`, `PersistedRequestRecord`, `RequestTraceStore`, the discriminated Zod `traceEventSchema` for all 10 `TraceEvent` variants, and `MemoryRequestTraceStore` (with ascending `sequence` sorting and defensive cloning) in `src/store/request-trace-store.ts`, following `data-model.md` fields `PersistedRequestMetrics.llmCalls`, `PersistedRequestMetrics.latencyMs`, `PersistedRequestMetrics.historyMessages`, `PersistedRequestMetrics.promptTokens`, `PersistedRequestMetrics.modelUsed`, `PersistedRequestMetrics.contextBreakdown`, `PersistedRequestRecord.requestId`, `PersistedRequestRecord.conversationId`, `PersistedRequestRecord.createdAt`, `PersistedRequestRecord.metrics`, and `PersistedRequestRecord.trace`.

**Checkpoint**: Foundation ready — domain errors, `RequestTraceStore`, `traceEventSchema`, and `MemoryRequestTraceStore` compile cleanly (`npm run typecheck`).

---

## Phase 3: User Story 1 - Correlacionar cada atendimento do chat por identificador único (Priority: P1) 🎯 MVP

**Goal**: Assign a unique non-empty `requestId` to every `POST /chat` request, emit `X-Request-Id` on all `/chat` responses (`200` and error responses without altering error JSON bodies), and include the identical `requestId` in `POST /chat` `200` response bodies and `ChatServiceResult`.

**Independent Test**: Run `node --import tsx --test src/services/chat-service.test.ts src/http/server.test.ts` and verify that every `200` response from `POST /chat` returns a non-empty `requestId` matching `X-Request-Id` (`x-request-id`), consecutive requests in the same conversation receive distinct `requestId` values, `trace` remains omitted when `includeTrace` is false/omitted, and error responses (`400`, `404`, `422`, `500`, `503`, `504`) carry `X-Request-Id` with unchanged error payloads.

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T004 [P] [US1] Add failing unit tests verifying `ChatService.execute` preserves a supplied `requestId` or generates a unique UUID when omitted and exposes `requestId` on `ChatServiceResult` in `src/services/chat-service.test.ts`.
- [X] T005 [P] [US1] Add failing HTTP contract tests verifying `POST /chat` returns matching `requestId` in the `200` body and `X-Request-Id` header, produces unique `requestId` values per request, keeps `trace` omitted by default, and includes `X-Request-Id` on `400` (malformed JSON and invalid body), `404`, `422`, `500`, `503`, and `504` responses without modifying error bodies in `src/http/server.test.ts`.

### Implementation for User Story 1

- [X] T006 [US1] Extend `ChatRequest` with optional `requestId` and return `requestId` (using `randomUUID()` when omitted) in `ChatServiceResult` in `src/services/chat-service.ts` (depends on T004), following `data-model.md` field `PersistedRequestRecord.requestId`.
- [X] T007 [US1] Register a `/chat` request-ID middleware before `express.json()` setting `response.locals.requestId` and `X-Request-Id` in `src/http/server.ts`, and forward `requestId` to `ChatService.execute` while returning `requestId` in `200` JSON responses in `src/controllers/chat-controller.ts` (depends on T001, T005, T006), following `contracts/requests-and-trace-api.md` and `data-model.md` field `PersistedRequestRecord.requestId`.

**Checkpoint**: User Story 1 is functional and independently testable — `POST /chat` correlates every request via `requestId` and `X-Request-Id` with zero regressions in existing chat behavior.

---

## Phase 4: User Story 2 - Persistir métricas e trace completo e consultá-los por requisição (Priority: P1)

**Goal**: Atomically persist completed `/chat` request metrics and all trace events (`sequence`, `node`, `type`, and variant `payload`) in SQLite (`requests` and `trace_events` on `OPSPILOT_DB`), skip persistence on failed `/chat` turns, and expose `GET /requests/:id` returning the persisted record with ascending `trace` (or `400` / `404` / `503`).

**Independent Test**: Run `node --import tsx --test src/store/sqlite-request-trace-store.test.ts src/services/request-service.test.ts src/services/chat-service.test.ts src/services/chat-service.persistence.test.ts src/http/server.test.ts` — execute `POST /chat` with `includeTrace: false`, reopen SQLite over the same database file, query `GET /requests/:id`, and confirm complete `metrics` and ordered `trace` (`sequence` `1..N`), plus `404` (`REQUEST_NOT_FOUND`) for nonexistent or failed `/chat` request IDs.

### Tests for User Story 2

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T008 [P] [US2] Add failing persistence tests covering `requests` and `trace_events` SQL constraints, `null` vs `0` fidelity for `promptTokens` and `modelUsed`, round-trip serialization of all 10 `TraceEvent` variants, atomic transaction rollback on invalid event failure, ascending `sequence` ordering regardless of insertion order, and survival across database reopen in `src/store/sqlite-request-trace-store.test.ts`.
- [X] T009 [P] [US2] Add failing unit tests for `RequestService.getById` covering ordered record retrieval, `RequestNotFoundError` when `getById` returns `null`, and `RequestTracePersistenceError` translation on store failures in `src/services/request-service.test.ts`.
- [X] T010 [P] [US2] Add failing service and file-persistence restart tests verifying `ChatService.execute` saves completed request metrics and full `trace` even when `includeTrace` is omitted, does not persist records on `404`/`422`/`500`/`503`/`504` failures, translates store write errors to `RequestTracePersistenceError` before appending the assistant reply, and retains records across restarts in `src/services/chat-service.test.ts` and `src/services/chat-service.persistence.test.ts`.
- [X] T011 [P] [US2] Add failing HTTP contract tests for `GET /requests/:id` covering `200` retrieval of metrics and ordered `trace` after `POST /chat` (`includeTrace: false`), survival across SQLite store reopen, `400` on whitespace-only `:id`, `404` (`REQUEST_NOT_FOUND`) on unknown IDs and failed `/chat` `X-Request-Id` values, and `503` (`REQUEST_TRACE_UNAVAILABLE`) on store errors in `src/http/server.test.ts`.

### Implementation for User Story 2

- [X] T012 [P] [US2] Implement `SqliteRequestTraceStore` using `node:sqlite` (`DatabaseSync`, `PRAGMA foreign_keys = ON`, `PRAGMA busy_timeout = 5000`, `BEGIN IMMEDIATE` transaction for `requests` + `trace_events`, `ORDER BY sequence ASC`, `traceEventSchema` validation on read, and `close()`) in `src/store/sqlite-request-trace-store.ts` (depends on T003, T008), following `data-model.md` fields `requests.id`, `requests.conversation_id`, `requests.created_at`, `requests.llm_calls`, `requests.latency_ms`, `requests.history_messages`, `requests.prompt_tokens`, `requests.model_used`, `requests.context_instructions`, `requests.context_memories`, `requests.context_history`, `requests.context_user_message`, `trace_events.id`, `trace_events.request_id`, `trace_events.sequence`, `trace_events.node`, `trace_events.type`, and `trace_events.payload`.
- [X] T013 [P] [US2] Implement `RequestService` (`getById` delegating to `RequestTraceStore`, throwing `RequestNotFoundError` when absent, and wrapping unexpected store failures in `RequestTracePersistenceError`) in `src/services/request-service.ts` (depends on T002, T003, T009), following `data-model.md` fields `PersistedRequestRecord.requestId`, `PersistedRequestRecord.conversationId`, `PersistedRequestRecord.createdAt`, `PersistedRequestRecord.metrics`, `PersistedRequestRecord.trace`, `RequestNotFoundError.code`, and `RequestTracePersistenceError.code`.
- [X] T014 [P] [US2] Inject optional `requests` (`RequestTraceStore`, defaulting to `MemoryRequestTraceStore`) and `now` (`() => Date`) into `ChatServiceDependencies`, persist completed turn metrics and sequenced `trace` before appending the assistant reply, and translate store write failures to `RequestTracePersistenceError` in `src/services/chat-service.ts` (depends on T002, T003, T006, T010), following `data-model.md` fields `PersistedRequestRecord.requestId`, `PersistedRequestRecord.conversationId`, `PersistedRequestRecord.createdAt`, `PersistedRequestMetrics.llmCalls`, `PersistedRequestMetrics.latencyMs`, `PersistedRequestMetrics.historyMessages`, `PersistedRequestMetrics.promptTokens`, `PersistedRequestMetrics.modelUsed`, `PersistedRequestMetrics.contextBreakdown`, `PersistedRequestRecord.trace`, and `RequestTracePersistenceError.code`.
- [X] T015 [US2] Implement `createGetRequestController` with Zod `:id` validation and `toPublicChatMetrics` serialization in `src/controllers/requests-controller.ts`, register `GET /requests/:id`, map `RequestNotFoundError` (`404`) and `RequestTracePersistenceError` (`503`), and manage `SqliteRequestTraceStore(databasePath)` initialization and `close()` in `src/http/server.ts` (depends on T001, T011, T012, T013, T014), following `contracts/requests-and-trace-api.md` and `data-model.md` fields `PersistedRequestRecord.requestId`, `PersistedRequestRecord.conversationId`, `PersistedRequestRecord.createdAt`, `PersistedRequestRecord.metrics`, `PersistedRequestRecord.trace`, `RequestNotFoundError.code`, and `RequestTracePersistenceError.code`.

**Checkpoint**: User Stories 1 and 2 are functional and independently testable — completed `/chat` turns persist atomically in SQLite and are retrievable with ordered traces via `GET /requests/:id`.

---

## Phase 5: User Story 3 - Acompanhar eventos em logs JSON enxutos apenas com metadados (Priority: P2)

**Goal**: Emit exactly 1 single-line JSON record per trace event via `src/obs/logger.ts` containing strictly operational metadata (`timestamp`, `requestId`, optional `conversationId`, `sequence`, `node`, `type`) and zero domain payloads or user/model/tool text for every completed `/chat` turn.

**Independent Test**: Run `node --import tsx --test src/obs/logger.test.ts src/services/chat-service.test.ts src/http/server.test.ts` — capture emitted lines on a multi-node turn containing user prompts, model thoughts/critiques/answers, plan steps, tool args/observations, and routing/fallback reasons, and verify `N` single-line valid JSON objects ordered by `sequence` with only metadata keys and zero payload substrings.

### Tests for User Story 3

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T016 [P] [US3] Add failing unit tests for `toTraceLogEntry` and `createTraceLogger` verifying 1 single-line JSON record per event, ascending `sequence` ordering, deterministic `now`/`writeLine` injection, and complete stripping of payload fields (`content`, `action`, `observation`, `steps`, `reason`, `route`, `fromModel`, `toModel`, `contextBreakdown`, `messageCount`, and multiline strings) across all 10 `TraceEvent` variants in `src/obs/logger.test.ts`.
- [X] T017 [P] [US3] Add failing service and HTTP tests verifying completed `/chat` requests emit `N` metadata-only NDJSON lines correlated by `requestId` and `conversationId` (even when `includeTrace: false`) and failed `/chat` requests emit zero trace event log lines in `src/services/chat-service.test.ts` and `src/http/server.test.ts`.

### Implementation for User Story 3

- [X] T018 [US3] Implement `toTraceLogEntry` (pure Zod-validated metadata projection) and `createTraceLogger` (`logTrace` writing single-line `JSON.stringify` records ordered by `sequence`, defaulting to `process.stdout.write`) in `src/obs/logger.ts` (depends on T016), following `contracts/requests-and-trace-api.md` and `data-model.md` fields `TraceLogEntry.timestamp`, `TraceLogEntry.requestId`, `TraceLogEntry.conversationId`, `TraceLogEntry.sequence`, `TraceLogEntry.node`, and `TraceLogEntry.type`.
- [X] T019 [US3] Inject optional `logger` (`TraceLogger`, defaulting to `createTraceLogger()`) into `ChatServiceDependencies`, invoke `logger.logTrace({ requestId, conversationId }, trace)` upon turn completion in `src/services/chat-service.ts`, and wire `createTraceLogger()` in `startServer` in `src/http/server.ts` (depends on T014, T015, T017, T018), following `data-model.md` fields `TraceLogEntry.requestId`, `TraceLogEntry.conversationId`, `TraceLogEntry.sequence`, `TraceLogEntry.node`, and `TraceLogEntry.type`.

**Checkpoint**: All user stories (US1, US2, US3) are independently functional and verified.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Full end-to-end verification against quickstart scenarios and repository quality gates.

- [X] T020 Execute the focused test command in `specs/015-persisted-trace-logs/quickstart.md`, then run `npm test` and `npm run typecheck`, resolving any remaining edge-case or typing issues across `src/`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — starts immediately (`T001`).
- **Foundational (Phase 2)**: `T002` and `T003` run in parallel and **BLOCK** User Story phases.
- **User Story 1 (Phase 3 - P1 MVP)**: Depends on Phase 1 (`T001`) and Phase 2 (`T003` type reference). Establishes `requestId` in `ChatService` and `X-Request-Id` on `POST /chat`.
- **User Story 2 (Phase 4 - P1)**: Depends on Phase 2 (`T002`, `T003`) and `requestId` propagation from User Story 1 (`T006`, `T007` for shared `chat-service.ts` / `server.ts` wiring); `SqliteRequestTraceStore` (`T008`, `T012`) and `RequestService` (`T009`, `T013`) can be built in parallel immediately after Phase 2.
- **User Story 3 (Phase 5 - P2)**: `src/obs/logger.test.ts` (`T016`) and `src/obs/logger.ts` (`T018`) have zero dependencies on US1/US2 files and can be built in parallel after Phase 2; final `ChatService` / `server.ts` wiring (`T017`, `T019`) runs after US2 (`T014`, `T015`) to avoid conflicts in `src/services/chat-service.ts` and `src/http/server.ts`.
- **Polish (Phase 6)**: Depends on completion of User Stories 1, 2, and 3 (`T020`).

### User Story Dependencies

- **User Story 1 (P1)**: Independent after Setup + Foundational — delivers end-to-end `requestId` and `X-Request-Id` correlation on `/chat`.
- **User Story 2 (P1)**: Uses `requestId` from US1 to persist `requests` + `trace_events` in SQLite and serve `GET /requests/:id`.
- **User Story 3 (P2)**: Standalone logger module `src/obs/logger.ts`, integrated with `requestId` and `trace` in `ChatService` to emit 1 metadata-only JSON line per event.

### Within Each User Story

- Write `node:test` tests first and verify they fail before writing production implementation.
- Maintain strict layer boundaries: `SqliteRequestTraceStore` / `MemoryRequestTraceStore` (`src/store/`) → `ChatService` / `RequestService` (`src/services/`) → `chat-controller.ts` / `requests-controller.ts` / `server.ts` (`src/controllers/`, `src/http/`).
- Keep `toTraceLogEntry` and `toPublicChatMetrics` pure; isolate SQLite and `stdout` side effects at the boundaries.
- Never read, modify, or commit `.env` (Constitution Principle IV).

### Parallel Opportunities

- **Foundational**: `T002` (`src/services/domain-errors.ts`) and `T003` (`src/store/request-trace-store.ts`).
- **User Story 1**: `T004` (`src/services/chat-service.test.ts`) and `T005` (`src/http/server.test.ts`).
- **User Story 2**:
  - Tests `T008`, `T009`, `T010`, and `T011` touch four disjoint file sets.
  - Implementations `T012` (`src/store/sqlite-request-trace-store.ts`), `T013` (`src/services/request-service.ts`), and `T014` (`src/services/chat-service.ts`) touch three disjoint files.
- **User Story 3**: `T016` (`src/obs/logger.test.ts`) and `T017` (`src/services/chat-service.test.ts`, `src/http/server.test.ts`), and `T016` + `T018` (`src/obs/logger.*`) can run in parallel with US1/US2 store and service work.

---

## Parallel Example: User Story 1

```bash
# Launch User Story 1 failing tests together:
Task: "T004 [US1] ChatService requestId generation/propagation tests in src/services/chat-service.test.ts"
Task: "T005 [US1] POST /chat requestId body and X-Request-Id header contract tests in src/http/server.test.ts"
```

## Parallel Example: User Story 2

```bash
# Launch all User Story 2 failing tests together:
Task: "T008 [US2] SqliteRequestTraceStore schema, atomicity, ordering, and reopen tests in src/store/sqlite-request-trace-store.test.ts"
Task: "T009 [US2] RequestService unit tests in src/services/request-service.test.ts"
Task: "T010 [US2] ChatService request/trace persistence and restart tests in src/services/chat-service.test.ts and src/services/chat-service.persistence.test.ts"
Task: "T011 [US2] GET /requests/:id HTTP contract tests in src/http/server.test.ts"

# Launch User Story 2 store and service implementations together:
Task: "T012 [US2] Implement SqliteRequestTraceStore in src/store/sqlite-request-trace-store.ts"
Task: "T013 [US2] Implement RequestService in src/services/request-service.ts"
Task: "T014 [US2] Persist completed turns in ChatService in src/services/chat-service.ts"
```

## Parallel Example: User Story 3

```bash
# Launch User Story 3 failing tests together:
Task: "T016 [US3] Metadata-only NDJSON logger unit tests in src/obs/logger.test.ts"
Task: "T017 [US3] ChatService and HTTP trace logging tests in src/services/chat-service.test.ts and src/http/server.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (`T001`).
2. Complete Phase 2: Foundational (`T002`–`T003`).
3. Complete Phase 3: User Story 1 (`T004`–`T007`).
4. **STOP and VALIDATE**: Run `node --import tsx --test src/services/chat-service.test.ts src/http/server.test.ts` to confirm `requestId` and `X-Request-Id` correlation work independently.

### Incremental Delivery

1. Setup + Foundational (`T001`–`T003`) → shared serializer, domain errors, and `RequestTraceStore` contracts ready.
2. Add User Story 1 (`T004`–`T007`) → every `/chat` call correlated by `requestId` in body and `X-Request-Id` header (MVP).
3. Add User Story 2 (`T008`–`T015`) → atomic SQLite persistence (`requests` + `trace_events`) and `GET /requests/:id` ordered audit endpoint operational.
4. Add User Story 3 (`T016`–`T019`) → `src/obs/logger.ts` emitting 1 metadata-only JSON line per trace event.
5. Run Phase 6 (`T020`) → `quickstart.md`, `npm test`, and `npm run typecheck` all pass.
