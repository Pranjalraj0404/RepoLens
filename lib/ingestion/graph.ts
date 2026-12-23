/**
 * Directed Dependency Graph & Multi-Hop Impact Analysis
 *
 * Provides BFS traversal with cycle protection, dependency depth calculation,
 * and circular dependency detection over repository Dependency edges.
 */

export interface DependencyEdge {
  sourcePath: string;
  targetPath: string | null;
  kind: string;
}

export interface TransitiveDependent {
  path: string;
  depth: number;
  via: string[];
  kind: string;
}

export interface GraphAnalysis {
  directDependents: TransitiveDependent[];
  indirectDependents: TransitiveDependent[];
  maxDepth: number;
  circularDependencies: string[][];
}

/**
 * Build a reverse-adjacency map (targetPath -> list of { sourcePath, kind })
 * and forward-adjacency map (sourcePath -> list of targetPath).
 */
export function buildDependencyMaps(edges: DependencyEdge[]) {
  const reverse = new Map<string, Array<{ sourcePath: string; kind: string }>>();
  const forward = new Map<string, string[]>();

  for (const edge of edges) {
    if (!edge.targetPath) continue;
    const revList = reverse.get(edge.targetPath) ?? [];
    revList.push({ sourcePath: edge.sourcePath, kind: edge.kind });
    reverse.set(edge.targetPath, revList);

    const fwdList = forward.get(edge.sourcePath) ?? [];
    fwdList.push(edge.targetPath);
    forward.set(edge.sourcePath, fwdList);
  }

  return { reverse, forward };
}

/**
 * Perform BFS from `targetPaths` over reverse dependency edges with cycle protection.
 */
export function analyzeTransitiveImpact(
  targetPaths: string[],
  edges: DependencyEdge[],
  maxHops = 5,
): GraphAnalysis {
  const { reverse, forward } = buildDependencyMaps(edges);
  const visited = new Set<string>(targetPaths);
  const queue: Array<{ path: string; depth: number; via: string[]; kind: string }> = [];

  for (const t of targetPaths) {
    for (const dep of reverse.get(t) ?? []) {
      if (!visited.has(dep.sourcePath)) {
        visited.add(dep.sourcePath);
        queue.push({
          path: dep.sourcePath,
          depth: 1,
          via: [t, dep.sourcePath],
          kind: dep.kind,
        });
      }
    }
  }

  const directDependents: TransitiveDependent[] = [];
  const indirectDependents: TransitiveDependent[] = [];
  let maxDepth = 0;

  while (queue.length > 0) {
    const current = queue.shift()!;
    maxDepth = Math.max(maxDepth, current.depth);

    if (current.depth === 1) {
      directDependents.push(current);
    } else {
      indirectDependents.push(current);
    }

    if (current.depth >= maxHops) continue;

    for (const nextDep of reverse.get(current.path) ?? []) {
      if (!visited.has(nextDep.sourcePath)) {
        visited.add(nextDep.sourcePath);
        queue.push({
          path: nextDep.sourcePath,
          depth: current.depth + 1,
          via: [...current.via, nextDep.sourcePath],
          kind: nextDep.kind,
        });
      }
    }
  }

  const circularDependencies = detectCircularDependencies(forward, targetPaths);

  return {
    directDependents,
    indirectDependents,
    maxDepth,
    circularDependencies,
  };
}

/**
 * Detect cycles reachable from `startNodes` using DFS.
 */
export function detectCircularDependencies(
  forward: Map<string, string[]>,
  startNodes?: string[],
): string[][] {
  const cycles: string[][] = [];
  const nodes = startNodes ?? Array.from(forward.keys());
  const globalVisited = new Set<string>();

  function dfs(node: string, stack: string[], onStack: Set<string>) {
    globalVisited.add(node);
    onStack.add(node);
    stack.push(node);

    for (const neighbor of forward.get(node) ?? []) {
      if (onStack.has(neighbor)) {
        const cycleStart = stack.indexOf(neighbor);
        if (cycleStart !== -1) {
          cycles.push([...stack.slice(cycleStart), neighbor]);
        }
      } else if (!globalVisited.has(neighbor)) {
        dfs(neighbor, stack, onStack);
      }
    }

    stack.pop();
    onStack.delete(node);
  }

  for (const node of nodes) {
    if (!globalVisited.has(node)) {
      dfs(node, [], new Set<string>());
    }
  }

  return cycles;
}
