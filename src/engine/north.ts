import { INITIAL_CHANNELS } from './initialTopology';
import type { Circuit, NetworkState, OpgwLink, SiteNode } from './types';

const carriers = [
  { id: 'A', via: 'cgb', city: 'Cuiabá', vlan: 601, cost: 10, channel: 'ch-23', km: [1600, 2240] },
  { id: 'B', via: 'bsb', city: 'Brasília', vlan: 602, cost: 30, channel: 'ch-25', km: [1280, 2880] },
];

function endpoint(sp: boolean): SiteNode {
  const id = sp ? 'sp' : 'rbr';
  const name = sp ? 'São Paulo' : 'Rio Branco · AC';
  return {
    id, name, shortCode: id.toUpperCase(), role: 'PE', x: sp ? 110 : 790, y: 205,
    opticalEquipment: 'Terminação DWDM', switchModel: sp ? 'DM 4380' : 'DM 4270',
    ports: carriers.flatMap((c, i) => [false, true].map((uplink, n) => ({
      id: id + '-' + c.id + n, name: '1/1/' + (i * 2 + n + 1), speed: '10G' as const,
      mode: 'trunk' as const, vlans: [c.vlan], status: 'up' as const,
      connectedTo: (uplink ? 'Transponder ' : 'PE ') + c.id,
      dwdmChannelId: uplink ? c.channel : undefined,
    }))),
    router: {
      model: 'PE · iBGP sobre dois transportes', asn: 65100,
      loopbackIp: sp ? '10.255.1.1/32' : '10.255.1.2/32',
      interfaces: carriers.map((c, i) => ({
        id: c.id, name: 'Transporte ' + c.id, vlan: c.vlan, status: 'up', ospfCost: c.cost,
        ipAddress: '10.1.' + i + (sp ? '.1/30' : '.2/30'), description: 'Via ' + c.city,
      })),
      bgpPeers: carriers.map((c, i) => ({
        id: id + '-bgp-' + c.id, transportId: c.id, peerIp: '10.2.' + i + (sp ? '.2' : '.1'),
        peerSiteId: sp ? 'rbr' : 'sp', peerSiteName: (sp ? 'Rio Branco' : 'São Paulo') + ' · ' + c.id,
        asn: 65100, vrf: 'NORTE', status: 'Established',
      })),
    },
  };
}

export function createNorthNetwork(): NetworkState {
  const sites: SiteNode[] = [endpoint(true), endpoint(false)];
  const links: OpgwLink[] = [];
  const circuits: Circuit[] = [];
  for (const c of carriers) {
    const path = ['sp', c.via, 'rbr'];
    sites.push({
      id: c.via, name: c.city, shortCode: c.via.toUpperCase(), x: 450, y: c.id === 'A' ? 68 : 340,
      role: 'Trânsito L2', opticalEquipment: 'Regeneração DWDM',
      switchModel: c.id === 'A' ? 'DM 4170' : 'DM 4370',
      ports: ['São Paulo', 'Rio Branco'].map((city, i) => ({
        id: c.via + i, name: '1/1/' + (i + 1), speed: '10G', status: 'up', mode: 'trunk',
        connectedTo: 'DWDM · ' + city, vlans: [c.vlan], dwdmChannelId: c.channel,
      })),
    });
    c.km.forEach((distanceKm, i) => links.push({
      id: 'opgw-' + path[i] + '-' + path[i + 1], name: c.id + ' · ' + (i ? c.city + ' → Rio Branco' : 'SP → ' + c.city),
      transmissionLine: 'Corredor OPGW simulado · via ' + c.city,
      from: path[i], to: path[i + 1], distanceKm, baseAttenuationDbPerKm: 0.21,
      amplification: 'hybrid', status: 'up', extraAttenuationDb: 0, maxChannels: 40,
    }));
    circuits.push({
      id: c.id, name: 'Transporte ' + c.id + ' · ' + c.city, client: 'SP → Rio Branco',
      bandwidth: '10G', vlan: c.vlan, dwdmChannelId: c.channel, sourceSiteId: 'sp',
      targetSiteId: 'rbr', workingPath: path, protectionPath: [], protectionType: 'unprotected',
      activePath: 'working', currentRoute: path, latencyMs: 0, switchedTransit: true,
    });
  }
  return { sites, links, circuits, channels: structuredClone(INITIAL_CHANNELS), logs: [], activeManeuver: null };
}

// Distinct next hops for the same prefix. Equal LOCAL_PREF, AS_PATH,
// ORIGIN, MED and session type. A stable lab tie-break avoids route flapping.
export function northRoutes(state: NetworkState) {
  const router = state.sites.find(s => s.id === 'sp')?.router;
  if (!router) return [];
  return router.bgpPeers.flatMap(peer => {
    const iface = router.interfaces.find(i => i.id === peer.transportId);
    const circuit = state.circuits.find(c => c.id === peer.transportId);
    if (!iface || !circuit) return [];
    return [{ peer, circuit, cost: iface.ospfCost, id: circuit.id }];
  });
}

export function bestNorthRoute(state: NetworkState) {
  return northRoutes(state).filter(r => r.peer.status === 'Established')
    .sort((a, b) => a.cost - b.cost || a.id.localeCompare(b.id))[0];
}
