# Quickstart: Sumarização Progressiva do Histórico

## Prerequisites

- Node.js 24 and project dependencies installed.
- No `.env` content needs to be read for tests; all summarizer tests use fakes.

## Automated validation

Run the focused persistence, summarizer, chat-service, and HTTP tests:

```sh
node --import tsx --test \
  src/store/sqlite-conversation-store.test.ts \
  src/services/conversation-summarizer.test.ts \
  src/services/chat-service.test.ts \
  src/http/server.test.ts
```

Then run the required project gates:

```sh
npm run typecheck
npm test
```

Expected outcomes:

- Fewer than eight unsummarized messages outside the recent window produce no summarizer invocation.
- Every complete batch of eight is merged once into the previous summary and advances the stored message checkpoint.
- The composed context includes the summary and up to eight prior messages; `historyMessages` counts original messages only.
- Summary work contributes to `llmCalls` and real `promptTokens`; missing real usage remains unavailable.
- A successful batch contributes one `summarize` event to an opted-in trace.
- Failed generation or persistence leaves the previous summary/checkpoint intact and can be retried.
- Tests complete without real provider or network calls.

## Manual API check

1. Start the service using the project's configured runtime environment.
2. Continue a conversation through enough requests for eight historical messages to leave the recent window.
3. Submit `/chat` with `includeTrace: true` and the same `conversationId`.
4. Verify that a committed batch appears as a `summarize` event with `messageCount: 8`; subsequent requests reuse the summary and do not emit another event until the next complete batch is ready.
