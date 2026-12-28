const EXPECTED_EMBEDDING_DIMENSIONS = 384;
const CF_BATCH_SIZE = 16;
const CF_MAX_CONCURRENCY = 4;

interface CloudflareAIEmbeddingResponse {
  result?: {
    data?: number[][];
    shape?: number[];
  };
  success?: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  messages?: string[];
}

interface ExtractorOutput {
  data: Float32Array | number[];
}

type FeatureExtractor = (
  text: string,
  options: { pooling: "mean"; normalize: true }
) => Promise<ExtractorOutput>;

let localExtractorPromise: Promise<FeatureExtractor> | null = null;

export function validateEmbeddingVectors(vectors: number[][], expectedCount: number): number[][] {
  if (vectors.length !== expectedCount) {
    throw new Error(
      `Embedding count mismatch: expected ${expectedCount}, received ${vectors.length}.`
    );
  }
  for (let i = 0; i < vectors.length; i++) {
    const vec = vectors[i];
    if (!Array.isArray(vec) || vec.length !== EXPECTED_EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Invalid embedding dimension at index ${i}: expected ${EXPECTED_EMBEDDING_DIMENSIONS}, got ${
          Array.isArray(vec) ? vec.length : typeof vec
        }.`
      );
    }
    if (!vec.every((v) => typeof v === "number" && Number.isFinite(v))) {
      throw new Error(`Invalid non-finite embedding value at index ${i}.`);
    }
  }
  return vectors;
}

async function getLocalExtractor(): Promise<FeatureExtractor> {
  if (!localExtractorPromise) {
    localExtractorPromise = import("@xenova/transformers")
      .then(async ({ pipeline }) => {
        const extractor = await pipeline(
          "feature-extraction",
          "Xenova/bge-small-en-v1.5"
        );
        return extractor as unknown as FeatureExtractor;
      })
      .catch((err) => {
        // Reset cached promise on failure so subsequent calls can retry initialization.
        localExtractorPromise = null;
        throw err;
      });
  }
  return localExtractorPromise;
}

/**
 * Generates 384-dimensional normalized vector embeddings using the local ONNX
 * bge-small-en-v1.5 model (ADR-0005).
 */
async function generateLocalEmbeddings(texts: string[]): Promise<number[][]> {
  const extractor = await getLocalExtractor();
  const results: number[][] = [];
  for (const text of texts) {
    const output = await extractor(text, { pooling: "mean", normalize: true });
    results.push(Array.from(output.data));
  }
  return validateEmbeddingVectors(results, texts.length);
}

async function fetchCloudflareBatch(
  url: string,
  token: string,
  batch: string[]
): Promise<number[][]> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: batch }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Cloudflare Workers AI error (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as CloudflareAIEmbeddingResponse;
  if (!data.success || !data.result?.data) {
    throw new Error(
      `Cloudflare Workers AI returned invalid response: ${JSON.stringify(data)}`
    );
  }

  return validateEmbeddingVectors(data.result.data, batch.length);
}

/**
 * Generates 384-dimensional vector embeddings using Cloudflare Workers AI
 * (@cf/baai/bge-small-en-v1.5). Batches up to 16 texts per call with bounded
 * concurrency of 4 requests. Falls back to local @xenova/transformers on error.
 */
export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  if (!texts || texts.length === 0) {
    return [];
  }

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();

  if (accountId && token) {
    try {
      const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-small-en-v1.5`;
      const batches: string[][] = [];
      for (let i = 0; i < texts.length; i += CF_BATCH_SIZE) {
        batches.push(texts.slice(i, i + CF_BATCH_SIZE));
      }

      const allEmbeddings: number[][] = [];
      for (let i = 0; i < batches.length; i += CF_MAX_CONCURRENCY) {
        const wave = batches.slice(i, i + CF_MAX_CONCURRENCY);
        const waveResults = await Promise.all(
          wave.map((batch) => fetchCloudflareBatch(url, token, batch))
        );
        for (const result of waveResults) {
          allEmbeddings.push(...result);
        }
      }

      return validateEmbeddingVectors(allEmbeddings, texts.length);
    } catch (cfError) {
      console.warn(
        "[Embeddings] Cloudflare Workers AI request failed, falling back to local bge-small-en-v1.5 (ADR-0005):",
        cfError instanceof Error ? cfError.message : String(cfError)
      );
    }
  }

  return generateLocalEmbeddings(texts);
}
