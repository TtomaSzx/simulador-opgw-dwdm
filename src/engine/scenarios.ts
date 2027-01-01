import { addEquipment, blankTopology, updateRack } from './topologyEditor';
import { createNorthNetwork } from './north';
import { createInitialNetworkState } from './initialTopology';
import {
  addCircuit, addOpgwLink, createLogEntry,
  cycleOltSplitter,
  recalculateNetworkState,
  setLinkStatus,
  startManeuver,
  toggleOltPortStatus,
  togglePortVlan,
} from './networkSimulation';
import type { NetworkState } from './types';

export type ScenarioId =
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
