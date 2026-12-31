/**
 * In-process background ingestion runner.
 *
 * `startIngestion` creates the job row, flips the repository to QUEUED, and
 * schedules ingestion with Next.js after() to keep the serverless invocation
 * alive after the response. The database lock prevents concurrent starts.
 * Work exceeding the function duration still requires a durable queue.
 */

import { ingestRepository } from "@/lib/ingestion/ingest";
import { prisma } from "@/services/db";
import { after } from "next/server";

const STALE_JOB_MS = 6 * 60_000;

export async function startIngestion(
  repositoryId: string,
  userId: string,
): Promise<{ jobId: string | null; alreadyRunning: boolean }> {
  const result = await prisma.$transaction(
    async (tx) => {
      const repos = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT "id" FROM "Repository" WHERE "id" = ${repositoryId} AND "userId" = ${userId} FOR UPDATE`;
      if (!repos.length) throw new Error("REPOSITORY_NOT_FOUND");
      const active = await tx.ingestionJob.findFirst({
        where: {
          repositoryId,
          status: { in: ["QUEUED", "RUNNING"] },
          createdAt: { gt: new Date(Date.now() - STALE_JOB_MS) },
        },
        orderBy: { createdAt: "desc" },
      });
      if (active) return { jobId: active.id, alreadyRunning: true };
      await tx.ingestionJob.updateMany({
        where: { repositoryId, status: { in: ["QUEUED", "RUNNING"] } },
        data: {
          status: "FAILED",
          error: "Superseded by a new ingestion run",
          finishedAt: new Date(),
        },
      });
      const job = await tx.ingestionJob.create({
        data: { repositoryId, status: "QUEUED", stage: "QUEUED" },
      });
      await tx.repository.update({
        where: { id: repositoryId },
        data: { status: "QUEUED", progress: 0, lastError: null },
      });
      return { jobId: job.id, alreadyRunning: false };
    },
    { maxWait: 10_000, timeout: 15_000 },
  );
  if (!result.alreadyRunning) after(() => ingestRepository(result.jobId, repositoryId));
  return result;
}
