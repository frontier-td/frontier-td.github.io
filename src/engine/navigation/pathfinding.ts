// Unbounded 4-directional A* over global integer grid coordinates.

export interface Cell {
  x: number;
  y: number;
}

export interface AStarOptions {
  start: Cell;
  isGoal: (x: number, y: number) => boolean;
  /** Admissible heuristic (lower bound on remaining cost). */
  heuristic: (x: number, y: number) => number;
  /** Cost of entering (x, y). Values <= 0 or non-finite mean impassable. */
  cost: (x: number, y: number) => number;
  maxExpansions?: number;
  bounds?: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface AStarResult {
  path: Cell[];
  cost: number;
  expansions: number;
}

interface HeapNode {
  idx: number;
  x: number;
  y: number;
  g: number;
  f: number;
  parent: number;
}

const DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

class NodeHeap {
  readonly items: HeapNode[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: HeapNode): void {
    const a = this.items;
    let i = a.length;
    a.push(node);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= node.f) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = node;
  }

  pop(): HeapNode | undefined {
    const a = this.items;
    if (a.length === 0) return undefined;
    const top = a[0];
    const last = a.pop() as HeapNode;
    const n = a.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        if (left >= n) break;
        const right = left + 1;
        let child = left;
        if (right < n && a[right].f < a[left].f) child = right;
        if (last.f <= a[child].f) break;
        a[i] = a[child];
        i = child;
      }
      a[i] = last;
    }
    return top;
  }
}

/**
 * A* without a fixed world array. States are stored in maps keyed by global
 * coordinates so the search can run anywhere in the effectively limitless world.
 */
export function findPath(opts: AStarOptions): AStarResult | null {
  const { start, isGoal, heuristic, cost, bounds } = opts;
  const maxExpansions = opts.maxExpansions ?? 6000;
  if (bounds) {
    if (start.x < bounds.minX || start.x > bounds.maxX || start.y < bounds.minY || start.y > bounds.maxY) return null;
  }
  if (isGoal(start.x, start.y)) return { path: [], cost: 0, expansions: 0 };

  const nodes: HeapNode[] = [];
  const heap = new NodeHeap();
  // Numeric cell ids are much faster than template-string keys in the hot loop.
  const bestG = new Map<number, number>();
  const closed = new Set<number>();
  const startNode: HeapNode = { idx: 0, x: start.x, y: start.y, g: 0, f: heuristic(start.x, start.y), parent: -1 };
  nodes.push(startNode);
  heap.push(startNode);
  bestG.set(cellId(start.x, start.y), 0);
  let expansions = 0;

  while (heap.size > 0) {
    const cur = heap.pop() as HeapNode;
    const curId = cellId(cur.x, cur.y);
    if (closed.has(curId)) continue;
    closed.add(curId);
    expansions++;
    if (expansions > maxExpansions) return null;

    if (isGoal(cur.x, cur.y)) {
      const path: Cell[] = [];
      let node: HeapNode | undefined = cur;
      while (node && node.parent !== -1) {
        path.push({ x: node.x, y: node.y });
        node = nodes[node.parent];
      }
      path.reverse();
      return { path, cost: cur.g, expansions };
    }

    for (let d = 0; d < 4; d++) {
      const dx = DIRS[d][0];
      const dy = DIRS[d][1];
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (bounds && (nx < bounds.minX || nx > bounds.maxX || ny < bounds.minY || ny > bounds.maxY)) continue;
      const id = cellId(nx, ny);
      if (closed.has(id)) continue;
      const step = cost(nx, ny);
      if (!Number.isFinite(step) || step <= 0) continue;
      const ng = cur.g + step;
      const prev = bestG.get(id);
      if (prev !== undefined && ng >= prev - 1e-9) continue;
      bestG.set(id, ng);
      const idx = nodes.length;
      nodes.push({ idx, x: nx, y: ny, g: ng, f: ng + heuristic(nx, ny), parent: cur.idx });
      heap.push(nodes[idx]);
    }
  }
  return null;
}

const CELL_ID_PAD = 32768;
/** Fast numeric id for a cell (valid for coordinates within ±32768). */
export function cellId(x: number, y: number): number {
  return (x + CELL_ID_PAD) * 65536 + (y + CELL_ID_PAD);
}

export interface BfsOptions {
  starts: Cell[];
  passable: (x: number, y: number) => boolean;
  /** Stop early once a visited cell satisfies this predicate. */
  found?: (x: number, y: number) => boolean;
  maxVisited?: number;
}

/** Generic unbounded 4-directional BFS. Returns true if `found` was reached (or any cell visited when omitted). */
export function bfsReach(opts: BfsOptions): boolean {
  const { starts, passable, found } = opts;
  const maxVisited = opts.maxVisited ?? 60000;
  const visited = new Set<string>();
  const queue: Cell[] = [];
  for (const s of starts) {
    const k = `${s.x},${s.y}`;
    if (!visited.has(k) && passable(s.x, s.y)) {
      visited.add(k);
      queue.push(s);
    }
  }
  let head = 0;
  while (head < queue.length) {
    if (visited.size > maxVisited) return false;
    const c = queue[head++];
    if (found && found(c.x, c.y)) return true;
    for (const [dx, dy] of DIRS) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      const k = `${nx},${ny}`;
      if (visited.has(k) || !passable(nx, ny)) continue;
      visited.add(k);
      queue.push({ x: nx, y: ny });
    }
  }
  return !found && visited.size > 0;
}

/** Shortest path on an explicit small set of allowed cells (used by a few unit tests). */
export function findPathOnGrid(n: number, blocked: Set<string>, start: Cell, goal: Cell): Cell[] | null {
  const res = findPath({
    start,
    isGoal: (x, y) => x === goal.x && y === goal.y,
    heuristic: (x, y) => Math.abs(x - goal.x) + Math.abs(y - goal.y),
    cost: (x, y) => (x < 0 || y < 0 || x >= n || y >= n || blocked.has(`${x},${y}`) ? -1 : 1),
  });
  return res ? res.path : null;
}
