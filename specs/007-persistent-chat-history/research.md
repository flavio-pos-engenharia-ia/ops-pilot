# Research: Persistent Chat History

## Decisions

### Persistence location and ownership

- **Decision**: Implement a `ConversationStore` contract with a SQLite adapter using the same `OPSPILOT_DB` file and default path as the current operations store. Keep the adapter independently injectable and closable.
- **Rationale**: The application already uses `node:sqlite`, initializes additive tables with `CREATE TABLE IF NOT EXISTS`, and exposes persistence through store contracts. Sharing the configured database keeps operational and conversation data in the same deployment-managed file without coupling the chat service to SQLite.
- **Alternatives considered**: A separate conversation database was rejected because it adds configuration and lifecycle complexity without a feature requirement. In-memory-only persistence was rejected because conversations must survive application restarts.

### Conversation identity and message ordering

- **Decision**: Generate opaque UUID conversation identifiers. Store conversation records separately from messages; messages reference their conversation and use an increasing SQLite row identifier to preserve append order.
- **Rationale**: A conversation record distinguishes an existing empty conversation from an unknown ID. A monotonic message key provides stable ordering without relying on timestamp precision.
- **Alternatives considered**: Inferring conversation existence from message rows was rejected because it cannot distinguish an empty existing conversation from an unknown identifier. Timestamps alone were rejected as the ordering key because multiple messages may be written at the same instant.

### History selection and prompt composition

- **Decision**: Fetch at most 12 prior messages for the requested conversation, ordered chronologically in the returned result. Compose them with explicit `user`/`assistant` labels ahead of the current request in the strategy question. Report the count actually included as `metrics.historyMessages`.
- **Rationale**: Current reasoning strategies accept a single question string; role-labelled composition adds conversation context without expanding or duplicating the strategy interface. The store can query newest-first with a bound limit and reverse the result to restore chronological order.
- **Alternatives considered**: Changing every strategy to accept LangChain message arrays was rejected as broader than this feature and inconsistent with the existing `StrategyInput` contract. Sending the full conversation was rejected because the specification fixes the context window at 12 messages.

### Message persistence and failure behavior

- **Decision**: Create or select the conversation, load its previous messages, and append the new user message before invoking the strategy. Append the assistant message only after a successful result. A failed strategy leaves the user message in the conversation and propagates an error; it never creates an assistant response.
- **Rationale**: This follows the supplied `runChat` reference sequence and preserves the user's submitted request for a later retry. The response remains error-shaped, not a successful incomplete exchange.
- **Alternatives considered**: Appending both messages only after strategy success was rejected because it would discard the submitted user message when generation fails. Batch-writing a completed pair was rejected because the requested store contract appends each role/content message in sequence.

### Unknown conversation IDs and HTTP behavior

- **Decision**: Reject a syntactically valid but unknown `conversationId` with HTTP `404` and `CONVERSATION_NOT_FOUND`, before invoking the strategy. Invalid or blank identifiers remain HTTP `400` validation errors.
- **Rationale**: The existing service represents missing domain records with explicit domain errors and maps known errors at the HTTP boundary. A distinct not-found response avoids silently starting a different conversation.
- **Alternatives considered**: Treating an unknown ID as a new conversation was rejected because it can mask client mistakes and break continuity. Returning `400` for a well-formed but unknown identifier was rejected because the request shape is valid and the referenced entity is absent.

### Verification approach

- **Decision**: Exercise persistence using isolated `:memory:` SQLite instances and exercise chat orchestration/API behavior with deterministic fake strategies.
- **Rationale**: This follows the repository's existing `node:test` and fake-strategy patterns and gives repeatable verification without a running model provider.
- **Alternatives considered**: Provider-backed tests were rejected because they are nondeterministic, require external credentials, and are unnecessary to verify history selection or persistence.

## Open Questions

None. Technical choices follow the repository's existing SQLite, layered-service, Zod-validation, and test conventions.
