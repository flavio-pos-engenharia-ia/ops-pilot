---
description: "Tasks for context usage metrics"
---

# Tasks: Métricas de Uso de Contexto

**Input**: Design documents from `specs/010-context-usage-metrics/`

**Prerequisites**: `plan.md` and `spec.md`; use `research.md`, `data-model.md`, `contracts/chat-metrics.md`, and `quickstart.md` as implementation references.

**Tests**: Required by FR-009 and the explicit request for tests. Write regression tests before the corresponding implementation and verify the new assertions fail first.

**Organization**: Tasks are grouped by the three independently verifiable user stories.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Tasks can run in parallel because they touch different files and have no unfinished dependencies.
- **[Story]**: Maps a task to its user story.
- Every task includes the exact implementation or test path.

## Phase 1: Setup

**Purpose**: Project initialization and shared infrastructure.

No setup tasks are needed: the repository already has the TypeScript project, Node test runner, Zod, LangChain dependencies, HTTP service, and established test structure. No dependency or configuration changes are planned.

## Phase 2: Foundational

**Purpose**: Blocking prerequisites shared by all user stories.

No additional foundational tasks are needed. The existing strategy, service, controller, and HTTP test seams support the work; implementation begins with story-specific regression tests.

---

## Phase 3: User Story 1 - Consultar o uso real de tokens (Priority: P1) 🎯 MVP

**Goal**: Expor no `/chat` a soma real de tokens de entrada das chamadas que geraram/revisaram a resposta; indicar `null` se qualquer chamada contribuinte não reportar uso.

**Independent Test**: Com respostas LangChain simuladas com metadados conhecidos, verificar a soma de chamadas simples, com ferramentas, estruturadas e de revisão, além do caso de metadados ausentes; confirmar que `/chat` serializa o resultado numérico ou `null` sem usar estimativas.

### Tests for User Story 1

> Escrever primeiro e confirmar que as novas asserções falham antes de implementar o uso real.

- [X] T001 [P] [US1] Add `node:test` cases in `src/agents/react.test.ts` for summing `usage_metadata.input_tokens` across model calls and returning unavailable when a contributing call lacks valid usage.
- [X] T002 [P] [US1] Add `node:test` cases in `src/agents/plan-and-execute.test.ts` for usage from planning, execution, and replanning calls, including a missing-usage call.
- [X] T003 [P] [US1] Add `node:test` cases in `src/agents/reflection.test.ts` for combining base-strategy and synchronous critique usage, including partial metadata.
- [X] T004 [P] [US1] Add service and HTTP regression cases in `src/services/chat-service.test.ts` and `src/http/server.test.ts` proving background learning is excluded and `/chat` returns the strategy total or `null`.

### Implementation for User Story 1

- [X] T005 [US1] Add required nullable `promptTokens` to `StrategyMetrics` in `src/agents/types.ts` and update existing strategy-result fixtures in `src/services/chat-service.test.ts`, `src/services/chat-service.persistence.test.ts`, `src/http/server.test.ts`, `src/bench.test.ts`, `src/controllers/arena-controller.test.ts`, and `src/agents/reflection.test.ts`.
- [X] T006 [P] [US1] Capture and aggregate each ReAct model response's validated input usage in `src/agents/react.ts`; preserve usage metadata if the iteration-limit hook replaces a generated message. Follow `data-model.md` definitions for `Uso reportado por chamada.inputTokens`, `Agregação de uso do turno.calls`, `Agregação de uso do turno.reportedCalls`, and `Agregação de uso do turno.promptTokens`.
- [X] T007 [P] [US1] Capture usage from raw structured-output responses and executor messages, then aggregate planning/execution/replanning calls in `src/agents/plan-and-execute.ts`. Follow `data-model.md` definitions for `Uso reportado por chamada.inputTokens`, `Agregação de uso do turno.calls`, `Agregação de uso do turno.reportedCalls`, and `Agregação de uso do turno.promptTokens`.
- [X] T008 [P] [US1] Capture validated usage from each synchronous critique and combine it with the wrapped strategy total in `src/agents/reflection.ts`; propagate `null` if any contributing call lacks usage. Follow `data-model.md` definitions for `Uso reportado por chamada.inputTokens`, `Agregação de uso do turno.calls`, `Agregação de uso do turno.reportedCalls`, and `Agregação de uso do turno.promptTokens`.
- [X] T009 [US1] Expose `promptTokens` unchanged in the `/chat` response metrics in `src/controllers/chat-controller.ts`, implementing `Métricas expostas pelo chat.promptTokens` and preserving `Métricas expostas pelo chat.llmCalls`, `Métricas expostas pelo chat.latencySeconds`, and `Métricas expostas pelo chat.historyMessages` from `data-model.md`.

