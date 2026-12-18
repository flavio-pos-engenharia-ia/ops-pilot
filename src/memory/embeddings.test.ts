import assert from "node:assert/strict";
import test from "node:test";
import {
  createEmbeddingFunction,
  type EmbeddingPipelineLoader,
} from "./embeddings.js";

function unitVector(): Float32Array {
  const vector = new Float32Array(384);
  vector[0] = 1;
  return vector;
}

function fakeLoader(
  output = unitVector(),
  onOptions?: (options: { pooling: string; normalize: boolean }) => void,
): EmbeddingPipelineLoader {
  return async () => async (_text, options) => {
    onOptions?.(options);
    return { data: output, dims: [1, output.length] };
  };
}

test("embedding function initializes once and requests mean-pooled normalized vectors", async () => {
  let loadCalls = 0;
  let options: { pooling: string; normalize: boolean } | undefined;
  const loader: EmbeddingPipelineLoader = async () => {
    loadCalls += 1;
    return fakeLoader(unitVector(), (value) => {
      options = value;
    })();
  };
  const embed = createEmbeddingFunction(loader);

  const [first, second] = await Promise.all([
    embed("first text"),
    embed("second text"),
  ]);

  assert.equal(loadCalls, 1);
  assert.deepEqual(options, { pooling: "mean", normalize: true });
  assert.equal(first.length, 384);
  assert.notEqual(first, second);
});

test("embedding function rejects invalid input and malformed model output", async () => {
  const embed = createEmbeddingFunction(fakeLoader(new Float32Array(3)));

  await assert.rejects(embed("   "), /non-empty/i);
  await assert.rejects(embed("valid text"), /\[1, 384\]/i);
});

test("embedding function retries pipeline initialization after a failure", async () => {
  let loadCalls = 0;
  const loader: EmbeddingPipelineLoader = async () => {
    loadCalls += 1;
    if (loadCalls === 1) {
      throw new Error("model files unavailable");
    }
    return fakeLoader()();
  };
  const embed = createEmbeddingFunction(loader);

  await assert.rejects(embed("first attempt"), /model files unavailable/);
  assert.equal((await embed("second attempt")).length, 384);
  assert.equal(loadCalls, 2);
});
