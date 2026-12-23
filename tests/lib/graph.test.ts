import { describe, it, expect } from "vitest";
import { analyzeTransitiveImpact, type DependencyEdge } from "@/lib/ingestion/graph";

describe("Multi-hop Dependency Graph", () => {
  it("computes direct and indirect dependents with depth", () => {
    const edges: DependencyEdge[] = [
      { sourcePath: "b.ts", targetPath: "a.ts", kind: "import" },
      { sourcePath: "c.ts", targetPath: "b.ts", kind: "import" },
      { sourcePath: "d.ts", targetPath: "c.ts", kind: "import" },
    ];

    const res = analyzeTransitiveImpact(["a.ts"], edges);
    expect(res.directDependents.map((d) => d.path)).toEqual(["b.ts"]);
    expect(res.indirectDependents.map((d) => ({ path: d.path, depth: d.depth }))).toEqual([
      { path: "c.ts", depth: 2 },
      { path: "d.ts", depth: 3 },
    ]);
    expect(res.maxDepth).toBe(3);
    expect(res.circularDependencies).toEqual([]);
  });

  it("detects circular dependencies without infinite loops", () => {
    const edges: DependencyEdge[] = [
      { sourcePath: "a.ts", targetPath: "b.ts", kind: "import" },
      { sourcePath: "b.ts", targetPath: "a.ts", kind: "import" },
    ];

    const res = analyzeTransitiveImpact(["a.ts"], edges);
    expect(res.directDependents.map((d) => d.path)).toEqual(["b.ts"]);
    expect(res.circularDependencies.length).toBeGreaterThan(0);
  });
});