**Checkpoint**: A chat turn reports exact aggregated input-token usage or `null`, and its HTTP response preserves all existing metrics.

---

## Phase 4: User Story 2 - Entender as fontes do contexto (Priority: P2)

**Goal**: Expor estimativas independentes para instruções, memórias, histórico e mensagem atual, sem apresentá-las como uso real.

**Independent Test**: Fornecer textos de tamanho conhecido a cada fonte; verificar os quatro campos estimados, zero para fontes ausentes e a distinção entre estimativa e uso real na resposta HTTP.

### Tests for User Story 2

> Escrever primeiro e confirmar que as novas asserções falham antes de implementar as estimativas.

- [X] T010 [P] [US2] Add `node:test` cases in `src/context/tokens.test.ts` for empty input, lengths divisible by four, and lengths with a remainder using the specified round-up rule.
- [X] T011 [P] [US2] Add service tests in `src/services/chat-service.test.ts` for distinct instruction, memory, history, and user-message estimates and zero values for absent memory/history.
- [X] T012 [P] [US2] Add HTTP contract assertions in `src/http/server.test.ts` for all `contextBreakdown` fields, zero-valued absent sources, and coexistence with real or unavailable `promptTokens`.

### Implementation for User Story 2

- [X] T013 [US2] Implement the pure `estimateTokens(text)` helper in `src/context/tokens.ts` as the rounded-up character-count/4 estimate, with empty text returning zero; satisfy the cases in `src/context/tokens.test.ts`.
- [X] T014 [US2] Build the context from reusable formatted source fragments and calculate `contextBreakdown` in `src/services/chat-service.ts`, following `data-model.md` definitions for `Detalhamento estimado do contexto.instructions`, `Detalhamento estimado do contexto.memories`, `Detalhamento estimado do contexto.history`, and `Detalhamento estimado do contexto.userMessage`.
- [X] T015 [US2] Expose `contextBreakdown` in `src/controllers/chat-controller.ts` and preserve the `Métricas expostas pelo chat.promptTokens`, `Métricas expostas pelo chat.contextBreakdown`, `Métricas expostas pelo chat.llmCalls`, `Métricas expostas pelo chat.latencySeconds`, and `Métricas expostas pelo chat.historyMessages` fields defined in `data-model.md`.

**Checkpoint**: `/chat` exposes four separate, nonnegative estimates, zero for absent sources, and retains the actual-versus-estimated distinction.

---

## Phase 5: User Story 3 - Acompanhar uma conversa longa (Priority: P2)

**Goal**: Executar várias chamadas sucessivas a `/chat` e imprimir a contagem real, ou indisponibilidade, de cada turno.

**Independent Test**: Executar a ferramenta contra um servidor HTTP local simulado que retorna contagens diferentes e `null`; confirmar que cada linha mostra a métrica da resposta correspondente e que a conversa reutiliza o mesmo `conversationId`.

### Tests for User Story 3

> Escrever primeiro e confirmar que os testes de saída por turno falham antes de implementar a CLI.

- [X] T016 [US3] Add `node:test` coverage in `src/conversa-longa.test.ts` using a local mock HTTP server to verify per-turn values, `null` output, conversation ID reuse, and non-success on invalid API responses.

### Implementation for User Story 3

