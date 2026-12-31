import { bestNorthRoute } from './north';
import type { NetworkState } from './types';

export interface ContentPolicy {
  peering: boolean;
  transit: boolean;
  preferIX: boolean;
  cache: boolean;
  hitPercent: number;
}

export const demand = 6;

export function initialPolicy(cache: boolean): ContentPolicy {
  return { peering: true, transit: true, preferIX: true, cache, hitPercent: 60 };
}

// Independent decisions: eBGP to reach the remote content in SP,
// iBGP to reach subscribers, and valid cached bytes served within RBR.
export function contentDelivery(state: NetworkState, policy: ContentPolicy) {
  const ixPref = policy.preferIX ? 200 : 80;
  const transitPref = 100;
  const upstream = [
    { name: 'IX.br SP', up: policy.peering, pref: ixPref },
    { name: 'Trânsito IP', up: policy.transit, pref: transitPref },
  ].filter(path => path.up).sort((a, b) => b.pref - a.pref)[0];
  const route = bestNorthRoute(state);
  const percent = Math.max(0, Math.min(100, policy.hitPercent));
  const local = policy.cache ? demand * percent / 100 : 0;
  const remote = upstream && route ? demand - local : 0;
  const lost = demand - local - remote;
  return { upstream: upstream?.name, ixPref, transitPref, local, remote, lost,
    transport: route?.id, delivered: local + remote };
}

export type Delivery = ReturnType<typeof contentDelivery>;

export function rate(n: number) {
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}
