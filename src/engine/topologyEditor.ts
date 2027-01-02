import { defaultView, dimensions } from './mapView';
import { availableSwitchPort, cableAt, canCable, circuitAt, jack, media, otherPin, pin, type Cable, type Service } from './cabling';
import { buildDevice, rackSizes, topUnit, type DeviceSpec } from './rack';
import { INITIAL_CHANNELS } from './initialTopology';
import { profiles, type SwitchModel } from './equipment';
import { createLogEntry, recalculateNetworkState } from './networkSimulation';
import type { NetworkState, SiteNode } from './types';

export interface EquipmentInput {
  name: string;
  code: string;
  rackUnits?: number;
  model?: SwitchModel;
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

function placement(sites: SiteNode[], area: number) {
  const { width, height } = dimensions(area);
  // Start with a pair at opposite ends, then allow two disjoint paths.
  for (const [x, y] of [[150, 195], [750, 195], [450, 65], [450, 330]]) {
    if (free(sites, x, y)) return { x, y };
  }
  for (let y = 60; y <= height - 78; y += 135) {
    for (let x = 85; x <= width - 80; x += 145) {
      if (free(sites, x, y)) return { x, y };
    }
  }
  return undefined;
}

export function moveSite(state: NetworkState, id: string, left: number, top: number) {
  if (!Number.isFinite(left) || !Number.isFinite(top)) return state;
  const { width, height } = dimensions(state.mapView?.area ?? 0);
  const x = Math.round(Math.max(80, Math.min(width - 80, left)));
  const y = Math.round(Math.max(46, Math.min(height - 78, top)));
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
  const view = state.mapView ?? defaultView;
  let area = view.area;
  let position = placement(state.sites, area);
  while (!position) position = placement(state.sites, ++area);
  if (area !== view.area) state = { ...state, mapView: { ...view, area } };
  const model = input.model;
  if (!model) {
    if (input.rackUnits !== undefined && !rackSizes.includes(input.rackUnits)) return { state, error: 'Tamanho de rack inválido.' };
    const site: SiteNode = {
      id, name, shortCode, ...position, role: 'POP', rack: [], rackUnits: input.rackUnits, ports: [], opticalEquipment: '',
    };
    const entry = createLogEntry('info', 'POP', 'POP ' + name + ' criado sem equipamentos.');
    return { site, state: { ...state, sites: [...state.sites, site], logs: [entry, ...state.logs].slice(0, 60) } };
  }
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

export type RackAction =
  | { type: 'resize'; units?: number }
  | { type: 'cable'; cable: Cable }
  | { type: 'uncable'; key: string }
  | { type: 'label'; id: string; index: number; text: string }
  | { type: 'policy'; id: string; service: Service }
  | { type: 'service'; id: string }
  | { type: 'install'; spec: DeviceSpec }
  | { type: 'power'; id: string }
  | { type: 'remove'; id: string }
  | { type: 'port'; id: string; index: number }
  | { type: 'connect'; id: string; uplink: string };

export function updateRack(state: NetworkState, siteId: string, action: RackAction):
  { state: NetworkState; error?: string } {
  const site = state.sites.find(s => s.id === siteId);
  if (!site?.rack) return { state, error: 'Selecione um POP do editor.' };
  let rack = site.rack;
  let cables = site.cables ?? [];
  let rackUnits = site.rackUnits;
  let attach: { id: string; switchId: string } | undefined;
  let message: string;
  if (action.type === 'resize') {
    if (action.units !== undefined && !rackSizes.includes(action.units)) return { state, error: 'Tamanho de rack inválido.' };
    rackUnits = action.units;
    const outside = rack.find(d => rackUnits && topUnit(d) > rackUnits);
    if (outside) return { state, error: outside.label + ' ocupa U' + topUnit(outside) + ' e ficaria fora do rack.' };
    message = 'Rack · ' + (rackUnits ? rackUnits + ' U' : 'expansão automática');
  } else if (action.type === 'cable') {
    const { a, b, medium, label } = action.cable;
    const start = jack(rack, a), end = jack(rack, b);
    if (!start || !end || !canCable(start) || !canCable(end) || start.device === end.device || !media[medium]) {
      return { state, error: 'Escolha portas válidas em equipamentos diferentes deste rack.' };
    }
    const existing = cableAt(cables, a);
    if ((existing && otherPin(existing, a) !== b) || cableAt(cables, b) !== existing ||
        [start, end].some(j => j.device.kind === 'switch' && circuitAt(state.circuits, j.device.id, j.index))) {
      return { state, error: 'Porta ocupada. Escolha outra ou remova o cabo anterior.' };
    }
    const name = label.trim().slice(0, 48);
    if (!name || cables.some(c => c !== existing && c.label === name)) return { state, error: 'Informe um identificador único para o cabo.' };
    cables = [...cables.filter(c => c !== existing), { a, b, medium, label: name }];
    message = name + ' · ' + start.device.label + ' / ' + start.port.name + ' ↔ ' + end.device.label + ' / ' + end.port.name;
  } else if (action.type === 'uncable') {
    const cable = cableAt(cables, action.key);
    if (!cable) return { state, error: 'Esta porta já está livre.' };
    cables = cables.filter(c => c !== cable);
    message = cable.label + ' removido.';
  } else if (action.type === 'install') {
    const device = buildDevice(site, action.spec);
    if (typeof device === 'string') return { state, error: device };
    rack = [...rack, device];
    if (device.uplink) attach = { id: device.id, switchId: device.uplink };
    message = device.label + ' instalado · ' + device.model;
  } else {
    const device = rack.find(d => d.id === action.id);
    if (!device) return { state, error: 'Equipamento ausente.' };
    if (action.type === 'remove') {
      if (device.ports.some((_, i) => cableAt(cables, pin(device.id, i)))) {
        return { state, error: 'Remova os cabos deste equipamento antes de excluí-lo.' };
      }
      if (rack.some(d => d.uplink === device.id) ||
          state.circuits.some(c => c.sourceDevice === device.id || c.targetDevice === device.id)) {
        return { state, error: 'Equipamento vinculado a um circuito ou uplink. Use o botão de energia para simular uma falha.' };
      }
      rack = rack.filter(d => d !== device);
      message = device.label + ' removido.';
    } else {
      const updated = { ...device };
      if (action.type === 'label') {
        if (!device.ports[action.index]) return { state, error: 'Porta ausente.' };
        updated.ports = device.ports.map((p, i) => i === action.index ? { ...p, label: action.text.trim().slice(0, 48) } : p);
        message = device.label + ' · identificação atualizada.';
      } else if (action.type === 'policy') {
        if (device.kind !== 'firewall') return { state, error: 'Selecione um firewall.' };
        const blocked = device.blocked ?? [];
        const deny = !blocked.includes(action.service);
        updated.blocked = deny ? [...blocked, action.service] : blocked.filter(s => s !== action.service);
        message = device.label + ' · ' + action.service + (deny ? ' bloqueado.' : ' permitido.');
      } else if (action.type === 'service') {
        if (device.kind !== 'server') return { state, error: 'Selecione um servidor.' };
        updated.stopped = !device.stopped;
        message = device.label + (updated.stopped ? ' · serviço parado.' : ' · serviço iniciado.');
      } else if (action.type === 'power') {
        if (device.kind === 'patch') return { state, error: 'O patch panel é passivo.' };
        updated.online = !device.online;
        message = device.label + (updated.online ? ' ligado.' : ' desligado.');
      } else if (action.type === 'port') {
        const port = device.ports[action.index];
        if (!port) return { state, error: 'Porta ausente.' };
        updated.ports = device.ports.map(p => p === port ? { ...p, up: !p.up } : p);
        message = device.label + ' · ' + port.name + (port.up ? ' DOWN' : ' UP');
      } else {
        if (!['olt', 'router'].includes(device.kind) ||
            (action.uplink && !rack.some(d => d.id === action.uplink && d.kind === 'switch'))) {
          return { state, error: 'Conexão interna inválida.' };
        }
        const current = cableAt(cables, pin(device.id, 1));
        if (current && !device.uplink) return { state, error: 'Remova primeiro o cabo no rack interativo.' };
        cables = cables.filter(c => c !== current);
        updated.wired = Boolean(action.uplink);
        updated.uplink = action.uplink || undefined;
        if (action.uplink) attach = { id: device.id, switchId: action.uplink };
        message = device.label + ' · conexão interna alterada.';
      }
      rack = rack.map(d => d === device ? updated : d);
    }
  }
  if (attach) {
    const sw = rack.find(d => d.id === attach.switchId)!;
    const index = availableSwitchPort({ ...site, cables }, sw, state.circuits);
    if (index < 0) return { state, error: 'Sem porta livre e ativa no switch.' };
    const label = 'UP-' + attach.id;
    let name = label;
    while (cables.some(c => c.label === name)) name += '+';
    cables = [...cables, { a: pin(attach.id, 1), b: pin(sw.id, index), label: name, medium: 'os2' }];
  }
  rack = rack.map(d => {
    if (d.kind !== 'router' && d.kind !== 'olt') return d;
    const key = pin(d.id, 1);
    const cable = cableAt(cables, key);
    const peer = cable && jack(rack, otherPin(cable, key))?.device;
    return { ...d, wired: d.wired || !!cable, uplink: peer?.kind === 'switch' ? peer.id : undefined };
  });
  const sites = state.sites.map(s => s === site ? { ...site, rack, rackUnits, cables } : s);
  const log = createLogEntry('info', 'POP', site.shortCode + ' · ' + message);
  return { state: recalculateNetworkState({ ...state, sites, logs: [log, ...state.logs] }) };
}
