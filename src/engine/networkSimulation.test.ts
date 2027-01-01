import { describe, expect, it } from 'vitest';
import { createInitialNetworkState } from './initialTopology';
import {
  addCircuit,
  addOpgwLink,
  adjustRouterOspfCost,
  advanceManeuverStep,
  checkRouteHealth,
  cycleOltSplitter,
  getAvailableRoutesForCircuit,
  getChannelUsageOnLink,
  recalculateNetworkState,
  setLinkStatus,
  startManeuver,
  toggleOltPortStatus,
  togglePortVlan,
  toggleRouterInterfaceStatus,
  toggleSwitchPortStatus,
} from './networkSimulation';
import { applyPresetScenario } from './scenarios';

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

  it('interrompe circuito OLT quando porta PON é desligada e atualiza splitter óptico', () => {
    let state = recalculateNetworkState(createInitialNetworkState());

    state = toggleOltPortStatus(state, 'sp', 'sp-olt-1');
    const ftthDown = state.circuits.find((c) => c.id === 'cir-ftth')!;
    expect(ftthDown.activePath).toBe('down');
    expect(ftthDown.downReason).toContain('OLT');

    state = toggleOltPortStatus(state, 'sp', 'sp-olt-1');
    expect(state.circuits.find((c) => c.id === 'cir-ftth')!.activePath).toBe('working');

    state = cycleOltSplitter(state, 'sp', 'sp-olt-1');
    const spOltPort = state.sites.find((s) => s.id === 'sp')!.olt!.ports[0];
    expect(spOltPort.splitterRatio).toBe('1:64');
    expect(spOltPort.rxOnuAvgDbm).toBe(-22.6);
  });

  it('derruba interface L3 do roteador e atualiza sessão BGP dinamicamente', () => {
    let state = recalculateNetworkState(createInitialNetworkState());

    // Desliga Eth-Trunk1.205 em SP-Centro
    state = toggleRouterInterfaceStatus(state, 'sp', 'sp-r1');
    const corpDown = state.circuits.find((c) => c.id === 'cir-corp')!;
    expect(corpDown.activePath).toBe('down');
    expect(corpDown.downReason).toContain('Roteador');

    // Desliga também Eth-Trunk1.510 -> todas as interfaces locais down -> BGP cai
    state = toggleRouterInterfaceStatus(state, 'sp', 'sp-r2');
    const spRouter = state.sites.find((s) => s.id === 'sp')!.router!;
    expect(spRouter.bgpPeers.every((p) => p.status === 'Down')).toBe(true);
  });

  it('rejeita rota com terminais incompatíveis com o circuito', () => {
    const state = recalculateNetworkState(createInitialNetworkState());
    const banco = state.circuits.find((c) => c.id === 'cir-banco')!; // sp <-> rj

    const health = checkRouteHealth(['cps', 'sjc'], banco, state.sites, state.links);
    expect(health.ok).toBe(false);
    expect(health.reason).toContain('Terminais');

    const maneuverState = startManeuver(state, 'cir-banco', ['cps', 'sjc'], 'Rota inválida');
    expect(maneuverState.activeManeuver?.validationOk).toBe(false);
    expect(maneuverState.activeManeuver?.validationMessage).toContain('Terminais');
  });

  it('aborta cutover se a rota destino sofrer falha após a validação inicial', () => {
    let state = recalculateNetworkState(createInitialNetworkState());

    state = startManeuver(state, 'cir-banco', ['sp', 'sts', 'rj'], 'Transporte Sul');
    expect(state.activeManeuver?.step).toBe(1);
    expect(state.activeManeuver?.validationOk).toBe(true);

    state = advanceManeuverStep(state); // vai para etapa 2
    expect(state.activeManeuver?.step).toBe(2);

    // Simula rompimento na rota destino antes do cutover
    state = setLinkStatus(state, 'opgw-sp-sts', 'cut');

    // Tenta executar cutover -> deve abortar na etapa 2
    state = advanceManeuverStep(state);
    expect(state.activeManeuver?.step).toBe(2);
    expect(state.activeManeuver?.validationOk).toBe(false);
    expect(state.activeManeuver?.validationMessage).toContain('Cutover abortado');
  });

  it('propaga alerta de atenuação elevada (OSNR degradado) no circuito e na manobra', () => {
    let state = recalculateNetworkState(createInitialNetworkState());

    state = setLinkStatus(state, 'opgw-sp-sts', 'degraded');
    state = startManeuver(state, 'cir-banco', ['sp', 'sts', 'rj'], 'Transporte Sul');
    expect(state.activeManeuver?.validationOk).toBe(true);
    expect(state.activeManeuver?.validationMessage).toContain('alerta óptico');

    state = advanceManeuverStep(state); // etapa 2
    state = advanceManeuverStep(state); // etapa 3 (cutover com alerta)
    const banco = state.circuits.find((c) => c.id === 'cir-banco')!;
    expect(banco.activePath).toBe('maneuver');
    expect(banco.downReason).toContain('OSNR estimado');
  });

  it('retorna opções de rota alternativa para todos os circuitos', () => {
    const state = recalculateNetworkState(createInitialNetworkState());
    for (const circuit of state.circuits) {
      const options = getAvailableRoutesForCircuit(state, circuit.id);
      expect(options.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('recalcula rota dinamicamente ao elevar custo OSPF do roteador', () => {
    let state = recalculateNetworkState(createInitialNetworkState());
    // Custo inicial de sp-r1 (VLAN 205) é 10; rota principal sp->cps->sjc->rj (430 km)
    // Elevar +20 (para 30) adiciona penalidade ao caminho principal, convergindo para sp->sts->rj (418 km)
    state = adjustRouterOspfCost(state, 'sp', 'sp-r1', 20);
    const corp = state.circuits.find((c) => c.id === 'cir-corp')!;
    expect(corp.activePath).toBe('maneuver');
    expect(corp.currentRoute).toEqual(['sp', 'sts', 'rj']);
  });

  it('calcula ocupação e alerta sobrecarga em canal DWDM', () => {
    let state = recalculateNetworkState(createInitialNetworkState());
    // ch-23 tem taxa de 10G e já carrega cir-banco (10G) em opgw-sp-cps
    const usageBefore = getChannelUsageOnLink(state, 'opgw-sp-cps', 'ch-23');
    expect(usageBefore.usedGbps).toBe(10);
    expect(usageBefore.overloaded).toBe(false);

    const res = addCircuit(state, {
      name: 'Extra 10G',
      client: 'Cliente Teste',
      sourceSiteId: 'sp',
      targetSiteId: 'cps',
      bandwidth: '10G',
      vlan: 650,
      dwdmChannelId: 'ch-23',
      protectionType: '1+1',
    });
    expect(res.error).toBeUndefined();
    state = res.state;
    const usageAfter = getChannelUsageOnLink(state, 'opgw-sp-cps', 'ch-23');
    expect(usageAfter.usedGbps).toBe(20);
    expect(usageAfter.overloaded).toBe(true);
  });

  it('permite criar novo enlace OPGW e rejeita a mesma rota física nomeada', () => {
    const state = recalculateNetworkState(createInitialNetworkState());

    const dup = addOpgwLink(state, {
      from: 'sp',
      to: 'cps',
      transmissionLine: state.links[0].transmissionLine,
      distanceKm: 90,
    });
    expect(dup.error).toBeDefined();

    const created = addOpgwLink(state, {
      from: 'sjc',
      to: 'sts',
      transmissionLine: 'LT 345kV Serra-Litoral',
      distanceKm: 155,
    });
    expect(created.error).toBeUndefined();
    expect(created.state.links.length).toBe(state.links.length + 1);
  });

  it('provisiona automaticamente VLAN ao criar novo circuito', () => {
    const state = recalculateNetworkState(createInitialNetworkState());
    const res = addCircuit(state, {
      name: 'Link Campus SP-CPS',
      client: 'Universidade',
      sourceSiteId: 'sp',
      targetSiteId: 'cps',
      bandwidth: '1G',
      vlan: 777,
      dwdmChannelId: 'ch-25',
      protectionType: '1+1',
    });
    expect(res.error).toBeUndefined();
    const added = res.state.circuits.find((c) => c.vlan === 777)!;
    expect(added.activePath).toBe('working');
    expect(added.currentRoute).toEqual(['sp', 'cps']);
  });

  it('aplica cenários prontos de falha e manutenção', () => {
    const storm = applyPresetScenario('storm_double_cut');
    const bancoStorm = storm.circuits.find((c) => c.id === 'cir-banco')!;
    expect(bancoStorm.activePath).toBe('down');

    const vlanErr = applyPresetScenario('human_vlan_error');
    const bancoVlan = vlanErr.circuits.find((c) => c.id === 'cir-banco')!;
    expect(bancoVlan.activePath).toBe('down');
    expect(bancoVlan.downReason).toContain('VLAN 102');

    const maint = applyPresetScenario('planned_maintenance');
    expect(maint.activeManeuver?.step).toBe(1);
    expect(maint.activeManeuver?.validationOk).toBe(true);
  });
});
