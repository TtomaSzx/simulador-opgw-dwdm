import { rackScenario } from './rackScenario';
import { addEquipment, blankTopology, updateRack } from './topologyEditor';
import { createNorthNetwork } from './north';
import { createInitialNetworkState } from './initialTopology';
import {
  addCircuit, addOpgwLink, createLogEntry, configureProtocols,
  cycleOltSplitter,
  recalculateNetworkState,
  setLinkStatus,
  startManeuver,
  toggleOltPortStatus,
  togglePortVlan,
} from './networkSimulation';
import type { NetworkState } from './types';

export type ScenarioId =
  | 'rack'
  | 'protocols'
  | 'adss'
  | 'north'
  | 'peering'
  | 'edfa'
  | 'hybrid'
  | 'single_cut'
  | 'storm_double_cut'
  | 'human_vlan_error'
  | 'olt_failure'
  | 'fiber_attenuation'
  | 'planned_maintenance';

export interface PresetScenario {
  id: ScenarioId;
  label: string;
  description: string;
  focusTab: 'circuits' | 'optical' | 'switches' | 'olt_router';
  focusSiteId?: string;
  focusLinkId?: string;
  focusCircuitId?: string;
}

export const PRESET_SCENARIOS: PresetScenario[] = [
  {
    id: 'rack', label: 'Rack · Servidores e firewall',
    description: 'Siga os cabos do datacenter e teste bloqueios por serviço.',
    focusTab: 'switches', focusSiteId: 'pop-dc', focusLinkId: 'fiber-01', focusCircuitId: 'cir-custom-1',
  },
  {
    id: 'protocols', label: 'OSPF · MPLS · LDP',
    description: 'Ajuste os custos, interrompa o LDP e compare o caminho IP com a entrega MPLS.',
    focusTab: 'optical', focusSiteId: 'pop-pe1', focusLinkId: 'fiber-01', focusCircuitId: 'cir-custom-1',
  },
  {
    id: 'adss', label: 'Backbone ADSS · 1+1',
    description: 'Rompa o ADSS e acompanhe a proteção por dutos e cabo aéreo espinado.',
    focusTab: 'optical', focusSiteId: 'pop-a', focusLinkId: 'fiber-01', focusCircuitId: 'cir-custom-1',
  },
  {
    id: 'north', label: 'BGP · SP → Rio Branco',
    description: 'Dois transportes independentes, com custos ajustáveis e falhas por trecho.',
    focusTab: 'circuits', focusLinkId: 'opgw-sp-cgb', focusCircuitId: 'A', focusSiteId: 'sp',
  },
  {
    id: 'peering', label: 'PTT · IX.br + CDN',
    description: 'Compare peering, trânsito e cache local na entrega de conteúdo ao Acre.',
    focusTab: 'circuits', focusLinkId: 'opgw-sp-cgb', focusCircuitId: 'A', focusSiteId: 'sp',
  },
  {
    id: 'edfa', label: 'EDFA · 140 km',
    description: 'Compare a margem com e sem EDFA entre Campinas e São José.',
    focusTab: 'optical', focusLinkId: 'opgw-cps-sjc', focusCircuitId: 'cir-tele',
  },
  {
    id: 'hybrid', label: 'EDFA + Raman · 195 km',
    description: 'Compare Raman, EDFA e ganho híbrido entre São José e Rio.',
    focusTab: 'optical', focusLinkId: 'opgw-sjc-rj', focusCircuitId: 'cir-corp',
  },
  {
    id: 'single_cut', label: 'Corte com proteção',
    description: 'Interrompa o caminho principal e veja quais circuitos sobrevivem pela proteção.',
    focusTab: 'optical', focusLinkId: 'opgw-sp-cps', focusCircuitId: 'cir-banco',
  },
  {
    id: 'storm_double_cut',
    label: 'Tempestade (Duplo Corte)',
    description: 'Rompe OPGW-01 e OPGW-04 simultaneamente, isolando SP-Centro e derrubando BGP.',
    focusTab: 'circuits',
    focusLinkId: 'opgw-sp-cps',
    focusCircuitId: 'cir-banco',
  },
  {
    id: 'human_vlan_error',
    label: 'Erro Humano de VLAN',
    description: 'Remove VLAN 102 em SP-Centro: circuito cai mesmo com fibra OPGW 100% íntegra.',
    focusTab: 'switches',
    focusSiteId: 'sp',
    focusCircuitId: 'cir-banco',
  },
  {
    id: 'olt_failure',
    label: 'Queda em OLT GPON',
    description: 'Ajusta splitter para 1:64 e desliga GPON 1/1/1 em SP-Centro, afetando VLAN 510.',
    focusTab: 'olt_router',
    focusSiteId: 'sp',
    focusCircuitId: 'cir-ftth',
  },
  {
    id: 'fiber_attenuation',
    label: 'Atenuação Óptica Alta',
    description: 'Injeta +12 dB de perda em Campinas ↔ São José (OSNR degradado em alerta).',
    focusTab: 'optical',
    focusLinkId: 'opgw-cps-sjc',
    focusCircuitId: 'cir-corp',
  },
  {
    id: 'planned_maintenance',
    label: 'Manutenção Programada',
    description: 'Prepara manobra Make-Before-Break do Circuito Bancário para o Transporte Sul.',
    focusTab: 'circuits',
    focusCircuitId: 'cir-banco',
  },
];

