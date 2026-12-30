import { createInitialNetworkState } from './initialTopology';
import {
  createLogEntry,
  cycleOltSplitter,
  recalculateNetworkState,
  setLinkStatus,
  startManeuver,
  toggleOltPortStatus,
  togglePortVlan,
} from './networkSimulation';
import type { NetworkState } from './types';

export type ScenarioId =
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
    description: 'Ajusta splitter para 1:64 e desliga GPON 0/1/1 em SP-Centro, afetando VLAN 510.',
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

export function applyPresetScenario(scenarioId: ScenarioId): NetworkState {
  let state = recalculateNetworkState(createInitialNetworkState());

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
          'Cenário aplicado: Degradação (1:64) e queda da porta GPON 0/1/1 em SP-Centro.'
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
