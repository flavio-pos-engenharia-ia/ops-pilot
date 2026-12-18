import { loadMercadinhoFixture } from "../store/seed-mercadinho.js";
import { MemoryIncidentStore } from "./memory-incident-store.js";

export async function createSeededMemoryStore(
  now?: () => Date,
): Promise<MemoryIncidentStore> {
  return new MemoryIncidentStore(loadMercadinhoFixture(), now);
}
