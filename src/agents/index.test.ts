import assert from "node:assert/strict";
import test from "node:test";
import { createStrategyRegistry } from "./index.js";

test("strategy registry exposes base strategies without creating a model", () => {
  let modelFactoryCalls = 0;
  const registry = createStrategyRegistry({
    tools: [],
    modelFactory: () => {
      modelFactoryCalls += 1;
      throw new Error("Model factory should be lazy");
    },
  });

  assert.deepEqual([...registry.keys()], ["react", "plan-and-execute", "reflect:react"]);
  assert.equal(registry.get("react")?.name, "react");
  assert.equal(registry.get("plan-and-execute")?.name, "plan-and-execute");
  assert.equal(modelFactoryCalls, 0);
});