function protocolNetwork() {
  let state = blankTopology();
  for (const [code, model, x, y] of [
    ['PE1', 'Huawei NE40E', 95, 204], ['P1', 'DATACOM DM 4380', 315, 66],
    ['P2', 'DATACOM DM 4770', 585, 66], ['PE2', 'Nokia 7750 SR', 805, 204],
    ['P3', 'DATACOM DM 4270', 450, 330],
  ] as const) {
    const result = addEquipment(state, { code, name: model });
    const id = result.site!.id;
    state = updateRack(result.state, id, { type: 'install', spec: {
      kind: code.startsWith('PE') ? 'router' : 'switch', model, label: code, asn: 65100,
    } }).state;
    state.sites = state.sites.map(site => site.id === id ? { ...site, x, y } : site);
  }
  const interfaces: Record<string, { cost: number; ospf: boolean; ldp: boolean }> = {};
  for (const [a, b, distanceKm, cost] of [[0,1,95,10], [1,2,140,10], [2,3,85,10], [0,4,155,20], [4,3,125,20]]) {
    const from = state.sites[a], to = state.sites[b];
    const name = from.shortCode + '–' + to.shortCode;
    state = addOpgwLink(state, { from: from.id, to: to.id, distanceKm, medium: a === 4 || b === 4 ? 'adss' : 'opgw',
      transmissionLine: name }).state;
    state = addCircuit(state, {
      name, client: 'Backbone IP', bandwidth: '100G', vlan: 700 + state.links.length,
      sourceSiteId: from.id, targetSiteId: to.id, sourceDevice: from.rack![0].id,
      targetDevice: to.rack![0].id, dwdmChannelId: 'ch-21', protectionType: 'unprotected',
    }).state;
    interfaces[state.circuits.at(-1)!.id] = { cost, ospf: true, ldp: true };
  }
  return configureProtocols(state, { source: state.sites[0].rack![0].id, target: state.sites[3].rack![0].id,
    demand: 80, mpls: true, sync: false, interfaces }, 'Laboratório OSPF · área 0');
}

