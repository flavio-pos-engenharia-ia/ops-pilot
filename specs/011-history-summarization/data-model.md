# Data Model: Sumarização Progressiva do Histórico

The summary is durable per conversation; source messages remain in the existing message store. A message is considered summarized only when its ID is at or below the persisted high-water mark.

## Conversation summary

One record per conversation in `conversation_summaries`.

| Field | Type | Constraints |
|---|---|---|
| `conversationId` | string | Required; unique primary key; references an existing conversation. |
| `summary` | string | Required after the first successful batch; trimmed and nonempty; `estimateTokens(summary) <= 150`. |
| `summarizedThroughMessageId` | integer | Required; nonnegative high-water message ID for the last message included in the summary. |

### Lifecycle

1. A conversation without a summary has an effective checkpoint of `0` and no summary text.
2. The store identifies messages with IDs greater than the checkpoint and older than the eight latest historical messages.
3. If fewer than eight eligible messages exist, retain the current summary and checkpoint and do not invoke the summarizer.
4. For a complete batch, select the eight oldest eligible messages in ascending ID order.
5. The summarizer merges that batch with the previous summary (if any), preserving decisions, facts, and pending work.
6. Validate that the result is nonempty and within the 150-token estimated ceiling.
7. Atomically persist the new summary and the ID of the batch's final message. Only then emit the `summarize` event.
8. Repeat for further complete batches already pending. A generation or persistence error leaves the previous committed checkpoint intact.

The store update compares the expected previous checkpoint. If another request has already advanced it, the stale update must not overwrite the newer summary or emit a duplicate event; the service reloads the committed summary state.

## Conversation message

Existing ordered message, unchanged by summarization.

| Field | Type | Constraints |
|---|---|---|
| `id` | integer | Existing increasing SQLite message identifier; used for stable batch ordering and checkpoints. |
| `conversationId` | string | Required; references the owning conversation. |
| `role` | `user` or `assistant` | Existing constrained role. |
| `content` | string | Existing nonblank message content; original text remains persisted. |

The prompt includes up to eight previous messages plus the current user request as a separate fragment. Summarized messages are not reintroduced as individual messages; their meaning enters through the persisted summary.

## Summarization event

One event per successfully committed eight-message batch.

| Field | Type | Constraints |
|---|---|---|
| `type` | string literal | Exactly `summarize`. |
| `sequence` | integer | Assigned in order with the strategy trace. |
| `messageCount` | integer | Exactly `8`; count of messages incorporated by this update. |

The event contains no message or summary text. It appears in the response trace only when the existing `includeTrace` option is enabled.

## Summary model call

The summarizer is invoked once for each complete batch. It may return valid summary text even when the provider omits token-usage metadata; usage absence affects response metrics but does not invalidate otherwise valid summary content.

| Field | Type | Constraints |
|---|---|---|
| `inputTokens` | integer or `null` | Nonnegative LangChain `usage_metadata.input_tokens`; `null` when absent or invalid. |
| `callCount` | integer | Exactly one for each summarizer invocation. |

## Chat metrics impact

- `llmCalls`: includes each synchronous summarizer invocation made while preparing this response, in addition to strategy calls.
- `promptTokens`: includes actual `usage_metadata.input_tokens` for those summarizer calls. If any contributing summary call has invalid or absent usage, the turn total is `null`.
- `contextBreakdown.history`: estimates the formatted recent history and persisted summary text with the existing character-count/4 estimator.
- `historyMessages`: continues to count original recent messages only; the summary is not a message.
