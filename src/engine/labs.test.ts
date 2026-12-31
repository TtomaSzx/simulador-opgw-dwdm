import { contentDelivery, demand, initialPolicy } from './contentDelivery';
import { describe, expect, it } from 'vitest';
import { applyPresetScenario } from './scenarios';
import { bestNorthRoute, northRoutes } from './north';
import { opticalBudget } from './optics';
import { profiles, type SwitchModel } from './equipment';
import {
  adjustRouterOspfCost, setAmplification, setLinkStatus, setSwitchModel,
  togglePortVlan, toggleRouterInterfaceStatus, toggleSwitchPortStatus, toggleTransportSession,
} from './networkSimulation';

describe('Equipamentos DATACOM e FiberHome', () => {
  it('usa FiberHome nas três OLTs e respeita as taxas dos seis perfis', () => {
    const base = applyPresetScenario('edfa');
    const olts = base.sites.flatMap(s => s.olt ? [s.olt.model] : []);
    expect(olts).toEqual(Array(3).fill('FiberHome AN6000-7'));
    for (const model of Object.keys(profiles) as SwitchModel[]) {
      const state = setSwitchModel(base, 'sp', model);
      const site = state.sites.find(s => s.id === 'sp')!;
      expect(site.ports.every(p => profiles[model].speeds.some(s => s === p.speed))).toBe(true);
      const corp = state.circuits.find(c => c.id === 'cir-corp')!;
      expect(corp.activePath === 'working').toBe(['DM 4270', 'DM 4380', 'DM 4770'].includes(model));
    }
  });

  it('preserva VLAN e estado administrativo ao trocar o perfil e restaurar as taxas', () => {
    const base = toggleSwitchPortStatus(applyPresetScenario('human_vlan_error'), 'sp', 'sp-p4');
    const small = setSwitchModel(base, 'sp', 'DM 4360');
    const restored = setSwitchModel(small, 'sp', 'DM 4770');
    expect(restored.circuits.find(c => c.id === 'cir-banco')?.activePath).toBe('down');
    expect(restored.circuits.find(c => c.id === 'cir-corp')?.activePath).toBe('working');
    expect(restored.sites[0].ports.find(p => p.id === 'sp-p4')?.status).toBe('down');
    expect(base.sites[0].switchModel).toBe('DM 4770');
  });
});

describe('Orçamento óptico e proteção', () => {
  it('compara 140 km com e sem EDFA e perda adicional de 12 dB', () => {
    const id = 'opgw-cps-sjc';
    const start = applyPresetScenario('edfa');
    const link = start.links.find(l => l.id === id)!;
    const base = opticalBudget(link);
    expect(base.edfa).toBe(18);
    expect(base.rx).toBeCloseTo(-13.4);
    const weak = setLinkStatus(start, id, 'degraded');
    expect(opticalBudget(weak.links.find(l => l.id === id)!).rx).toBeCloseTo(-25.4);
    const failed = setAmplification(weak, id, 'none');
    expect(failed.circuits.find(c => c.id === 'cir-tele')?.activePath).toBe('protection');
    expect(failed.links.find(l => l.id === id)?.status).toBe('degraded');
  });
  it('distingue falha óptica de corte e impossibilita recuperar LOS com ganho', () => {
    const id = 'opgw-sjc-rj';
    const start = applyPresetScenario('hybrid');
    const link = start.links.find(l => l.id === id)!;
    expect(opticalBudget(link).margin).toBeCloseTo(15.1);
    const weak = setAmplification(start, id, 'raman');
    expect(weak.links.find(l => l.id === id)?.opticalFailure).toBe(true);
    expect(weak.circuits[0].activePath).toBe('protection');
    const cut = setLinkStatus(weak, id, 'cut');
    expect(setAmplification(cut, id, 'hybrid')).toBe(cut);
    expect(cut.links.find(l => l.id === id)?.estimatedOsnrDb).toBeUndefined();
    const repaired = setLinkStatus(cut, id, 'up');
    expect(repaired.circuits[0].activePath).toBe('protection');
    expect(setAmplification(repaired, id, 'hybrid').circuits[0].activePath).toBe('working');
  });
  it('simula uma seção afetada em um corredor regenerado', () => {
    const link = applyPresetScenario('north').links[0];
    expect(opticalBudget(link)).toMatchObject({ sections: 10, km: 160 });
    expect(link.totalAttenuationDb).toBeCloseTo(356);
  });
});

