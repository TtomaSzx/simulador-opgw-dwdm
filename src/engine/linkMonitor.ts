import { protocolFlow } from './protocols';
import type { Delivery } from './contentDelivery';
import { bandwidthToGbps, routeUsesLink } from './networkSimulation';
import { calculateLinkMetrics, opticalBudget } from './optics';
import type { NetworkState, OpgwLink } from './types';

export interface LoadTest {
  capacity: number;
  rxPercent: number;
  txPercent: number;
}
export interface MonitorSettings {
  test?: LoadTest;
  snmpOff?: boolean;
}

export const exampleLoad: LoadTest = { capacity: 50, rxPercent: 0.97798, txPercent: 80.46 };

// Local full-duplex counters. The automatic view follows the selected copy of
// each protected circuit and counts only remote content on the northern route.
export function measureLink(state: NetworkState, link: OpgwLink, delivery?: Delivery, tick = 0, protocols = protocolFlow(state)) {
  const line = calculateLinkMetrics(link);
  const budget = opticalBudget(line);
  const cut = line.status === 'cut';
  const down = cut || !!line.opticalFailure;
  const { test, snmpOff } = line.monitor ?? {};
  let capacity = 0, rx = 0, tx = 0, peak = 0, count = 0;
  if (test) {
    capacity = test.capacity;
    rx = capacity * test.rxPercent / 100;
    tx = capacity * test.txPercent / 100;
    peak = Math.max(test.rxPercent, test.txPercent) / 100;
  } else {
    for (const channel of state.channels.slice(0, line.maxChannels)) {
      const limit = bandwidthToGbps(channel.rate);
      capacity += limit;
      let incoming = 0, outgoing = 0;
      state.circuits.forEach((c, i) => {
        if (c.activePath === 'down' || c.serviceIssue || c.dwdmChannelId !== channel.id) return;
        const a = c.currentRoute.indexOf(line.from);
        const b = c.currentRoute.indexOf(line.to);
        if (a < 0 || b < 0 || Math.abs(a - b) !== 1) return;
        if (c.currentLinkIds ? !c.currentLinkIds.includes(line.id)
          : !routeUsesLink(c.currentRoute, line.id, state.links)) return;
        const north = delivery && c.switchedTransit;
        if (north && delivery.transport !== c.id) return;
        const rate = bandwidthToGbps(c.bandwidth);
        // Same waveform at every hop of a circuit. Return traffic models requests.
        const load = protocols?.loads.get(c.id);
        const forward = load !== undefined ? Math.max(0, load) : north ? delivery.remote : rate * (0.56 + 0.13 * Math.sin(tick * 0.6 + i));
        const reverse = load !== undefined ? Math.max(0, -load) : north ? forward * 0.03 : rate * (0.1 + 0.04 * Math.cos(tick * 0.5 + i));
        if (forward || reverse) count++;
        incoming += a < b ? reverse : forward;
        outgoing += a < b ? forward : reverse;
      });
      peak = Math.max(peak, incoming / limit, outgoing / limit);
      rx += Math.min(incoming, limit);
      tx += Math.min(outgoing, limit);
    }
  }
  rx = down ? 0 : Math.min(capacity, rx);
  tx = down ? 0 : Math.min(capacity, tx);
  const usage = capacity ? 100 * Math.max(rx, tx) / capacity : 0;
  // Synthetic probes over this segment only. A warning alone does not imply packet loss.
  const queue = Math.max(0, peak - 0.8) * 25;
  const loss = down ? 100 : peak > 1 ? 100 * (1 - 1 / peak) : 0;
  const rtt = down ? null : line.distanceKm * 0.01 + 0.4 + queue;
  return { capacity, rx, tx, usage, count: down ? 0 : count, loss, rtt,
    snmp: !down && !snmpOff, cut, down, crowded: !down && peak >= 0.8,
    warning: line.status === 'degraded', budget: cut ? null : budget };
}

export type LinkSample = ReturnType<typeof measureLink>;

export const trafficBands = {
  idle: { color: '#8793a4', label: 'Sem tráfego' },
  low: { color: '#10b981', label: 'Baixo · <30%' },
  medium: { color: '#eab308', label: 'Médio · 30 a <80%' },
  high: { color: '#f97316', label: 'Alto · ≥80%' },
  down: { color: '#ef4444', label: 'Corte ou falha óptica' },
};

export function trafficBand({ down, usage }: Pick<LinkSample, 'down' | 'usage'>) {
  if (down) return 'down';
  const pct = Math.round(usage * 100) / 100;
  return !usage ? 'idle' : pct < 30 ? 'low' : pct < 80 ? 'medium' : 'high';
}
