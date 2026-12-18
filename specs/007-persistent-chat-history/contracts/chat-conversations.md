# Contract: Chat Conversations

This contract describes the conversation-related additions to the existing `POST /chat` API. Existing strategy, reflection, trace, timeout, and error behavior remains as documented in [the chat API contract](../../003-chat-api/contracts/chat-api.md).

## Request additions

`conversationId` is optional:

```json
{
  "message": "Continue a investigação",
  "conversationId": "e88ebd30-b93e-41b8-85df-e5088a1e480d"
}
```

- Omit `conversationId` to start a new conversation.
- Supply a non-empty string `conversationId` to continue an existing conversation.
- A malformed or blank identifier is rejected with HTTP `400` and the existing `issues` validation shape.

## Successful response additions

Every successful response includes the corresponding `conversationId`. The metrics add the number of prior messages used:

```json
{
  "conversationId": "e88ebd30-b93e-41b8-85df-e5088a1e480d",
  "answer": "A investigação continua ...",
  "metrics": {
    "llmCalls": 1,
    "latencySeconds": 1.234,
    "historyMessages": 4
  }
}
```

- For a new conversation, the response contains the generated identifier.
- `historyMessages` counts prior user and assistant messages included in the strategy input. It ranges from 0 to 12 and excludes the current request.
- Only the 12 most recent prior messages are used. They are presented in chronological order with their roles; older messages remain persisted.
- `trace` remains omitted by default and is returned only when `includeTrace` is `true`.

## Unknown conversation

A well-formed identifier that does not identify a stored conversation is rejected before strategy execution:

```http
HTTP/1.1 404 Not Found
```

```json
{
  "error": {
    "code": "CONVERSATION_NOT_FOUND",
    "message": "Conversation not found"
  }
}
```

## Persistence behavior

- The user message is appended before strategy execution.
- The assistant answer is appended only after strategy execution succeeds.
- On a failed strategy execution, the user message remains available in the conversation, no assistant message is appended, and the request returns an error rather than a successful partial exchange.
- Creating a conversation without an identifier and continuing a conversation both use the same success response shape.
