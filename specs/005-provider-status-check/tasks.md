# Tasks: Consulta de Status de Provedores Externos

**Input**: Design documents from `specs/005-provider-status-check/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`,
`contracts/provider-status-tool.md`, `quickstart.md`

**Tests**: Requested in FR-010 and required by the project constitution. Add tests first and
confirm they fail before implementing each story.

**Organization**: Tasks are grouped by user story so each increment can be implemented and
validated independently.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare project infrastructure.

No setup tasks are needed. The repository already has the Node.js 24 TypeScript project,
LangChain, Zod, `tsx`, and `node:test` configured in `package.json` and `tsconfig.json`.
Do not add dependencies or initialize another project.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared prerequisites that block user-story implementation.

No foundational code changes are needed. The feature uses the existing tool composition and
test file; implementation proceeds through the story phases below.

---

## Phase 3: User Story 1 - Diagnosticar indisponibilidade externa (Priority: P1) 🎯 MVP

**Goal**: Let the agent query the public status of GitHub by default or Cloudflare when
selected, and return a compact, validated status observation.

**Independent Test**: With fake fetch responses, verify that an omitted provider selects
GitHub, explicit `cloudflare` selects Cloudflare, and both successful results contain the
indicator and description in one line without network access.

### Tests for User Story 1

- [X] T001 [US1] Add fake-fetch tests in `src/agents/tools.test.ts` for the default GitHub provider and explicit Cloudflare provider, assert the corresponding endpoint URLs and one-line status output, verify tool/parameter usage descriptions, and confirm the tests fail before T002.

### Implementation for User Story 1

- [X] T002 [US1] Implement the provider enum/default/description, endpoint selection, Zod response schema, validated success output, injectable fetch default, and tool registration in `src/agents/tools.ts`; align `ProviderStatusRequest.provider` with its enum/default in `data-model.md` and `ProviderStatusObservation.status.indicator` and `ProviderStatusObservation.status.description` with their required-string definitions in `data-model.md`.

### Validation for User Story 1

- [X] T003 [P] [US1] Run `node --import tsx --test src/agents/tools.test.ts` after T002 and confirm the success-path tests pass without network access.
- [X] T004 [P] [US1] Run `npm run typecheck` after T002 and confirm the implementation and test types pass under `tsconfig.json`.

**Checkpoint**: The successful status lookup is independently usable and validated for both
providers.

---

## Phase 4: User Story 2 - Continuar a investigação diante de falhas na consulta (Priority: P1)

**Goal**: Bound transient retries and return readable tool results for terminal failures so a
provider-status outage does not interrupt the agent.

**Independent Test**: With fake fetch responses, simulate timeout, network rejection, HTTP
5xx, a non-5xx HTTP error, and invalid JSON/schema; verify retry counts, readable final results,
and that no external network call occurs.

**Dependency**: Requires the provider tool and injectable fetch established in User Story 1.

### Tests for User Story 2

- [X] T005 [US2] Add fake-fetch tests in `src/agents/tools.test.ts` for timeout/network/HTTP 5xx retry limits, non-5xx and invalid-response no-retry behavior, and readable final results that do not reject tool invocation; confirm these tests fail before T006.

### Implementation for User Story 2

- [X] T006 [US2] Add a five-second timeout per attempt, at most one retry for timeout/network/HTTP 5xx, no retry for other HTTP failures or invalid payloads, and readable terminal error strings in `src/agents/tools.ts`.

### Validation for User Story 2

- [X] T007 [P] [US2] Run `node --import tsx --test src/agents/tools.test.ts` after T006 and confirm the resilience tests pass with fake fetch only.
- [X] T008 [P] [US2] Run `npm run typecheck` after T006 and confirm the complete tool and test changes pass under `tsconfig.json`.

**Checkpoint**: Transient and terminal failure paths are independently verified; final failures
remain observations rather than exceptions escaping the tool.

---

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: Validate the complete feature and its documented quickstart.

- [X] T009 Run `npm test` from `package.json` after both stories and confirm the complete suite passes, including the validation scenario documented in `specs/005-provider-status-check/quickstart.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No tasks; project infrastructure already exists.
- **Foundational (Phase 2)**: No tasks; no shared code prerequisite is missing.
- **User Stories (Phase 3+)**: US1 starts immediately. US2 follows US1 because both extend the
  same tool composition and test file.
- **Polish (Phase 5)**: Depends on both user stories being complete.

### User Story Dependencies

- **User Story 1 (P1)**: No dependency on another story.
- **User Story 2 (P1)**: Depends on US1's tool contract and fetch injection; the feature's
  success path must exist before its failure behavior is extended.

### Within Each User Story

- Add story tests before its implementation, as required by the spec and constitution.
- Run that story's focused tests and typecheck after implementation.
- Do not parallelize edits to `src/agents/tools.ts` or `src/agents/tools.test.ts`.

### Parallel Opportunities

- After T002, T003 and T004 are read-only validation tasks and can run in parallel.
- After T006, T007 and T008 are read-only validation tasks and can run in parallel.
- US1 and US2 implementation tasks are not parallelizable because they edit the same source
  and test files and US2 extends the tool established by US1.

## Parallel Execution Examples

### User Story 1

After T002 is complete, run the focused tests and typecheck concurrently:

```text
Task T003: node --import tsx --test src/agents/tools.test.ts
Task T004: npm run typecheck
```

### User Story 2

After T006 is complete, run the focused tests and typecheck concurrently:

```text
Task T007: node --import tsx --test src/agents/tools.test.ts
Task T008: npm run typecheck
```

## Implementation Strategy

### MVP First

1. Complete US1 to deliver the successful GitHub-default and Cloudflare lookup.
2. Validate US1 with fake fetch and typecheck.
3. Complete US2 before treating the tool as production-ready, because graceful failure handling
   and bounded retries are explicit feature requirements.

### Incremental Delivery

1. Add and fail the US1 tests, implement the successful lookup, then validate it independently.
2. Add and fail the US2 resilience tests, implement bounded retries and error results, then
   validate those paths independently.
3. Run the full suite using `npm test`.

## Notes

- Every task uses the required checkbox, sequential ID, optional parallel marker, story label
  for story tasks, and an exact file path.
- `[P]` is used only for independent validation commands; code edits to the shared tool and
  test files remain sequential.
- `data-model.md` is cited in T002 for each constrained entity field implemented by that task.
