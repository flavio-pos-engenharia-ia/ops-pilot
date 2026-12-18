export abstract class DomainError extends Error {
  protected constructor(
    message: string,
    readonly code: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ServiceNotFoundError extends DomainError {
  constructor(slug: string) {
    super(`Service '${slug}' was not found`, "SERVICE_NOT_FOUND");
  }
}

export class IncidentNotFoundError extends DomainError {
  constructor(id: number) {
    super(`Incident '${id}' was not found`, "INCIDENT_NOT_FOUND");
  }
}

export class ConversationNotFoundError extends DomainError {
  constructor(id: string) {
    super(`Conversation '${id}' was not found`, "CONVERSATION_NOT_FOUND");
  }
}

export class InvalidIncidentSeverityError extends DomainError {
  constructor(severity: string) {
    super(`Incident severity '${severity}' is invalid`, "INVALID_INCIDENT_SEVERITY");
  }
}

export class UnknownStrategyError extends DomainError {
  constructor(name: string) {
    super(`Strategy '${name}' is not registered`, "UNKNOWN_STRATEGY");
  }
}

export class ChatTimeoutError extends DomainError {
  constructor() {
    super("Chat execution timed out", "CHAT_TIMEOUT");
  }
}

export class MemoryUnavailableError extends DomainError {
  constructor(cause: unknown) {
    super("Memory operation failed", "MEMORY_UNAVAILABLE", { cause });
  }
}

export class ConversationSummaryUnavailableError extends DomainError {
  constructor(cause: unknown) {
    super("Conversation summary operation failed", "CONVERSATION_SUMMARY_UNAVAILABLE", {
      cause,
    });
  }
}

export class ModelUnavailableError extends DomainError {
  constructor(cause: unknown) {
    super("Language model operation failed", "MODEL_UNAVAILABLE", {
      cause,
    });
  }
}

export class RequestNotFoundError extends DomainError {
  constructor(id: string) {
    super(`Request '${id}' was not found`, "REQUEST_NOT_FOUND");
  }
}

export class RequestTracePersistenceError extends DomainError {
  constructor(cause: unknown) {
    super("Request trace operation failed", "REQUEST_TRACE_UNAVAILABLE", {
      cause,
    });
  }
}

export class ApprovalNotFoundError extends DomainError {
  constructor(id: string) {
    super(`Approval '${id}' was not found`, "APPROVAL_NOT_FOUND");
  }
}

export class ApprovalAlreadyResolvedError extends DomainError {
  constructor(id: string) {
    super(
      `Approval '${id}' has already been resolved`,
      "APPROVAL_ALREADY_RESOLVED",
    );
  }
}
