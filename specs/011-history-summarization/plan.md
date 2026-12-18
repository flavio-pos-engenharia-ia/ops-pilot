# Implementation Plan: Sumarização Progressiva do Histórico

**Branch**: `011-history-summarization` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/011-history-summarization/spec.md`

## Summary

Extend the existing SQLite-backed conversation store with a per-conversation summary and a message-ID checkpoint. Before building each chat prompt, collect batches of eight older, not-yet-summarized messages that have left the eight-message history window; merge each batch with the previous summary, validate the approximate 150-token limit, and atomically persist the new summary/checkpoint. Add the summary to historical context and expose a `summarize` trace event when an update succeeds. Inject the summarizer behind a service contract so tests use deterministic fakes. A synchronous summarization call contributes to the current turn's `llmCalls` and `promptTokens`.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, strict mode

**Primary Dependencies**: Existing LangChain/LangGraph, Express, Zod, `node:sqlite`; no new packages

**Storage**: SQLite via `DatabaseSync`, existing `OPSPILOT_DB` path; add `conversation_summaries` to the conversation store schema

**Testing**: `node:test` through `tsx`; isolated `:memory:` SQLite and injected fake summarizer/model

**Target Platform**: Linux server

**Project Type**: Express web service

**Performance Goals**: Do not invoke the summarizer until a complete batch of eight messages has left the recent-history window; invoke it once per complete batch and never on an ordinary request with no eligible batch

**Constraints**: Keep original messages; retain the latest eight previous messages plus the current request in the prompt; merge old summary and each new batch into at most 150 estimated tokens; atomically advance the summary checkpoint; leave prior state unchanged on generation/persistence failure; include summary-call usage in turn metrics and the existing chat timeout

**Scale/Scope**: One additive summary table, an injected summarization service, existing conversation-store and chat-service flow, and a `summarize` trace event. No message deletion, external API contract change outside optional trace entries, or new dependency.

## Constitution Check

| Principle | Status | Design evidence |
|---|---|---|
| I. Layered architecture and explicit contracts | PASS | `ChatService` orchestrates the injected summarizer and `ConversationStore`; SQLite persistence remains in the store adapter; HTTP exposes trace through the existing controller. |
| II. Validate at boundaries | PASS | Validate nonempty summary output and its estimated token ceiling before persistence; validate database state through explicit store methods; the existing chat request remains Zod-validated. |
| III. Tests and quality | PASS | Add deterministic summarizer fakes and isolated `:memory:` persistence tests; no provider calls are required; full suite and typecheck remain the release gates. |
| IV. Security and secrets | PASS | Reuse existing model configuration without reading `.env`; test doubles avoid network access; original conversation records are not deleted. |
| V. Simplicity and controlled effects | PASS | Reuse SQLite, existing `estimateTokens`, model factory and trace mechanism; add one table and one summarizer contract without packages or parallel persistence systems. |

**Gate result**: PASS. No unresolved specification questions or constitution violations.

## Phase 0: Research

See [research.md](./research.md). Repository evidence confirms the existing SQLite conversation adapter, the injected `BaseChatModel` factory, chat-context composition, trace sequencing, and fake-strategy test conventions. The design reuses these seams and introduces no new technology.

## Phase 1: Design & Contracts

### Data and state

See [data-model.md](./data-model.md). `conversation_summaries` holds one summary and a high-water message ID per conversation. A batch query selects the eight oldest unsummarized messages strictly older than the eight latest historical messages. An optimistic checkpoint update prevents concurrent requests from applying the same batch twice. The original `messages` rows remain unchanged.

### Summarization and chat integration

- Add a `ConversationSummarizer` interface that accepts the previous summary (or `null`) and one batch of eight messages, and returns summary text plus the model call's reported input-token usage.
- Implement the production summarizer with the existing `createModel` factory; constrain its instruction to preserve decisions, facts, and pending work, and validate nonempty text and `estimateTokens(summary) <= 150` before storing it.
- Inject the summarizer in `ChatServiceDependencies`; `startServer` supplies the production implementation while tests pass a deterministic fake.
- In the chat flow, read the previous history, summary checkpoint, and eligible batches before appending the current user message; append that message using existing behavior, then summarize only the captured complete batches before strategy execution. This keeps the current request separate from the eight-message historical window. Use the existing chat timeout. Translate generation or persistence failures into a summary-domain error; leave the checkpoint unchanged.
- For a successful update, prepend a `summarize` trace draft containing the number of messages summarized, then resequence it with the strategy trace. The event does not expose summary text. `/chat` returns it only under existing `includeTrace`.
- Compose the persisted summary with the latest eight prior messages and current user request. Include summary characters in `contextBreakdown.history`; `historyMessages` remains the count of original messages only.
- Add each synchronous summary model call to `llmCalls` and its actual input tokens to `promptTokens`; if any contributing summary call has no valid usage, the turn's real usage is `null`.

### Interface contract

See [contracts/chat-summary-trace.md](./contracts/chat-summary-trace.md). The existing `/chat` response shape remains unchanged unless `includeTrace` is enabled; trace may then contain one `summarize` event per persisted batch.

### Validation guide

See [quickstart.md](./quickstart.md) for focused and full validation commands and expected outcomes.

## Project Structure

### Documentation (this feature)

```text
specs/011-history-summarization/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── chat-summary-trace.md
└── tasks.md                         # Produced by /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── trace.ts                     # Format summarize events
│   └── types.ts                     # Extend trace-event union
├── context/
│   └── tokens.ts                    # Reuse estimateTokens(summary)
├── http/
│   ├── server.ts                    # Wire summarizer and translate summary errors
│   └── server.test.ts               # Verify opt-in trace and failure contracts
├── services/
│   ├── chat-service.ts              # Coordinate summary, context, and metrics
│   ├── chat-service.test.ts         # Fake summarizer/cadence/context cases
│   ├── conversation-summarizer.ts   # Summarizer contract and model adapter
│   ├── conversation-summarizer.test.ts
│   └── domain-errors.ts             # Add summary-unavailable domain error
└── store/
    ├── conversation-store.ts        # Summary state/batch/update contract
    ├── sqlite-conversation-store.ts # conversation_summaries schema and queries
    └── sqlite-conversation-store.test.ts
```

**Structure Decision**: Extend the existing single TypeScript service. Keep persistence and its `conversation_summaries` table behind `ConversationStore`; keep summary generation in a focused service adapter; orchestrate it in the existing `ChatService`; expose the event through existing trace and `/chat` includeTrace handling.

## Post-Design Constitution Check

| Principle | Status | Design evidence |
|---|---|---|
| I. Layered architecture and explicit contracts | PASS | `ConversationSummarizer` and `ConversationStore` are injected contracts; the controller does not access the database or model. |
| II. Validate at boundaries | PASS | The model result is validated for nonempty content and the 150-estimated-token ceiling before persistence; summary state is returned through a typed store contract. |
| III. Tests and quality | PASS | Model behavior is faked in service tests; SQLite state is tested in memory; trace and HTTP behavior are covered without external calls. |
| IV. Security and secrets | PASS | Production uses the existing model factory; tests do not read secrets or call providers; trace events contain only a batch count. |
| V. Simplicity and controlled effects | PASS | Existing SQLite schema initialization, model factory, token estimator, and trace sequence are reused; no message deletion or new package is introduced. |

**Post-design gate result**: PASS. No violations require complexity justification.

## Complexity Tracking

No constitution violations or additional architectural projects are proposed.
