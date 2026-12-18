# Contract: Conversation Summary Trace Event

## Surface

`POST /chat` retains its existing request and response shape. When `includeTrace` is `true`, the `trace` array may include the following event for each newly persisted summary batch:

```json
{
  "type": "summarize",
  "sequence": 1,
  "messageCount": 8
}
```

## Semantics

- The event is emitted only after the new summary and checkpoint are committed.
- `messageCount` is exactly eight.
- The event precedes the reasoning-strategy trace events for the response and shares their monotonically increasing sequence.
- A request with no complete pending batch does not include a `summarize` event.
- The event does not contain source-message content or the summary text.
- Without `includeTrace`, the response omits `trace` as it does today.

## Failure behavior

If summarization or validation fails, the current chat operation reports an explicit error. The prior summary remains usable, the checkpoint does not advance, and no success-shaped `summarize` event is returned.

The HTTP boundary returns `503` with this error shape for summary-generation or summary-persistence failures:

```json
{
  "error": {
    "code": "CONVERSATION_SUMMARY_UNAVAILABLE",
    "message": "Conversation summary is temporarily unavailable"
  }
}
```
