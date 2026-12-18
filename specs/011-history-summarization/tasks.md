---
description: "Task list template for feature implementation"
---

# Tasks: Sumarização Progressiva do Histórico

**Input**: Design documents from `specs/011-history-summarization/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/chat-summary-trace.md

**Tests**: Tests are required by the feature specification and project constitution. Use `node:test`, injected fake summarizers/models, and isolated SQLite; no provider calls.

**Organization**: Tasks are grouped by user story after the shared persistence foundation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel because files and prerequisites are independent
- **[Story]**: User story implemented by the task (omitted for shared foundation and polish)
- Every task includes its target file path.

## Phase 1: Setup

**Purpose**: No project initialization is needed; reuse the existing TypeScript, SQLite, LangChain, and test setup.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Add tested summary persistence behind the conversation-store contract before either story depends on it.

- [X] T001 Add `node:test` cases in `src/store/sqlite-conversation-store.test.ts` for an absent summary, ordered eligible batches of eight older messages, summary/checkpoint inserts and updates, and stale-checkpoint rejection using isolated SQLite.
- [X] T002 Add the summary state, eligible-batch, and compare-and-swap update methods to `src/store/conversation-store.ts` and implement them with the `conversation_summaries` schema in `src/store/sqlite-conversation-store.ts`. Follow `data-model.md` constraints for `Conversation summary.conversationId` (one record per conversation referencing an existing conversation), `Conversation summary.summary` (trimmed and nonempty), `Conversation summary.summarizedThroughMessageId` (nonnegative high-water ID), `Conversation message.id` (increasing message ID), `Conversation message.conversationId` (owning conversation), `Conversation message.role` (`user` or `assistant`), and `Conversation message.content` (nonblank original content).

**Checkpoint**: Summary state and complete batches are persisted atomically and can be verified without a model.

---

## Phase 3: User Story 1 - Preservar contexto antigo em conversas longas (Priority: P1) 🎯 MVP

**Goal**: Summarize each complete batch of eight messages outside the recent window, merge it into the prior summary, include the result in chat context, and expose an opt-in trace event.

**Independent Test**: With a fake summarizer and `:memory:` store, verify no call below the eight-message threshold, exactly one update per complete batch, merged summary in context, correct usage metrics, and the `summarize` event.

### Tests for User Story 1

> Write tests first and confirm each new behavior fails before implementing it.

- [X] T003 Add `node:test` cases in `src/services/conversation-summarizer.test.ts` for merging the prior summary with eight supplied messages, preserving decisions/facts/pending items, rejecting empty or over-budget output, and extracting actual input-token usage without external calls.
- [X] T004 [P] Add fake-backed `ChatService` tests in `src/services/chat-service.test.ts` for the below-threshold no-op, the eighth displaced message triggering one merge, summary plus eight previous messages plus current request in context, `contextBreakdown.history`, `historyMessages`, `llmCalls`, `promptTokens`, and event ordering.
- [X] T005 [P] Add `summarize` formatting and sequence assertions in `src/agents/trace.test.ts`, and opt-in `/chat` trace assertions in `src/http/server.test.ts` for a committed batch and no event when no batch is eligible.

### Implementation for User Story 1

- [X] T006 Implement the injectable `ConversationSummarizer` and production model adapter in `src/services/conversation-summarizer.ts`; use the existing model factory, validate model output, enforce the approximate 150-token limit, and return nullable usage. Follow `data-model.md` constraints for `Conversation summary.summary`, `Summary model call.inputTokens` (nonnegative integer or null), and `Summary model call.callCount` (one per invocation).
- [X] T007 Add the `summarize` trace-event variant and formatting in `src/agents/types.ts` and `src/agents/trace.ts`. Follow `data-model.md` constraints for `Summarization event.type` (exact literal), `Summarization event.sequence` (ordered sequence), and `Summarization event.messageCount` (exact batch size).
- [X] T008 Coordinate summary lookup, batch generation/merge, context composition, trace sequencing, and summary-call metric aggregation in `src/services/chat-service.ts`; require an injected summarizer and update fake dependencies in `src/services/chat-service.test.ts` and `src/services/chat-service.persistence.test.ts`.
- [X] T009 Inject the production summarizer into `startServer` in `src/http/server.ts` and update fake `createChatApp` dependencies in `src/http/server.test.ts`.

**Checkpoint**: A chat request uses a persisted summary only after a complete batch is successfully summarized; ordinary requests do not invoke the summarizer.

---

## Phase 4: User Story 2 - Retomar o resumo sem sumarização redundante (Priority: P2)

**Goal**: Recover the summary and batch checkpoint across store/service recreation, retry failed summaries without losing committed state, and prevent stale concurrent writes from duplicating a batch.

**Independent Test**: Recreate the SQLite store and chat service around the same database, then verify the existing summary is reused, fewer than eight newly displaced messages cause no new call, and a failed batch can be retried exactly once without advancing its checkpoint early.

### Tests for User Story 2

> Write recovery and error-contract tests first; use temporary SQLite files and deterministic fake summarizers.

- [X] T010 Add persistence/restart, failed-generation retry, stale concurrent update, and HTTP 503 regression cases in `src/services/chat-service.persistence.test.ts`, `src/store/sqlite-conversation-store.test.ts`, and `src/http/server.test.ts`; assert that failed batches retain the committed summary/checkpoint and emit no success event.

### Implementation for User Story 2

- [X] T011 Handle stale compare-and-swap results and reload committed summary state in `src/services/chat-service.ts`; add a summary-unavailable domain error in `src/services/domain-errors.ts` and translate summarization/persistence failures to the documented 503 contract in `src/http/server.ts`.

**Checkpoint**: Restart, retry, and concurrent-request paths preserve committed summary state and never apply the same batch twice.

---

## Phase 5: Polish & Cross-Cutting Validation

**Purpose**: Verify the full implementation against the design and project quality gates.

- [X] T012 Run `npm run typecheck`, `npm test`, and the focused scenarios in `specs/011-history-summarization/quickstart.md`; resolve regressions and confirm every expected result.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No changes required.
- **Foundational (Phase 2)**: T001 → T002; blocks both user stories.
- **User Story 1 (Phase 3)**: Starts after T002. T003 defines and tests the summarizer behavior; after its interface is clear, T004 and T005 can be authored in parallel. T006 follows T003; T007 follows T005; T008 requires T002, T004, T006, and T007; T009 follows T008 and T005.
- **User Story 2 (Phase 4)**: Starts after User Story 1 is integrated. T010 → T011.
- **Polish (Phase 5)**: T012 follows all implementation and recovery tests.

### User Story Dependencies

- **User Story 1 (P1)**: Depends on the shared store foundation; independently demonstrates summarization, context use, metrics, and trace behavior.
- **User Story 2 (P2)**: Depends on User Story 1's summary flow and the shared store; validates restart, recovery, retries, and concurrent checkpoint handling.

### Within Each User Story

- Write and run the relevant tests before implementing their behavior.
- The summarizer adapter and trace contract precede ChatService integration.
- ChatService integration precedes production server wiring.
- Recovery tests precede failure translation and stale-write handling.

### Parallel Opportunities

- T004 (`src/services/chat-service.test.ts`) and T005 (`src/agents/trace.test.ts`, `src/http/server.test.ts`) are independent test work after T003/T006's interface is agreed; avoid simultaneous edits to the same test file.
- T004 and the trace-only part of T005 can be authored in parallel because they target separate files.
- No production implementation tasks are marked parallel because they share the store, service, trace, or server contracts.

## Parallel Example: User Story 1

```text
After T002 and T003 have established the persistence and summarizer contracts:
Task: T004 - Add fake-backed ChatService tests in src/services/chat-service.test.ts
Task: T005 - Add trace and HTTP contract tests in src/agents/trace.test.ts and src/http/server.test.ts
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete T001-T002 to establish tested SQLite summary persistence.
2. Complete T003-T009 to deliver the P1 summary/context/trace flow.
3. Validate with the User Story 1 tests and `npm run typecheck`.
4. Stop for an independently testable MVP before adding the P2 recovery refinements.

### Incremental Delivery

1. Add the P1 summarization flow and verify it with fakes.
2. Add P2 restart, retry, and concurrency guarantees without changing the user-facing chat request.
3. Complete T012 and validate the quickstart plus full project test/typecheck gates.

## Notes

- `[P]` marks only independent tasks in different files; dependent production tasks remain sequential.
- User story labels map directly to the stories in `spec.md`.
- The `data-model.md` field constraints are cited in the implementing tasks that establish them.
- The summary is capped using the project's character-count/4 estimate; original message rows are never deleted.
- Commit only after `npm test` and `npm run typecheck` pass.
