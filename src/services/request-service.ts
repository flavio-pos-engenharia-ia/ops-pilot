import type {
  PersistedRequestRecord,
  RequestTraceStore,
} from "../store/request-trace-store.js";
import {
  RequestNotFoundError,
  RequestTracePersistenceError,
} from "./domain-errors.js";

export class RequestService {
  constructor(private readonly requests: RequestTraceStore) {}

  async getById(requestId: string): Promise<PersistedRequestRecord> {
    let record: PersistedRequestRecord | null;
    try {
      record = await this.requests.getById(requestId);
    } catch (error) {
      throw new RequestTracePersistenceError(error);
    }

    if (!record || record.status !== "ok") {
      throw new RequestNotFoundError(requestId);
    }

    return {
      ...record,
      trace: [...record.trace].sort(
        (left, right) => left.sequence - right.sequence,
      ),
    };
  }
}