function adssNetwork() {
  let state = blankTopology();
  for (const code of ['A', 'B', 'C']) {
    const { state: next, site } = addEquipment(state, { name: 'POP ' + code, code });
    state = updateRack(next, site!.id, { type: 'install', spec: code === 'C'
      ? { kind: 'optical', model: 'ROADM DWDM', label: 'Passagem' }
      : { kind: 'router', model: code === 'A' ? 'Huawei NE40E' : 'Nokia 7750 SR', asn: 65100, label: 'PE ' + code }
    }).state;
  }
  for (const [from, to, medium, distanceKm, transmissionLine] of [
    ['pop-a', 'pop-b', 'adss', 140, 'Rodovia'],
    ['pop-a', 'pop-c', 'underground', 75, 'Centro'],
    ['pop-c', 'pop-b', 'lashed', 90, 'Via Norte'],
  ] as const) {
    state = addOpgwLink(state, { from, to, medium, distanceKm, transmissionLine }).state;
  }
  return addCircuit(state, {
    name: 'Backbone ADSS', client: 'Laboratório', bandwidth: '10G', vlan: 610,
    sourceSiteId: 'pop-a', targetSiteId: 'pop-b', sourceDevice: state.sites[0].rack![0].id,
    targetDevice: state.sites[1].rack![0].id, dwdmChannelId: 'ch-23', protectionType: '1+1',
  }).state;
}

export function applyPresetScenario(scenarioId: ScenarioId): NetworkState {
  if (scenarioId === 'rack') return rackScenario();
  if (scenarioId === 'protocols') return protocolNetwork();
  if (scenarioId === 'adss') return adssNetwork();
  if (scenarioId === 'north' || scenarioId === 'peering') return recalculateNetworkState(createNorthNetwork());
  let state = recalculateNetworkState(createInitialNetworkState());

  if (scenarioId === 'edfa' || scenarioId === 'hybrid') return state;
  if (scenarioId === 'single_cut') return setLinkStatus(state, 'opgw-sp-cps', 'cut');

  if (scenarioId === 'storm_double_cut') {
    state = setLinkStatus(state, 'opgw-sp-cps', 'cut');
    state = setLinkStatus(state, 'opgw-sp-sts', 'cut');
    return {
      ...state,
      logs: [
        createLogEntry(
          'critical',
          'OPGW',
          'Cenário aplicado: Tempestade com duplo corte em SP ↔ CPS e SP ↔ STS (isolamento total de SP-Centro).'
        ),
        ...state.logs,
      ],
    };
  }

  if (scenarioId === 'human_vlan_error') {
    state = togglePortVlan(state, 'sp', 'sp-p1', 102);
    return {
      ...state,
      logs: [
        createLogEntry(
          'warning',
          'SWITCH',
          'Cenário aplicado: Erro humano — VLAN 102 removida da porta 1/1/1 de SP-Centro com fibra íntegra.'
        ),
        ...state.logs,
      ],
    };
  }

  if (scenarioId === 'olt_failure') {
    state = cycleOltSplitter(state, 'sp', 'sp-olt-1');
    state = toggleOltPortStatus(state, 'sp', 'sp-olt-1');
    return {
      ...state,
      logs: [
        createLogEntry(
          'warning',
          'OLT',
          'Cenário aplicado: Degradação (1:64) e queda da porta GPON 1/1/1 em SP-Centro.'
        ),
        ...state.logs,
      ],
    };
  }

  if (scenarioId === 'fiber_attenuation') {
    state = setLinkStatus(state, 'opgw-cps-sjc', 'degraded');
    return {
      ...state,
      logs: [
        createLogEntry(
          'warning',
          'DWDM',
          'Cenário aplicado: Atenuação elevada (+12 dB) em OPGW-02 · Campinas ↔ São José.'
        ),
        ...state.logs,
      ],
    };
  }

  // planned_maintenance
  state = startManeuver(
    state,
    'cir-banco',
    ['sp', 'sts', 'rj'],
    'Transporte Sul (OPGW Anel Litoral)'
  );
  return {
    ...state,
    logs: [
      createLogEntry(
        'info',
        'MANOBRA',
        'Cenário aplicado: Manutenção programada — avance as 4 etapas abaixo para migrar o tráfego antes de intervir na fibra.'
      ),
      ...state.logs,
    ],
  };
}