describe('Entrega iBGP de São Paulo a Rio Branco', () => {
  it('prefere o menor custo e desempata por A sem remanobrar os circuitos', () => {
    const base = applyPresetScenario('north');
    expect(bestNorthRoute(base)?.id).toBe('A');
    const tie = adjustRouterOspfCost(base, 'sp', 'A', 20);
    expect(bestNorthRoute(tie)?.id).toBe('A');
    const changed = adjustRouterOspfCost(tie, 'sp', 'A', 10);
    expect(bestNorthRoute(changed)?.id).toBe('B');
    expect(changed.circuits).toEqual(base.circuits);
    expect(bestNorthRoute(setLinkStatus(changed, 'opgw-bsb-rbr', 'cut'))?.id).toBe('A');
  });
  it('isola as sessões, perde a última rota no segundo corte e recupera após reparo', () => {
    const a = setLinkStatus(applyPresetScenario('north'), 'opgw-sp-cgb', 'cut');
    expect(northRoutes(a).map(r => r.peer.status)).toEqual(['Down', 'Established']);
    expect(bestNorthRoute(a)?.id).toBe('B');
    const both = setLinkStatus(a, 'opgw-bsb-rbr', 'cut');
    expect(bestNorthRoute(both)).toBeUndefined();
    expect(bestNorthRoute(setLinkStatus(both, 'opgw-sp-cgb', 'up'))?.id).toBe('A');
  });
  it('permite perda de sessão com transporte e fibra disponíveis', () => {
    const state = toggleTransportSession(applyPresetScenario('north'), 'A');
    expect(state.circuits.every(c => c.activePath === 'working')).toBe(true);
    expect(bestNorthRoute(state)?.id).toBe('B');
    expect(state.sites[1].router?.bgpPeers[0].status).toBe('Down');
    expect(bestNorthRoute(toggleTransportSession(state, 'A'))?.id).toBe('A');
  });
  it('propaga falhas em porta, VLAN, interface remota, equipamento e potência', () => {
    const base = applyPresetScenario('north');
    for (const state of [
      toggleSwitchPortStatus(base, 'cgb', 'cgb0'),
      togglePortVlan(base, 'rbr', 'rbr-A1', 601),
      toggleRouterInterfaceStatus(base, 'rbr', 'A'),
      setSwitchModel(base, 'cgb', 'DM 4360'),
      setAmplification(base, 'opgw-cgb-rbr', 'none'),
    ]) {
      expect(bestNorthRoute(state)?.id).toBe('B');
      expect(state.circuits[0].activePath).toBe('down');
    }
  });
});

describe('PTT, trânsito e CDN', () => {
  const base = applyPresetScenario('peering');
  const policy = initialPolicy(true);

  it('separa a preferência eBGP do custo do transporte interno', () => {
    const current = contentDelivery(base, policy);
    expect(current).toMatchObject({ upstream: 'IX.br SP', transport: 'A', local: 3.6 });
    expect(current.remote).toBeCloseTo(2.4);
    const viaB = adjustRouterOspfCost(base, 'sp', 'A', 30);
    expect(contentDelivery(viaB, policy)).toMatchObject({ upstream: 'IX.br SP', transport: 'B' });
    for (const patch of [{ preferIX: false }, { peering: false }]) {
      expect(contentDelivery(base, { ...policy, ...patch })).toMatchObject({
        upstream: 'Trânsito IP', transport: 'A', delivered: demand,
      });
    }
  });

  it('preserva apenas os HITs quando o acesso externo ou os dois transportes caem', () => {
    const isolated = setLinkStatus(setLinkStatus(base, 'opgw-sp-cgb', 'cut'), 'opgw-sp-bsb', 'cut');
    for (const result of [
      contentDelivery(isolated, policy),
      contentDelivery(base, { ...policy, peering: false, transit: false }),
    ]) {
      expect(result.remote).toBe(0);
      expect(result.delivered).toBeCloseTo(3.6);
      expect(result.lost).toBeCloseTo(2.4);
    }
    expect(contentDelivery(isolated, initialPolicy(false)).lost).toBe(demand);
    expect(contentDelivery(isolated, { ...policy, hitPercent: 100 }).lost).toBe(0);
  });

  it('conserva a demanda ao variar o cache e a disponibilidade das rotas', () => {
    for (let hitPercent = 0; hitPercent <= 100; hitPercent += 5) {
      for (const peering of [true, false]) {
        const result = contentDelivery(base, { ...policy, hitPercent, peering, transit: false });
        expect(result.local + result.remote + result.lost).toBeCloseTo(demand);
        expect(result.delivered + result.lost).toBeCloseTo(demand);
      }
    }
  });
});
