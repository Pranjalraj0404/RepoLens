import { afterEach, describe, expect, it, vi } from "vitest";
import { searchCode, storeEmbedding } from "@/lib/ai/vector-search";

vi.mock("@/lib/db", () => ({ prisma: {} }));

describe("model-safe fallback retrieval", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function configureGemini() {
    vi.stubEnv("EMBEDDING_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "mock-key");
    vi.stubEnv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001");
  }

  it("uses only local vectors for retrieval if Gemini is unavailable", async () => {
    configureGemini();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 403 })),
    );
    const queryRaw = vi.fn<(...args: unknown[]) => Promise<unknown[]>>(async () => []);
    const db = { $queryRawUnsafe: queryRaw } as unknown as Parameters<typeof searchCode>[1];
    await expect(
      searchCode({ repositoryId: "repo", query: "authentication" }, db),
    ).resolves.toEqual([]);
    const vectorCalls = queryRaw.mock.calls.filter(([sql]) =>
      String(sql).includes('JOIN "Embedding"'),
    );
    expect(vectorCalls).toHaveLength(1);
    expect(vectorCalls[0][1]).toBe("repo");
    expect(vectorCalls[0][2]).toBe("ngram-rp");
    expect(JSON.parse(String(vectorCalls[0][3]))).toHaveLength(384);
  });

  it("searches Gemini and local embeddings separately after Gemini recovers", async () => {
    configureGemini();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ embeddings: [{ values: Array(384).fill(0.1) }] })),
      ),
    );
    const queryRaw = vi.fn<(...args: unknown[]) => Promise<unknown[]>>(async () => []);
    const db = { $queryRawUnsafe: queryRaw } as unknown as Parameters<typeof searchCode>[1];
    await searchCode({ repositoryId: "repo", query: "authentication" }, db);
    const vectorCalls = queryRaw.mock.calls.filter(([sql]) =>
      String(sql).includes('JOIN "Embedding"'),
    );
    expect(vectorCalls.map((args) => args[2])).toEqual(["gemini-embedding-001", "ngram-rp"]);
    expect(vectorCalls.every(([sql]) => String(sql).includes('e."model" = $2'))).toBe(true);
    expect(vectorCalls[0][3]).not.toEqual(vectorCalls[1][3]);
  });

  it("stores a fallback embedding using its real local model label", async () => {
    configureGemini();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 403 })),
    );
    const executeRaw = vi.fn<(...args: unknown[]) => Promise<number>>(async () => 1);
    const db = { $executeRawUnsafe: executeRaw } as unknown as Parameters<typeof storeEmbedding>[2];
    await storeEmbedding("chunk", "function authenticate() {}", db);
    expect(executeRaw.mock.calls[0][1]).toBe("chunk");
    expect(JSON.parse(String(executeRaw.mock.calls[0][2]))).toHaveLength(384);
    expect(executeRaw.mock.calls[0][3]).toBe("ngram-rp");
  });
});
