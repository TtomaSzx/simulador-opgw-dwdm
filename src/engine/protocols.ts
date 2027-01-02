import type { Circuit, NetworkState } from './types';

interface InterfaceSettings {
  cost: number;
  ospf: boolean;
  ldp: boolean;
}
export interface ProtocolConfig {
  source: string;
  target: string;
  mpls: boolean;
  sync: boolean;
  demand: number;
  interfaces: Record<string, InterfaceSettings>;
}

export const defaultInterface: InterfaceSettings = { cost: 10, ospf: true, ldp: true };

export function protocolNodes(state: NetworkState) {
  // Terminate adjacencies on devices, never on an entire POP or an optical transit.
  const devices = state.sites.flatMap(s => (s.rack ?? [])
    .filter(d => d.kind === 'router' || d.kind === 'switch')
    .map(d => ({ id: d.id, site: s.id, code: s.shortCode,
      name: s.shortCode + ' · ' + (s.shortCode === d.label ? d.model : d.label), model: d.model })));
  const ids = new Set(devices.map(d => d.id));
  const used = new Set(state.circuits.flatMap(c => c.sourceDevice && c.targetDevice &&
    ids.has(c.sourceDevice) && ids.has(c.targetDevice) ? [c.sourceDevice, c.targetDevice] : []));
  return devices.filter(d => used.has(d.id));
}

export function startProtocols(state: NetworkState): ProtocolConfig | undefined {
  const nodes = protocolNodes(state);
  const saved = state.savedProtocols;
  if (saved && nodes.some(n => n.id === saved.source) && nodes.some(n => n.id === saved.target)) return saved;
  const pair = state.circuits.find(c => nodes.some(n => n.id === c.sourceDevice) && nodes.some(n => n.id === c.targetDevice));
  if (!pair?.sourceDevice || !pair.targetDevice) return;
  return { source: pair.sourceDevice, target: pair.targetDevice, mpls: true, sync: false, demand: 1, interfaces: {} };
}

interface Adjacency extends InterfaceSettings {
  circuit: Circuit;
  a: string;
  b: string;
  full: boolean;
  operational: boolean;
  metric: number;
}

interface Hop {
  from: string;
  to: string;
  edge: Adjacency;
}

// Single area, point-to-point, symmetric metrics. Resolve equal costs in
// insertion order. Keep the circuit identity even on parallel adjacencies.
function shortestPath(edges: Adjacency[], source: string, target: string) {
  const costs = new Map([[source, 0]]);
  const previous = new Map<string, Hop>();
  const visited = new Set<string>();
  const graph = new Map<string, Hop[]>();
  for (const edge of edges) {
    if (!edge.full) continue;
    for (const [from, to] of [[edge.a, edge.b], [edge.b, edge.a]]) {
      if (!graph.has(from)) graph.set(from, []);
      graph.get(from)!.push({ from, to, edge });
    }
  }
  while (true) {
    let next = '';
    let best = Infinity;
    for (const [node, cost] of costs) {
      if (!visited.has(node) && cost < best) {
        best = cost;
        next = node;
      }
    }
    if (!next || next === target) break;
    visited.add(next);
    for (const hop of graph.get(next) ?? []) {
      const cost = best + hop.edge.metric;
      if (cost >= (costs.get(hop.to) ?? Infinity)) continue;
      costs.set(hop.to, cost);
      previous.set(hop.to, hop);
    }
  }
  const hops: Hop[] = [];
  for (let id = target; previous.has(id); id = previous.get(id)!.from) hops.unshift(previous.get(id)!);
  return { hops, cost: costs.get(target) };
}

export function protocolFlow(state: NetworkState) {
  const config = state.protocols;
  if (!config) return;
  const nodes = protocolNodes(state);
  const byId = new Map(nodes.map(n => [n.id, n]));
  const edges: Adjacency[] = [];
  for (const circuit of state.circuits) {
    const { sourceDevice: a, targetDevice: b } = circuit;
    if (!a || !b || !byId.has(a) || !byId.has(b)) continue;
    const settings = config.interfaces[circuit.id] ?? defaultInterface;
    const up = circuit.activePath !== 'down';
    const operational = up && settings.ldp;
    const metric = config.sync && !operational ? 65535 : settings.cost;
    edges.push({ ...settings, circuit, a, b, full: up && settings.ospf, operational, metric });
  }
  const { source, target, mpls } = config;
  const { hops, cost } = shortestPath(edges, source, target);
  const missing = mpls && hops.find(h => !h.edge.operational);
  const blocked = hops.find(h => h.edge.circuit.serviceIssue);
  const problem = !hops.length ? 'OSPF sem rota até o destino'
    : missing ? 'LDP indisponível em ' + missing.edge.circuit.name + ' · caminho MPLS interrompido' : blocked?.edge.circuit.serviceIssue ?? '';
  const capacity = hops.length ? Math.min(...hops.map(h => parseInt(h.edge.circuit.bandwidth))) : 0;
  const delivered = problem ? 0 : Math.min(config.demand, capacity);
  // One transport label for the destination loopback, implicit null at egress.
  const labels = new Map(nodes.map((node, i) => [node.id, 16001 + i]));
  const operations = hops.map(({ from, to }, i) => {
    if (problem) return '—';
    if (!mpls) return 'IP';
    if (to === target) return i ? 'POP ' + labels.get(from) + ' · PHP' : 'IP · PHP';
    if (!i) return 'PUSH ' + labels.get(to);
    return 'SWAP ' + labels.get(from) + ' → ' + labels.get(to);
  });
  // Zero on standby circuits. Unrelated circuits retain their normal traffic.
  const loads = new Map(edges.map(e => [e.circuit.id, 0]));
  for (const { edge, from } of hops) loads.set(edge.circuit.id, from === edge.a ? delivered : -delivered);
  const path = hops.length ? [source, ...hops.map(h => h.to)] : [];
  const route = path.map(id => byId.get(id)!.code).join(' → ');
  return { nodes, byId, edges, config, hops, cost, route, problem, delivered, capacity, operations, loads };
}

export type ProtocolFlow = NonNullable<ReturnType<typeof protocolFlow>>;
