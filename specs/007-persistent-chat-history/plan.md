# Implementation Plan: Persistent Chat History

**Branch**: `007-persistent-chat-history` | **Date**: 2026-12-11 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/007-persistent-chat-history/spec.md`

## Summary

Extend `POST /chat` to create or continue a persistent conversation. Store the user message before strategy execution and append the assistant response only after success. Add at most the 12 most recent prior messages to the strategy input, and return `conversationId` plus the `historyMessages` count. Keep the existing strategy interface by composing role-labelled history and the current message into the question text.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, strict mode

**Primary Dependencies**: Existing Express, Zod, LangChain/LangGraph; built-in `node:sqlite` and `node:crypto`; no new packages

**Storage**: SQLite via `DatabaseSync`, using the existing `OPSPILOT_DB` path and `./data/opspilot.db` default

**Testing**: `node:test` through `tsx`; in-memory SQLite (`:memory:`) and fake reasoning strategies

**Target Platform**: Linux server

**Project Type**: Express web service

**Performance Goals**: Read no more than 12 prior messages per chat request; retain the existing 180-second strategy execution timeout

**Constraints**: Validate the optional request identifier with Zod; preserve a submitted user message when generation fails without persisting an assistant response; isolate history by conversation; preserve existing response fields and behavior

**Scale/Scope**: One additive conversation and message schema, the existing `/chat` operation, and focused store/service/HTTP tests. Conversation listing, editing, deletion, authentication, and retention management are out of scope.

## Constitution Check

| Principle | Status | Design evidence |
|---|---|---|
| I. Layered architecture and explicit contracts | PASS | HTTP validation/controller → `ChatService` → `ConversationStore`; SQLite implementation remains behind the store contract. |
| II. Validate at boundaries | PASS | Zod validates `conversationId` alongside existing `/chat` fields; stored message roles are constrained to the domain values. |
| III. Tests and quality | PASS | Store tests use isolated `:memory:` SQLite; service and HTTP tests use deterministic fake strategies; run typecheck and tests. |
| IV. Security and secrets | PASS | No secret handling changes; conversation IDs are opaque and generated locally; no external service is needed for tests. |
| V. Simplicity and controlled effects | PASS | Reuse the current SQLite file and runtime dependencies; do not modify reasoning strategy implementations or add a new package. |

**Gate result**: PASS. No constitution violations or unresolved clarifications.

## Project Structure

### Documentation (this feature)

```text
specs/007-persistent-chat-history/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── chat-conversations.md
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
src/
├── controllers/
│   └── chat-controller.ts             # Validate/return conversation fields
├── http/
│   ├── server.ts                      # Wire the persistent store at startup
│   └── server.test.ts                 # HTTP contract and error coverage
├── services/
│   ├── chat-service.ts                # Load context, execute, persist exchange
│   ├── chat-service.test.ts
│   ├── chat-service.persistence.test.ts
│   └── domain-errors.ts               # Unknown conversation error
└── store/
    ├── conversation-store.ts          # Conversation/message domain contract
    ├── sqlite-conversation-store.ts    # SQLite persistence
    └── sqlite-conversation-store.test.ts
```

**Structure Decision**: Extend the existing single TypeScript service. Keep the conversation persistence contract and SQLite adapter alongside `OpsStore` in `src/store/`; keep orchestration in the existing chat service and HTTP integration points.

## Post-Design Constitution Check

| Principle | Status | Design evidence |
|---|---|---|
| I. Layered architecture and explicit contracts | PASS | Persistence is injected through `ConversationStore`; the controller does not access SQLite. |
| II. Validate at boundaries | PASS | The HTTP body validates `conversationId`; unknown but well-formed IDs become a domain error mapped at the HTTP boundary. |
| III. Tests and quality | PASS | Persistence is tested with isolated in-memory SQLite; deterministic fake strategies cover history composition and API behavior. |
| IV. Security and secrets | PASS | No credentials are persisted or exposed; tests do not invoke external providers. |
| V. Simplicity and controlled effects | PASS | Existing database configuration and `node:sqlite` are reused; the reasoning-strategy contract remains unchanged. |

**Post-design gate result**: PASS. No violations require complexity justification.