- [X] T017 [P] [US3] Implement `src/conversa-longa.ts` to validate the turn count, base URL, and `/chat` response with Zod, retain the returned `conversationId`, and print the current turn's `promptTokens` or `indisponível`.
- [X] T018 [P] [US3] Create executable root script `conversa-longa.sh` that invokes `src/conversa-longa.ts` with Node.js and `tsx`, forwarding arguments and errors without hiding failures.

**Checkpoint**: Running `./conversa-longa.sh 5` prints one independent real-usage value or unavailable status per turn without contacting the provider in automated tests.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validate the complete feature and its runnable guide.

- [X] T019 Run `npm test`, `npm run typecheck`, and the local mock-server CLI scenario; verify the manual steps and expected output in `specs/010-context-usage-metrics/quickstart.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No work required; project dependencies and test infrastructure already exist.
- **Foundational (Phase 2)**: No work required; current architecture provides the required integration points.
- **User Story 1 (Phase 3)**: Starts with isolated regression tests. The metric type update follows those tests; strategy collectors can then be implemented in parallel, followed by HTTP exposure.
- **User Story 2 (Phase 4)**: Depends on US1's response metric contract to add the independent breakdown without replacing or changing `promptTokens`.
- **User Story 3 (Phase 5)**: Depends on US1's `/chat` `promptTokens` contract. After US1, US2 and US3 can be implemented in parallel because their implementation files are separate.
- **Polish (Phase 6)**: Depends on all three user stories.

### User Story Dependencies

- **User Story 1 (P1)**: No dependency on other stories; delivers the MVP.
- **User Story 2 (P2)**: Depends on US1 so the breakdown extends the established metrics response.
- **User Story 3 (P2)**: Depends on US1 because the script consumes `promptTokens`; independent of US2.

### Within Each User Story

- Tests are written and shown failing before feature implementation.
- Strategy metrics types precede strategy collectors; the controller exposes usage after all contributing strategies provide it.
- The estimator precedes service breakdown integration, which precedes HTTP exposure.
- The CLI's mock-server test precedes the TypeScript implementation and shell entry point.

### Parallel Opportunities

- **US1**: T001-T004 test tasks can run in parallel. After T005, T006-T008 can run in parallel because each targets a distinct strategy module and test file.
- **US2**: T010-T012 test tasks can run in parallel. T013, T014, and T015 are sequential because service integration imports the helper and the controller consumes the service result.
- **US3**: After T016, T017 and T018 can run in parallel; the TypeScript CLI and shell wrapper are separate files.
- **Across stories**: After US1, US2 and US3 can proceed in parallel.

## Parallel Example: User Story 1

```text
Run T001, T002, T003, and T004 concurrently: they add failing tests to separate files.
After T005 updates the shared metric type and fixtures, run T006, T007, and T008 concurrently.
Run T009 after all three strategy collectors are complete.
```

## Parallel Example: User Story 2

```text
Run T010, T011, and T012 concurrently: they cover the estimator, service, and HTTP contract in separate test files.
Then run T013, followed by T014, followed by T015.
```

## Parallel Example: User Story 3

```text
Write and verify T016 first against the local mock server.
Then implement T017 and T018 concurrently; run T019 after all stories are complete.
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Add the failing strategy and HTTP tests for real token usage and missing metadata.
2. Extend strategy metrics and update test fixtures.
3. Aggregate usage from ReAct, Plan-and-Execute, and synchronous reflection.
4. Expose `promptTokens` in `/chat`.
5. Validate US1 independently: known multi-call totals are exact, and any missing contributing usage produces `null`.

### Incremental Delivery

1. Deliver US1 as the MVP with no new dependencies or persistence.
2. Add US2's pure estimator and source breakdown without changing the meaning of real usage.
3. Add US3's tested conversation script, which exercises the endpoint over several turns.
4. Run the full test suite, typecheck, and local mock-server quickstart validation.

## Notes

- [P] indicates separate files and no dependency on unfinished work.
- `[US1]`, `[US2]`, and `[US3]` map to the stories in `spec.md`.
- The `data-model.md` citations in implementation tasks point to the canonical constraints for each field.
- Do not add a tokenizer, persistence, or provider call solely to calculate these metrics.
