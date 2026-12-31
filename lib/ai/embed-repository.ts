/**
 * CodeAtlas Repository Embedding Service
 *
 * Runs after repository ingestion to:
 * 1. Chunk source files into semantic units
 * 2. Generate embeddings for each chunk
 * 3. Store chunks + embeddings in the database
 *
 * Called from the ingestion pipeline after files are indexed.
 */

import { prisma } from "../db";
import { chunkFile, chunkToEmbeddingText, type ChunkInput } from "./chunker";
import { randomUUID } from "node:crypto";
import { createEmbeddingSession, vectorToPgvector } from "./embeddings";

/**
 * Chunk and embed all files in a repository.
 * This is idempotent — re-running replaces old chunks.
 */
export async function embedRepository(
  repositoryId: string,
  prismaClient?: typeof prisma,
): Promise<{ chunksCreated: number; embeddingsCreated: number }> {
  const db = prismaClient ?? prisma;

  // Fetch all indexed files with their content
  const files = await db.repoFile.findMany({
    where: { repositoryId, content: { not: null } },
    select: {
      id: true,
      path: true,
      language: true,
      content: true,
    },
  });

  if (files.length === 0) {
    return { chunksCreated: 0, embeddingsCreated: 0 };
  }

  // Fetch symbols for these files to guide chunking
  const symbols = await db.symbol.findMany({
    where: { repositoryId },
    select: {
      fileId: true,
      name: true,
      type: true,
      startLine: true,
      endLine: true,
    },
  });

  // Group symbols by file
  const symbolsByFile = new Map<string, typeof symbols>();
  for (const symbol of symbols) {
    const existing = symbolsByFile.get(symbol.fileId) ?? [];
    existing.push(symbol);
    symbolsByFile.set(symbol.fileId, existing);
  }

  // Delete existing chunks (cascade deletes embeddings)
  await db.codeChunk.deleteMany({ where: { repositoryId } });
  // Invalidate any cached access checks for this repo
  try {
    const { cacheDeletePrefix } = await import("../cache");
    cacheDeletePrefix(`repo-access:${repositoryId}`);
  } catch {
    /* cache module not critical */
  }

  let totalChunks = 0;
  let totalEmbeddings = 0;
  let embeddingsAvailable = true;
  const seen = new Set<string>();
  const embed = createEmbeddingSession();

  // Process files in batches
  const BATCH_SIZE = 50;
  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    const batch = files.slice(i, i + BATCH_SIZE);

    const allChunks: Array<{
      repositoryId: string;
      fileId: string;
      path: string;
      language: string | null;
      chunkType: string;
      symbolName: string | null;
      content: string;
      startLine: number;
      endLine: number;
      tokenCount: number;
      hash: string;
    }> = [];

    for (const file of batch) {
      if (!file.content) continue;

      const input: ChunkInput = {
        fileId: file.id,
        repositoryId,
        path: file.path,
        language: file.language,
        content: file.content,
      };

      const fileSymbols = symbolsByFile.get(file.id);
      const chunks = chunkFile(
        input,
        fileSymbols?.map((s) => ({
          name: s.name,
          type: s.type,
          startLine: s.startLine,
          endLine: s.endLine,
        })),
      );

      allChunks.push(...chunks);
    }

    // Batch both chunk and vector writes to avoid hundreds of Neon round trips.
    const unique = allChunks.filter((chunk) => {
      if (seen.has(chunk.hash)) return false;
      seen.add(chunk.hash);
      return true;
    });
    for (let offset = 0; offset < unique.length; offset += 50) {
      const rows = unique
        .slice(offset, offset + 50)
        .map((chunk) => ({ ...chunk, id: randomUUID() }));
      if (!rows.length) continue;
      const created = await db.codeChunk.createMany({ data: rows });
      totalChunks += created.count;
      if (!embeddingsAvailable) continue;
      try {
        const { vectors, model } = await embed(rows.map(chunkToEmbeddingText));
        const params = rows.flatMap((row, index) => [
          randomUUID(),
          row.id,
          vectorToPgvector(vectors[index]),
          model,
        ]);
        const values = rows
          .map((_, index) => {
            const n = index * 4;
            return `($${n + 1}, $${n + 2}, $${n + 3}::vector, $${n + 4}, NOW())`;
          })
          .join(", ");
        await db.$executeRawUnsafe(
          `INSERT INTO "Embedding" ("id", "chunkId", "vector", "model", "createdAt") VALUES ${values}
           ON CONFLICT ("chunkId") DO UPDATE SET "vector" = EXCLUDED."vector", "model" = EXCLUDED."model"`,
          ...params,
        );
        totalEmbeddings += rows.length;
      } catch {
        // Stop calling a failing provider; remaining chunks support keyword retrieval.
        embeddingsAvailable = false;
        console.warn("[embedding] Vector creation unavailable; continuing with keyword indexing");
      }
    }
  }
  return { chunksCreated: totalChunks, embeddingsCreated: totalEmbeddings };
}
