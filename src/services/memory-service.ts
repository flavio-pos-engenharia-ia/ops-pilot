import type { MemoryStore } from "../memory/memory-store.js";
import { MemoryUnavailableError } from "./domain-errors.js";

export class MemoryService {
  constructor(private readonly memory: MemoryStore) {}

  async remember(userId: string, fact: string): Promise<boolean> {
    try {
      return await this.memory.remember(userId, fact);
    } catch (error) {
      throw new MemoryUnavailableError(error);
    }
  }
}
