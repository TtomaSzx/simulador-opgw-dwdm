import { describe, expect, it } from 'vitest';
import { createInitialNetworkState } from './initialTopology';
import {
  advanceManeuverStep,
  recalculateNetworkState,
  setLinkStatus,
  startManeuver,
  togglePortVlan,
  toggleSwitchPortStatus,
} from './networkSimulation';

describe('Motor de Simulação OPGW / DWDM / Transportes', () => {
  it('inicializa todos os circuitos ativos em suas rotas principais com OSNR saudável', () => {
    const state = recalculateNetworkState(createInitialNetworkState());

    expect(state.circuits.every((c) => c.activePath === 'working')).toBe(true);
    expect(state.links.every((l) => (l.estimatedOsnrDb ?? 0) > 20)).toBe(true);
  });

  it('executa comutação automática 1+1 ao romper OPGW principal e restaura ao reparar', () => {
    let state = recalculateNetworkState(createInitialNetworkState());

    // Rompe SP <-> Campinas
    state = setLinkStatus(state, 'opgw-sp-cps', 'cut');

    const banco = state.circuits.find((c) => c.id === 'cir-banco')!;
    const corp = state.circuits.find((c) => c.id === 'cir-corp')!;

    expect(banco.activePath).toBe('protection');
    expect(banco.currentRoute).toEqual(['sp', 'sts', 'rj']);
    expect(banco.switchoverTimeMs).toBe(18);
    expect(corp.activePath).toBe('protection');

    // Repara SP <-> Campinas
    state = setLinkStatus(state, 'opgw-sp-cps', 'up');
    const bancoRestaurado = state.circuits.find((c) => c.id === 'cir-banco')!;
    expect(bancoRestaurado.activePath).toBe('working');
    expect(bancoRestaurado.currentRoute).toEqual(['sp', 'cps', 'sjc', 'rj']);
  });

  it('interrompe circuito sem proteção quando sua fibra OPGW é rompida', () => {
    let state = recalculateNetworkState(createInitialNetworkState());
    state = setLinkStatus(state, 'opgw-cps-sts', 'cut');

    const porto = state.circuits.find((c) => c.id === 'cir-porto')!;
    expect(porto.activePath).toBe('down');
    expect(porto.currentRoute).toEqual([]);
    expect(porto.downReason).toContain('OPGW-06');
  });

  it('interrompe circuito na camada lógica ao remover VLAN ou desligar porta do switch', () => {
    let state = recalculateNetworkState(createInitialNetworkState());

    // Remove VLAN 102 da porta de acesso sp-p1 em SP-Centro
    state = togglePortVlan(state, 'sp', 'sp-p1', 102);
    const bancoSemVlan = state.circuits.find((c) => c.id === 'cir-banco')!;
    expect(bancoSemVlan.activePath).toBe('down');
    expect(bancoSemVlan.downReason).toContain('VLAN 102');

    // Restaura VLAN 102 e desliga a porta sp-p1
    state = togglePortVlan(state, 'sp', 'sp-p1', 102);
    expect(state.circuits.find((c) => c.id === 'cir-banco')!.activePath).toBe('working');

    state = toggleSwitchPortStatus(state, 'sp', 'sp-p1');
    expect(state.circuits.find((c) => c.id === 'cir-banco')!.activePath).toBe('down');
  });

  it('executa manobra programada entre transportes em 4 etapas', () => {
    let state = recalculateNetworkState(createInitialNetworkState());

    state = startManeuver(
      state,
      'cir-banco',
      ['sp', 'sts', 'rj'],
      'Transporte Sul (OPGW Anel Litoral)'
    );
    expect(state.activeManeuver?.step).toBe(1);
    expect(state.activeManeuver?.validationOk).toBe(true);

    // Etapa 2: Pré-provisionamento
    state = advanceManeuverStep(state);
    expect(state.activeManeuver?.step).toBe(2);

    // Etapa 3: Cutover
    state = advanceManeuverStep(state);
    expect(state.activeManeuver?.step).toBe(3);
    const bancoMigrado = state.circuits.find((c) => c.id === 'cir-banco')!;
    expect(bancoMigrado.activePath).toBe('maneuver');
    expect(bancoMigrado.currentRoute).toEqual(['sp', 'sts', 'rj']);

    // Etapa 4: Conclusão
    state = advanceManeuverStep(state);
    expect(state.activeManeuver?.step).toBe(4);
    expect(state.activeManeuver?.completed).toBe(true);
  });
});
