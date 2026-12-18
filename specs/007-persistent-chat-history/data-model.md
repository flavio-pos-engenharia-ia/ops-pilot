# Data Model: Persistent Chat History

## Conversation

Represents one independently resumable chat.

| Field | Type | Constraints |
|---|---|---|
| `id` | string | Primary key; generated opaque UUID; non-empty |

Relationships:

- One conversation has zero or more messages.
- A conversation exists independently of its messages so an empty existing conversation can be distinguished from an unknown identifier.

## Message

Represents one user or assistant entry in a conversation.

| Field | Type | Constraints |
|---|---|---|
| `id` | integer | Primary key; monotonically increasing insertion order |
| `conversationId` | string | Required foreign key to `Conversation.id` |
| `role` | `"user" \| "assistant"` | Required; no other roles are accepted |
| `content` | string | Required, non-empty text |

Relationships:

- Each message belongs to exactly one conversation.
- Messages are read in ascending `id` order. A history query selects the newest 12 for that conversation and returns the selected messages in ascending order.
- The user message is appended before strategy execution. The assistant message is appended only after successful generation.

## Request and result data

- A chat request may include `conversationId`. If omitted, history is empty and the service creates the conversation before appending the current user message and invoking the strategy.
- If supplied, `conversationId` must refer to an existing conversation; the store distinguishes an existing conversation with no messages (`[]`) from an unknown conversation (`null`).
- `historyMessages` is the number of prior messages used for the current response, between 0 and 12 inclusive. The current request is not counted.
- Strategy errors leave the current user message persisted but do not append an assistant message.

## State and validation

- Conversation state is persistent; messages are append-only for this feature, including user messages from failed generation attempts.
- Message roles are limited to `user` and `assistant`.
- Message ordering is established by append order, not by client-provided timestamps.
- The history window is per conversation and capped at 12 messages; older messages remain stored.
