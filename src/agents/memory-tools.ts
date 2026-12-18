import { tool } from "@langchain/core/tools";
import { z } from "zod";
import type { MemoryStore } from "../memory/memory-store.js";

const forgetPreferenceSchema = z
  .object({
    memoryId: z
      .number()
      .int()
      .positive()
      .describe("ID positivo de uma preferência mostrada no contexto atual."),
  })
  .strict();

const userIdSchema = z.string().trim().min(1);

export interface ForgetPreferenceToolDependencies {
  userId: string;
  memoryIds: readonly number[];
  memory: MemoryStore;
}

export function createForgetPreferenceTool(
  dependencies: ForgetPreferenceToolDependencies,
) {
  const userId = userIdSchema.parse(dependencies.userId);
  const visibleMemoryIds = new Set(
    dependencies.memoryIds.map((memoryId) =>
      forgetPreferenceSchema.shape.memoryId.parse(memoryId),
    ),
  );

  return tool(
    async ({ memoryId }) => {
      if (!visibleMemoryIds.has(memoryId)) {
        return JSON.stringify({ forgotten: false });
      }

      const forgotten = await dependencies.memory.forget(userId, memoryId);
      return JSON.stringify({ forgotten });
    },
    {
      name: "forget_preference",
      description:
        "Use somente após um pedido explícito para esquecer uma preferência. Remova apenas um ID apresentado nas memórias relevantes deste contexto; não invente IDs. Se o alvo não estiver claro, peça esclarecimento sem chamar esta ferramenta.",
      schema: forgetPreferenceSchema,
    },
  );
}
