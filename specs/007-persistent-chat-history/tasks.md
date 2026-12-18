---

description: "Implementation tasks for persistent chat history"

---

# Tasks: Persistent Chat History

**Input**: Design documents from `specs/007-persistent-chat-history/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: Tests are included because the specification requires repeatable verification and the project constitution requires `node:test` for new logic.

**Organization**: Tasks are grouped by user story after shared persistence prerequisites.

## Format: `- [ ] [ID] [P?] [Story?] Description`

- **[P]**: Tasks can run in parallel because they use different files and have no dependency on incomplete work.
- **[Story]**: User-story label for story-specific tasks.
- Every task names its target file path.

## Path Conventions

- Single TypeScript project: source and tests are under `src/`; feature documentation is under `specs/007-persistent-chat-history/`.

## Phase 1: Setup

**Purpose**: The existing TypeScript, Express, SQLite, and `node:test` project is already initialized. No dependency or tooling changes are required.

No setup tasks are needed.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Define and verify the shared conversation persistence contract required by all user stories.

- [X] T001 [P] Add `:memory:` persistence tests for conversation creation, single-message append ordering, role/content validation, unknown-versus-empty conversations, and instance isolation in `src/store/sqlite-conversation-store.test.ts`.
- [X] T002 [P] Define conversation/message types and the `ConversationStore` (`create`, single-message `append`, and `lastMessages`) contract in `src/store/conversation-store.ts`; map `Conversation.id` to [data-model.md § Conversation](./data-model.md#conversation), and map `Message.id` to [data-model.md § Message](./data-model.md#message), `Message.conversationId` to [data-model.md § Message](./data-model.md#message), `Message.role` to [data-model.md § Message](./data-model.md#message), and `Message.content` to [data-model.md § Message](./data-model.md#message).
- [X] T003 Implement `SqliteConversationStore` and additive SQLite schema in `src/store/sqlite-conversation-store.ts`, using the canonical definitions for `Conversation.id` ([data-model.md § Conversation](./data-model.md#conversation)), `Message.id` ([data-model.md § Message](./data-model.md#message)), `Message.conversationId` ([data-model.md § Message](./data-model.md#message)), `Message.role` ([data-model.md § Message](./data-model.md#message)), and `Message.content` ([data-model.md § Message](./data-model.md#message)); create opaque IDs, persist each append, and return recent messages chronologically while distinguishing unknown conversations from empty ones.

**Checkpoint**: The store contract and SQLite adapter pass isolated persistence tests; user-story work can begin.

---

## Phase 3: User Story 1 - Retomar uma conversa (Priority: P1) 🎯 MVP

**Goal**: Start a conversation when `conversationId` is omitted, resume it when supplied, return its identifier, and use only that conversation's recent context.

**Independent Test**: With a fake strategy and isolated SQLite store, send a first chat request without an ID, then a second request using the returned ID; verify the ID is stable, the previous exchange is in the strategy input, and another conversation's messages are absent.

### Tests for User Story 1

> Write these tests first and confirm they fail before implementing the service and HTTP behavior.

- [X] T004 [P] [US1] Add `ChatService` tests using an in-memory SQLite store and fake strategies for new conversation creation, resuming an existing conversation, rejecting unknown IDs before strategy execution, and retaining the user message but not appending an assistant message after strategy failure in `src/services/chat-service.test.ts`.
- [X] T005 [P] [US1] Add `/chat` contract tests for optional `conversationId`, returned conversation ID, malformed-ID validation, and the unknown-conversation response (including no strategy call) in `src/http/server.test.ts`.

### Implementation for User Story 1

- [X] T006 [US1] Add `ConversationNotFoundError` in `src/services/domain-errors.ts` and implement chat orchestration in `src/services/chat-service.ts`: create a conversation if needed, load the latest 12 prior messages, append the current user message, compose role-labelled context, execute the strategy, and append the assistant message only after success; propagate persistence errors.
- [X] T007 [US1] Validate optional non-empty `conversationId`, return it on success, and map `ConversationNotFoundError` to HTTP `404` with `CONVERSATION_NOT_FOUND` in `src/controllers/chat-controller.ts` and `src/http/server.ts`; initialize the conversation store with the same `OPSPILOT_DB` value and default path as `createRuntimeOpsTools(environment)`, and close both stores on startup failure and server shutdown.

**Checkpoint**: A client can create and resume an isolated SQLite-backed conversation through `/chat`; the conversation ID is returned and a failed generation leaves the user message stored without an assistant response.

---

## Phase 4: User Story 2 - Usar somente o contexto recente (Priority: P1)

**Goal**: Bound context to the 12 most recent prior messages and report the exact included count as `metrics.historyMessages`.

**Independent Test**: Seed a conversation with 0, fewer than 12, and more than 12 prior messages; use a fake strategy to verify chronological context, the 12-message maximum, preservation of older stored messages, and an exact count in the HTTP response.

### Tests for User Story 2

> Write these tests first and confirm they fail before implementing the response metric.

- [X] T008 [P] [US2] Add service tests for zero, under-limit, and over-limit conversation histories, chronological role-labelled context, and the exact `historyMessages` count in `src/services/chat-service.test.ts`.
- [X] T009 [P] [US2] Add HTTP assertions that `metrics.historyMessages` equals the number of prior messages supplied to the fake strategy and never exceeds 12 in `src/http/server.test.ts`.

### Implementation for User Story 2

- [X] T010 [US2] Include the actual prior-message count in the chat service result and expose it as `metrics.historyMessages` without changing existing metrics or trace behavior in `src/services/chat-service.ts` and `src/controllers/chat-controller.ts`.

**Checkpoint**: The prompt contains no more than 12 prior messages, older messages remain stored, and the response metric exactly matches the included context.

---

## Phase 5: User Story 3 - Manter o histórico entre solicitações (Priority: P2)

**Goal**: Verify that the SQLite-backed conversation can be resumed after the store and service are recreated.

**Independent Test**: Send a successful first exchange using a temporary SQLite file, close the store, create a new store and service over the same file, then continue with the original ID and verify earlier messages are available to the fake strategy.

### Tests for User Story 3

> Use a temporary database file for the reopen scenario; all provider behavior remains fake and deterministic.

- [X] T011 [P] [US3] Add a close/reopen chat-resumption test using `SqliteConversationStore` and a fake strategy in `src/services/chat-service.persistence.test.ts`, and include the new test file in the focused command in `specs/007-persistent-chat-history/quickstart.md`.

**Checkpoint**: A new service instance resumes the same conversation and reads its prior messages from the same SQLite file.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Run the documented acceptance checks and project-wide quality gates.

- [X] T012 Run the focused commands in `specs/007-persistent-chat-history/quickstart.md`, then run `npm run typecheck` and `npm test`; resolve feature-related failures in the relevant `src/store/`, `src/services/`, and `src/http/` files.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No tasks; the project and test tooling already exist.
- **Foundational (Phase 2)**: Blocks all user stories.
- **User Story 1 (Phase 3)**: Starts after the store contract and SQLite adapter are complete.
- **User Story 2 (Phase 4)**: Builds on the chat flow from User Story 1.
- **User Story 3 (Phase 5)**: Builds on the persistent chat flow from User Story 1; its restart test can run in parallel with User Story 2 because it uses a separate test file.
- **Polish (Phase 6)**: Run after all selected stories are implemented.

### User Story Dependencies

- **User Story 1 (P1)**: Depends on the foundational store contract and adapter; no other story dependency.
- **User Story 2 (P1)**: Depends on User Story 1's history loading and prompt composition; adds the count metric and verifies the boundary cases.
- **User Story 3 (P2)**: Depends on User Story 1's persisted chat path; it is otherwise independent of User Story 2.

### Task Dependency Graph

```text
T001 + T002 ─> T003
T003 ─> T004 + T005
T004 + T005 ─> T006 ─> T007
T007 ─> T008 + T009 ─> T010
T007 ─> T011
T010 + T011 ─> T012
```

`T004` and `T005` are both prerequisites for `T006`. `T011` may be developed after `T007` independently of User Story 2; `T012` waits for all selected implementation and tests.

### Parallel Opportunities

- **Foundational**: T001 and T002 use separate files and can be prepared in parallel; T003 follows both.
- **User Story 1**: T004 and T005 cover separate test files and can be written in parallel; implementation follows both.
- **User Story 2**: T008 and T009 cover separate test files and can be written in parallel; T010 follows both.
- **User Story 3**: T011 can run alongside User Story 2 after T007 because it uses a separate test file and quickstart document.
- **Across stories**: After User Story 1, User Stories 2 and 3 can be developed in parallel.

## Parallel Examples

### User Story 1

```text
Parallel: T004 (chat service tests) and T005 (HTTP tests)
Then: T006 (service/error handling), followed by T007 (HTTP/runtime integration)
```

### User Story 2

```text
Parallel: T008 (service history tests) and T009 (HTTP metric tests)
Then: T010 (metric implementation)
```

### User Story 3

```text
After T007, T011 (service restart test) can run alongside User Story 2 tasks.
```

## Implementation Strategy

### MVP First (User Story 1)

1. Complete the foundational store contract, SQLite adapter, and tests.
2. Complete User Story 1 to create, resume, and isolate persisted conversations through `/chat`.
3. Stop and validate with the independent fake-strategy test before expanding scope.

### Incremental Delivery

1. Foundation + User Story 1 delivers persistent conversation creation and resumption.
2. User Story 2 adds the bounded history metric and proves the 12-message behavior.
3. User Story 3 verifies resumption across store/service recreation.
4. Run all documented checks and project quality gates.

## Notes

- Every task uses the required checkbox, sequential ID, optional parallel marker, story label where applicable, and an explicit file path.
- Tests precede implementation within each story.
- The data model is the canonical source for all persisted field constraints; implementing tasks cite the exact entity fields.
- No dependencies or tooling packages are added.
