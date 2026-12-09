import { hashString } from './utils';

export interface GraphNode {
  id: string;
  kind: 'concept' | 'source';
  label: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  meta?: string;
  value?: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: 'contains' | 'wiki';
}

function seededRandom(seed: string): () => number {
  let state = Number.parseInt(hashString(seed), 36) || 1;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

export function layoutGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  width = 1000,
  height = 640,
  iterations = 90,
): GraphNode[] {
  if (!nodes.length) return nodes;
  const map = new Map(nodes.map((node) => [node.id, node]));
  const sources = nodes.filter((node) => node.kind === 'source');
  const concepts = nodes.filter((node) => node.kind === 'concept');
  const centerX = width / 2;
  const centerY = height / 2;

  const bySource = new Map<string, GraphNode[]>();
  for (const edge of edges) {
    if (edge.kind !== 'contains') continue;
    const source = map.get(edge.source);
    const concept = map.get(edge.target);
    if (!source || !concept || source.kind !== 'source') continue;
    const list = bySource.get(source.id) ?? [];
    list.push(concept);
    bySource.set(source.id, list);
  }

  if (sources.length === 1) {
    const source = sources[0];
    source.x = centerX;
    source.y = centerY;
  } else {
    sources.forEach((node, index) => {
      const angle = (index / Math.max(1, sources.length)) * Math.PI * 2 - Math.PI / 2;
      const radius = sources.length === 2 ? 240 : 205;
      node.x = centerX + Math.cos(angle) * radius;
      node.y = centerY + Math.sin(angle) * radius;
    });
  }

  const placeCluster = (source: GraphNode, list: GraphNode[], single: boolean) => {
    const random = seededRandom(source.id);
    const innerCount = list.length <= 10 ? list.length : Math.ceil(list.length * 0.55);
    const innerRadius = single ? 176 : 104;
    const outerRadius = single ? 248 : 150;
    list.forEach((node, index) => {
      const inOuter = index >= innerCount;
      const ringIndex = inOuter ? index - innerCount : index;
      const ringCount = inOuter ? list.length - innerCount : innerCount;
      const angle = (ringIndex / Math.max(1, ringCount)) * Math.PI * 2 - Math.PI / 2 + (inOuter ? Math.PI / Math.max(1, ringCount) : 0);
      const jitter = (random() - 0.5) * 18;
      const distance = (inOuter ? outerRadius : innerRadius) + jitter;
      node.x = source.x + Math.cos(angle) * distance;
      node.y = source.y + Math.sin(angle) * distance;
      node.vx = 0;
      node.vy = 0;
    });
  };

  for (const source of sources) {
    placeCluster(source, bySource.get(source.id) ?? [], sources.length === 1);
  }

  const connectedIds = new Set(sources.flatMap((source) => (bySource.get(source.id) ?? []).map((node) => node.id)));
  const loose = concepts.filter((node) => !connectedIds.has(node.id));
  loose.forEach((node, index) => {
    const angle = (index / Math.max(1, loose.length)) * Math.PI * 2 + Math.PI / 4;
    const radius = 260;
    node.x = centerX + Math.cos(angle) * radius;
    node.y = centerY + Math.sin(angle) * radius;
  });

  const sourceIds = new Set(sources.map((source) => source.id));
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distance = Math.hypot(dx, dy);
        if (distance < 0.01) {
          dx = (Math.random() - 0.5) * 2;
          dy = (Math.random() - 0.5) * 2;
          distance = Math.hypot(dx, dy);
        }
        const minDistance = a.radius + b.radius + (a.kind === 'source' || b.kind === 'source' ? 34 : 26);
        if (distance >= minDistance) continue;
        const push = (minDistance - distance) / distance;
        const aFixed = sourceIds.has(a.id);
        const bFixed = sourceIds.has(b.id);
        if (aFixed && bFixed) continue;
        if (aFixed) {
          b.x += dx * push;
          b.y += dy * push;
        } else if (bFixed) {
          a.x -= dx * push;
          a.y -= dy * push;
        } else {
          a.x -= dx * push * 0.5;
          a.y -= dy * push * 0.5;
          b.x += dx * push * 0.5;
          b.y += dy * push * 0.5;
        }
      }
    }

    for (const node of nodes) {
      if (sourceIds.has(node.id)) continue;
      node.x += (centerX - node.x) * 0.0003;
      node.y += (centerY - node.y) * 0.0003;
      const padding = node.radius + 42;
      node.x = Math.max(padding, Math.min(width - padding, node.x));
      node.y = Math.max(padding, Math.min(height - padding, node.y));
    }
  }

  return nodes;
}
