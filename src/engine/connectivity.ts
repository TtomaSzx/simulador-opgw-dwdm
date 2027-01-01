import type { NetworkState } from './types';

export interface PopStatus {
  status: 'unlinked' | 'isolated' | 'partial' | 'connected';
  total: number;
  active: number;
  detail: string;
}

// Fibras paralelas contam separadamente. Uma reserva ociosa também dá alcance.
export function popConnectivity({ sites, links, referenceSiteId }: Pick<NetworkState, 'sites' | 'links' | 'referenceSiteId'>) {
  const graph = new Map(sites.map(s => [s.id, { total: 0, live: [] as string[] }]));
  for (const link of links) {
    const a = graph.get(link.from);
    const b = graph.get(link.to);
    if (!a || !b) continue;
    a.total++;
    b.total++;
    if (link.status === 'cut' || link.opticalFailure) continue;
    a.live.push(link.to);
    b.live.push(link.from);
  }

  const root = sites.find(s => s.id === referenceSiteId && graph.get(s.id)!.total);
  const reached = new Set<string>();
  if (root) {
    reached.add(root.id);
    // Set iteration also visits newly inserted IDs, at most once per POP.
    for (const id of reached) {
      for (const neighbor of graph.get(id)!.live) reached.add(neighbor);
    }
  }

  const result = new Map<string, PopStatus>();
  for (const [id, { total, live }] of graph) {
    const active = live.length;
    const status = !total ? 'unlinked' : !active || (root && !reached.has(id)) ? 'isolated'
      : active < total ? 'partial' : 'connected';
    const message = status === 'unlinked' ? 'Sem enlace cadastrado'
      : status === 'isolated' ? (active ? 'Isolado de ' + root!.shortCode : 'Isolado · sem enlace ativo')
      : status === 'partial' ? 'Conectado com falha parcial' : 'Conectado';
    result.set(id, { total, active, status, detail: message + (total ? ' · ' + active + '/' + total + ' enlaces ativos' : '') });
  }
  return result;
}
