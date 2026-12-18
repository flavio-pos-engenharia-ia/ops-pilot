# Research: Sumarização Progressiva do Histórico

## Existing repository evidence

- `src/store/conversation-store.ts` is the persistence contract and `src/store/sqlite-conversation-store.ts` owns SQLite schema initialization and message queries.
- Conversation messages have monotonically increasing SQLite IDs and an index on `(conversation_id, id)`, providing a stable checkpoint for batches without changing or deleting source messages.
- `ChatService` composes prior history and the current request, injects stores through `ChatServiceDependencies`, and keeps model orchestration out of the HTTP controller.
- `src/agents/model.ts` centralizes validated OpenRouter configuration and returns a LangChain `ChatOpenAI` instance. Existing strategies accept a `modelFactory`; tests commonly inject deterministic fake strategies or models.
- `src/context/tokens.ts` exports `estimateTokens(text)` as the project's approximate `ceil(characters / 4)` rule.
- `src/agents/types.ts` and `src/agents/trace.ts` define trace drafts, sequence events, and format known event types. The controller returns trace only when `includeTrace` is enabled.
- Store tests use `SqliteConversationStore(":memory:")`; service tests inject fakes and do not require provider credentials.

## Decisions

### Persist summary and progress together in SQLite

- **Decision**: Add one row per conversation in the requested `conversation_summaries` table, containing summary text and the last incorporated message ID. Keep original message rows.
- **Rationale**: The repository already uses SQLite and an injected conversation-store contract. Message IDs form an ordered, durable checkpoint, and preserving source rows avoids destructive history loss.
- **Alternatives considered**: Store the summary in process memory (not durable); rewrite/delete old messages (loses original history and violates the spec); add another database or package (conflicts with the constitution).

### Trigger on complete batches that have left the recent window

- **Decision**: Select the eight oldest messages after the saved checkpoint that are strictly older than the eight latest prior messages. Do not call the summarizer if fewer than eight are eligible. Continue through complete batches when a backlog exists.
- **Rationale**: A stable message-ID high-water mark prevents request-frequency-based summarization and ensures each source message is incorporated once.
- **Alternatives considered**: Summarize on every request after the first overflow (explicitly disallowed); summarize a variable-size overflow (breaks the requested eight-message cadence); mark each message with a separate status (more state than a single ordered checkpoint needs).

### Merge and validate the summary before advancing progress

- **Decision**: Inject a `ConversationSummarizer` that receives the prior summary and one eight-message batch. Validate its nonempty result and `estimateTokens(result) <= 150` before atomically updating text and checkpoint.
- **Rationale**: Reusing the existing estimator makes the upper bound deterministic across providers. Performing generation before the database update preserves the previous summary when generation fails; an atomic compare-and-swap checkpoint prevents concurrent duplicate application.
- **Alternatives considered**: Truncate model output (can cut off a fact or pending item); accept oversize output (violates the specified limit); persist summary before generation completes (can lose the last valid summary).

### Reuse the configured model and fake the summarizer in tests

- **Decision**: Build the production summarizer with the existing `createModel` factory and inject it into `ChatService`; use an injected fake in all tests.
- **Rationale**: This preserves the current OpenRouter configuration and keeps the storage/service tests deterministic and offline.
- **Alternatives considered**: Construct another provider client (duplicates configuration); make tests call the provider (non-reproducible and requires secrets); use a hardcoded summary implementation in production (does not summarize actual conversation content).

### Represent the update as a trace event

- **Decision**: Add a `summarize` trace event with the number of messages in the completed batch; sequence it before strategy events and return it through existing `includeTrace` behavior.
- **Rationale**: Trace events are already the project's observable record of agent actions. A count documents the state change without repeating conversation content in the event.
- **Alternatives considered**: Add an independent event persistence system (unneeded for the current trace contract); put the full summary text in the event (duplicates context and unnecessarily exposes content).

### Include summary work in chat metrics

- **Decision**: Count each synchronous summarization call executed for a response in that turn's `llmCalls` and `promptTokens`; missing valid input usage makes the real total unavailable. Count summary text as part of estimated `contextBreakdown.history`, but not as a message in `historyMessages`.
- **Rationale**: The summary call contributes to the context used by the answer, and the existing context-usage contract distinguishes real model usage from estimates.
- **Alternatives considered**: Ignore the summary model call (underreports contributing usage); count the summary as a message (misstates actual conversation message count); add a new breakdown category (unrequested response-shape expansion).
