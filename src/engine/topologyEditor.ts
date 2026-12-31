import { INITIAL_CHANNELS } from './initialTopology';
import { profiles, type SwitchModel } from './equipment';
import { createLogEntry, recalculateNetworkState } from './networkSimulation';
import type { NetworkState, SiteNode } from './types';

export interface EquipmentInput {
  name: string;
  code: string;
  model: SwitchModel;
  oltVlan?: number;
}

export function blankTopology(): NetworkState {
  return {
    sites: [], links: [], circuits: [], logs: [], activeManeuver: null,
    channels: structuredClone(INITIAL_CHANNELS),
  };
}

function free(sites: SiteNode[], x: number, y: number) {
  return sites.every(s => Math.abs(s.x - x) >= 125 || Math.abs(s.y - y) >= 108);
}

function placement(sites: SiteNode[]) {
  // Start with a pair at opposite ends, then allow two disjoint paths.
  for (const [x, y] of [[150, 195], [750, 195], [450, 65], [450, 330]]) {
    if (free(sites, x, y)) return { x, y };
  }
  for (const y of [60, 195, 330]) {
    for (let x = 85; x <= 815; x += 145) {
      if (free(sites, x, y)) return { x, y };
    }
  }
  return undefined;
}

export function moveSite(state: NetworkState, id: string, left: number, top: number) {
  if (!Number.isFinite(left) || !Number.isFinite(top)) return state;
  const x = Math.round(Math.max(80, Math.min(820, left)));
  const y = Math.round(Math.max(46, Math.min(342, top)));
  if (!free(state.sites.filter(s => s.id !== id), x, y)) return state;
  return { ...state, sites: state.sites.map(s => s.id === id ? { ...s, x, y } : s) };
}

export function addEquipment(state: NetworkState, input: EquipmentInput): {
  state: NetworkState; site?: SiteNode; error?: string;
} {
  const name = input.name.trim();
  const shortCode = input.code.trim().toUpperCase();
  const id = 'pop-' + shortCode.toLowerCase();
  if (!name || name.length > 48 || !/^[A-Z0-9]{1,6}$/.test(shortCode)) {
    return { state, error: 'Informe o nome do POP e uma sigla de até 6 letras ou números.' };
  }
  if (state.sites.some(s => s.shortCode.toUpperCase() === shortCode || s.id === id)) {
    return { state, error: 'Esta sigla já existe neste mapa. Escolha outra.' };
  }
  const vlan = input.oltVlan;
  if (vlan !== undefined && (!Number.isInteger(vlan) || vlan < 1 || vlan > 4094)) {
    return { state, error: 'A VLAN da OLT deve ser um inteiro entre 1 e 4094.' };
  }
  const position = placement(state.sites);
  if (!position) return { state, error: 'Sem posição livre. Arraste os POPs para liberar espaço.' };
  const model = input.model;
  const speeds = profiles[model].speeds;
  const max = speeds[speeds.length - 1];
  const site: SiteNode = {
    id, name, shortCode, ...position, role: 'POP', switchModel: model,
    opticalEquipment: 'MUX DWDM · passagem óptica',
    ports: [
      { id: id + '-client', name: '1/1/1', speed: max, useModelRate: true, mode: 'trunk',
        status: 'up', vlans: [], connectedTo: 'Entrega local dos circuitos' },
      { id: id + '-line', name: '1/1/2', speed: max, useModelRate: true, mode: 'trunk',
        status: 'up', vlans: [], connectedTo: 'Transponder DWDM', dwdmChannelId: 'mux' },
    ],
  };
  if (vlan !== undefined) {
    site.ports.push({
      id: id + '-olt', oltUplink: true, name: '1/1/3', speed: max === '1G' ? '1G' : '10G',
      mode: 'trunk', status: 'up', vlans: [vlan], connectedTo: 'Uplink FiberHome AN6000-7',
    });
    site.olt = {
      model: 'FiberHome AN6000-7', uplinkSpeed: max === '1G' ? '1G' : '10G',
      ports: [{
        id: id + '-pon', name: 'GPON 1/1/1', technology: 'GPON', status: 'up',
        txPowerDbm: 4.5, rxOnuAvgDbm: -19.4, splitterRatio: '1:32',
        onusOnline: 24, onusTotal: 32, serviceVlan: vlan, description: 'Acesso FTTH · ' + name,
      }],
    };
  }
  const entry = createLogEntry('info', 'SWITCH', name + ' · DATACOM ' + model +
    (site.olt ? ' + FiberHome AN6000-7 · VLAN ' + vlan : ''));
  return { site, state: recalculateNetworkState({
    ...state, sites: [...state.sites, site], logs: [entry, ...state.logs],
  }) };
}
