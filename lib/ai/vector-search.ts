/**
 * CodeAtlas Vector Search Service
 *
 * Hybrid retrieval combining:
 * 1. Vector similarity search via pgvector (semantic)
 * 2. PostgreSQL full-text search (keyword/syntactic)
 *
 * Both are repository-scoped. Results are merged by weighted score.
 */

import { prisma } from "../db";
import {
  createEmbeddingSession,
  generateEmbedding,
  LOCAL_EMBEDDING_MODEL,
  vectorToPgvector,
} from "./embeddings";
import { chunkToEmbeddingText } from "./chunker";

export interface SearchResult {
  chunkId: string;
  fileId: string;
  repositoryId: string;
  path: string;
  language: string | null;
  chunkType: string;
  symbolName: string | null;
  content: string;
  startLine: number;
  endLine: number;
  score: number;
  matchType: "vector" | "fulltext" | "both";
}

export interface SearchOptions {
  repositoryId: string;
  query: string;
  limit?: number;
  minScore?: number;
  chunkType?: string;
  language?: string;
}

/**
 * Store an embedding for a code chunk in pgvector.
 */
export async function storeEmbedding(
  chunkId: string,
  content: string,
  prismaClient?: typeof prisma,
): Promise<void> {
  const db = prismaClient ?? prisma;
  const embeddingText = chunkToEmbeddingText({
    content,
    path: "",
    chunkType: "",
    language: null,
    symbolName: null,
    fileId: "",
    repositoryId: "",
    startLine: 0,
    endLine: 0,
    tokenCount: 0,
    hash: "",
  });
  const { vectors, model } = await createEmbeddingSession()([embeddingText]);
  const pgvector = vectorToPgvector(vectors[0]);

  await db.$executeRawUnsafe(
    `INSERT INTO "Embedding" ("id", "chunkId", "vector", "model", "createdAt")
     VALUES (gen_random_uuid()::text, $1, $2::vector, $3, NOW())
     ON CONFLICT ("chunkId") DO UPDATE SET "vector" = $2::vector, "model" = $3`,
    chunkId,
    pgvector,
    model,
  );
}

/**
 * Search for relevant code chunks using hybrid retrieval.
 */
