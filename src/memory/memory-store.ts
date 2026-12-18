export interface MemoryMatch {
  id: number;
  fact: string;
  createdAt: string;
  score: number;
}

export interface MemoryStore {
  remember(userId: string, fact: string): Promise<boolean>;
  recall(
    userId: string,
    query: string,
    limit?: number,
  ): Promise<MemoryMatch[]>;
  forget(userId: string, memoryId: number): Promise<boolean>;
}
