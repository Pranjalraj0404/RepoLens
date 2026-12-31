import { RepositoriesView } from "@/components/repositories/repositories-view";
import { requireSession } from "@/lib/session";
import { repositoryInclude, toRepositorySummary } from "@/lib/repositories";
import { prisma } from "@/services/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Repositories", robots: { index: false, follow: false } };

export default async function RepositoriesPage() {
  const session = await requireSession();
  const repositories = await prisma.repository.findMany({
    where: { userId: session.user.id },
    include: repositoryInclude,
    orderBy: { updatedAt: "desc" },
  });
  return <RepositoriesView initialRepositories={repositories.map(toRepositorySummary)} />;
}
