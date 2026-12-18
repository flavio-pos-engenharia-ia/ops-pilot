# Quickstart: Persistent Chat History

## Prerequisites

- Node.js 24 and the dependencies in the repository lockfile.
- No OpenRouter credentials or external model service are required for these checks; tests inject deterministic fake strategies.

## Validate the feature

Run the focused tests:

```sh
node --import tsx --test \
  src/store/sqlite-conversation-store.test.ts \
  src/services/chat-service.test.ts \
  src/services/chat-service.persistence.test.ts \
  src/http/server.test.ts
```

Expected outcomes:

- SQLite tests use isolated `:memory:` databases and verify create, ordered append, recent-message selection, and instance isolation.
- Service and HTTP tests use fake strategies and verify new and resumed conversations, conversation isolation, `historyMessages`, request validation, and unknown-ID errors.
- No test invokes a live model provider.

Run the project quality gates:

```sh
npm run typecheck
npm test
```

Both commands should complete successfully.

## Acceptance walkthrough

1. Send `POST /chat` with a valid `message` and no `conversationId`; confirm the `200` response includes a new `conversationId` and `metrics.historyMessages: 0`.
2. Send another message with that `conversationId`; confirm the same ID is returned and the count reflects the earlier messages used.
3. Continue until the conversation has more than 12 prior messages; confirm `metrics.historyMessages` remains 12 and the oldest stored messages are not removed.
4. Send a well-formed unknown ID; confirm HTTP `404` with `CONVERSATION_NOT_FOUND`, and confirm the strategy was not called.

For exact request and response fields, see [the conversation contract](./contracts/chat-conversations.md). For persisted fields and ordering, see [the data model](./data-model.md).
