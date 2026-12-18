import assert from "node:assert/strict";
import test from "node:test";
import { createArenaStrategies } from "./arena.js";

test("arena registers original and reflected strategies without creating a model", () => {
  let modelFactoryCalls = 0;
  const strategies = createArenaStrategies({
    tools: [],
    modelFactory: () => {
      modelFactoryCalls += 1;
      throw new Error("Model factory should be lazy");
    },
  });

  assert.deepEqual(
    strategies.map(({ name }) => name),
    [
      "react",
      "plan-and-execute",
      "reflect:react",
      "reflect:plan-and-execute",
    ],
  );
  assert.equal(modelFactoryCalls, 0);
});