export async function searchCode(
  options: SearchOptions,
  prismaClient?: typeof prisma,
): Promise<SearchResult[]> {
  const db = prismaClient ?? prisma;
  const { repositoryId, query, limit = 10, minScore = 0.1, chunkType, language } = options;

  // Generate query embedding
  const { vectors, model } = await createEmbeddingSession()([query]);
  // Search both spaces independently when Gemini is healthy, including chunks
  // indexed with the local fallback during a previous outage.
  const queryEmbeddings = [{ model, vector: vectors[0] }];
  if (model !== LOCAL_EMBEDDING_MODEL) {
    queryEmbeddings.push({ model: LOCAL_EMBEDDING_MODEL, vector: generateEmbedding(query) });
  }

  // ── Vector similarity search ────────────────────────────────────────
  // Build params for vector query: [repositoryId, activeModel, ...filters, queryVector, limit]
  const vectorParams: (string | number)[] = [repositoryId, model];
  const vectorFilters: string[] = [`c."repositoryId" = $1`, `e."model" = $2`];
  let vIdx = 3;
  if (chunkType) {
    vectorFilters.push(`c."chunkType" = $${vIdx}`);
    vectorParams.push(chunkType);
    vIdx++;
  }
  if (language) {
    vectorFilters.push(`c."language" = $${vIdx}`);
    vectorParams.push(language);
    vIdx++;
  }
  vectorParams.push("", Math.min(limit * 3, 30));
  const vQueryVectorIdx = vIdx;
  const vLimitIdx = vIdx + 1;

  const vectorResultLists = await Promise.all(
    queryEmbeddings.map(async (embedding) => {
      const params = [...vectorParams];
      params[1] = embedding.model;
      params[vQueryVectorIdx - 1] = vectorToPgvector(embedding.vector);
      return db.$queryRawUnsafe<Array<{ chunkId: string; score: number }>>(
        `SELECT c."id" as "chunkId",
              1 - (e."vector" <=> $${vQueryVectorIdx}::vector) as score
       FROM "CodeChunk" c
       JOIN "Embedding" e ON e."chunkId" = c."id"
       WHERE ${vectorFilters.join(" AND ")}
         AND e."vector" IS NOT NULL
       ORDER BY e."vector" <=> $${vQueryVectorIdx}::vector
       LIMIT $${vLimitIdx}`,
        ...params,
      );
    }),
  );

  // ── Full-text search ────────────────────────────────────────────────
  const tsQuery = query
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const sanitized = w.replace(/[|&():!@#*]/g, "");
      return sanitized ? `${sanitized}:*` : "";
    })
    .filter(Boolean)
    .join(" & ");

  // Build params for fulltext query: [repositoryId, ...filters, tsQuery, limit]
  const ftParams: (string | number)[] = [repositoryId];
  const ftFilters: string[] = [`c."repositoryId" = $1`];
  let ftIdx = 2;
  if (chunkType) {
    ftFilters.push(`c."chunkType" = $${ftIdx}`);
    ftParams.push(chunkType);
    ftIdx++;
  }
  if (language) {
    ftFilters.push(`c."language" = $${ftIdx}`);
    ftParams.push(language);
    ftIdx++;
  }
  ftParams.push(tsQuery, Math.min(limit * 2, 20));
  const ftTsIdx = ftIdx;
  const ftLimitIdx = ftIdx + 1;

  const fulltextResults: Array<{ chunkId: string; score: number }> = tsQuery
    ? await db.$queryRawUnsafe(
        `SELECT c."id" as "chunkId",
                  ts_rank_cd(
                    to_tsvector('english', coalesce(c."content", '') || ' ' || coalesce(c."path", '') || ' ' || coalesce(c."symbolName", '')),
                    to_tsquery('english', $${ftTsIdx}),
                    32
                  ) as score
           FROM "CodeChunk" c
           WHERE ${ftFilters.join(" AND ")}
             AND to_tsvector('english', coalesce(c."content", '') || ' ' || coalesce(c."path", '') || ' ' || coalesce(c."symbolName", ''))
                 @@ to_tsquery('english', $${ftTsIdx})
           ORDER BY score DESC
           LIMIT $${ftLimitIdx}`,
        ...ftParams,
      )
    : [];

  // Reciprocal Rank Fusion (RRF): RRF(d) = sum(1 / (K + rank_i(d)))
  const RRF_K = 60;
  const rrfMap = new Map<string, { rrfScore: number; matchType: "vector" | "fulltext" | "both" }>();

  for (const vectorResults of vectorResultLists)
    vectorResults.forEach((r, idx) => {
      const rank = idx + 1;
      const contribution = 1 / (RRF_K + rank);
      rrfMap.set(r.chunkId, {
        rrfScore: Math.max(contribution, rrfMap.get(r.chunkId)?.rrfScore ?? 0),
        matchType: "vector",
      });
    });

  fulltextResults.forEach((r, idx) => {
    const rank = idx + 1;
    const contribution = 1 / (RRF_K + rank);
    const existing = rrfMap.get(r.chunkId);
    if (existing) {
      existing.rrfScore += contribution;
      existing.matchType = "both";
    } else {
      rrfMap.set(r.chunkId, {
        rrfScore: contribution,
        matchType: "fulltext",
      });
    }
  });

  // Normalize RRF score to [0, 1] relative to max possible 2 / (RRF_K + 1)
  const maxRrf = 2 / (RRF_K + 1);

  const merged = Array.from(rrfMap.entries())
    .map(([chunkId, data]) => ({
      chunkId,
      combinedScore: Math.min(1, data.rrfScore / maxRrf),
      matchType: data.matchType,
    }))
    .filter((r) => r.combinedScore >= minScore)
    .sort((a, b) => b.combinedScore - a.combinedScore)
    .slice(0, limit);

  if (merged.length === 0) return [];

  // Fetch full chunk data for results
  const chunkIds = merged.map((r) => r.chunkId);
  const chunks = await db.codeChunk.findMany({
    where: { id: { in: chunkIds } },
  });

  const chunkMap = new Map(chunks.map((c) => [c.id, c]));

  return merged
    .map((r) => {
      const chunk = chunkMap.get(r.chunkId);
      if (!chunk) return null;
      return {
        chunkId: chunk.id,
        fileId: chunk.fileId,
        repositoryId: chunk.repositoryId,
        path: chunk.path,
        language: chunk.language,
        chunkType: chunk.chunkType,
        symbolName: chunk.symbolName,
        content: chunk.content,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        score: r.combinedScore,
        matchType: r.matchType,
      };
    })
    .filter(Boolean) as SearchResult[];
}
