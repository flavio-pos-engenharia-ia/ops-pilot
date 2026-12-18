import { env, pipeline } from "@huggingface/transformers";
import { resolve } from "node:path";

const MODEL_ID = "onnx-community/all-MiniLM-L6-v2-ONNX";
const EMBEDDING_DIMENSIONS = 384;
const NORMALIZATION_TOLERANCE = 1e-3;

export interface EmbeddingTensor {
  data: unknown;
  dims: number[];
}

export interface EmbeddingPipelineOptions {
  pooling: "mean";
  normalize: true;
}

export type EmbeddingPipeline = (
  text: string,
  options: EmbeddingPipelineOptions,
) => Promise<EmbeddingTensor>;

export type EmbeddingPipelineLoader = () => Promise<EmbeddingPipeline>;
export type EmbeddingFunction = (text: string) => Promise<Float32Array>;

export function validateEmbedding(value: unknown): Float32Array {
  if (!(value instanceof Float32Array) || value.length !== EMBEDDING_DIMENSIONS) {
    throw new TypeError(
      `Embedding must be a ${EMBEDDING_DIMENSIONS}-dimensional Float32Array`,
    );
  }

  let squaredNorm = 0;
  for (const component of value) {
    if (!Number.isFinite(component)) {
      throw new TypeError("Embedding components must be finite numbers");
    }
    squaredNorm += component * component;
  }

  if (Math.abs(Math.sqrt(squaredNorm) - 1) > NORMALIZATION_TOLERANCE) {
    throw new TypeError("Embedding must be L2-normalized");
  }

  return new Float32Array(value);
}

async function loadFeatureExtractionPipeline(): Promise<EmbeddingPipeline> {
  env.cacheDir = resolve("data/transformers-cache");
  return pipeline("feature-extraction", MODEL_ID);
}

export function createEmbeddingFunction(
  loadPipeline: EmbeddingPipelineLoader = loadFeatureExtractionPipeline,
): EmbeddingFunction {
  let pipelinePromise: Promise<EmbeddingPipeline> | undefined;

  return async (text) => {
    const input = text.trim();
    if (!input) {
      throw new TypeError("Embedding input must be non-empty text");
    }

    if (!pipelinePromise) {
      pipelinePromise = loadPipeline().catch((error: unknown) => {
        pipelinePromise = undefined;
        throw error;
      });
    }

    const extractor = await pipelinePromise;
    const output = await extractor(input, {
      pooling: "mean",
      normalize: true,
    });

    if (
      output.dims.length !== 2 ||
      output.dims[0] !== 1 ||
      output.dims[1] !== EMBEDDING_DIMENSIONS
    ) {
      throw new TypeError(
        `Embedding output must have shape [1, ${EMBEDDING_DIMENSIONS}]`,
      );
    }

    return validateEmbedding(output.data);
  };
}

export const embedText = createEmbeddingFunction();
