import { describe, expect, it } from 'vitest';
import { measureLink } from './linkMonitor';
import {
  addCircuit, addOpgwLink, advanceManeuverStep, getAvailableRoutesForCircuit,
  getChannelUsageOnLink, setLinkStatus, startManeuver,
} from './networkSimulation';
import { session } from './rack';
import { addEquipment, blankTopology, updateRack } from './topologyEditor';
import type { FiberMedium, NetworkState } from './types';

function sites() {
  let state = blankTopology();
  for (const code of ['A', 'B']) {
    const pop = addEquipment(state, { code, name: code });
    state = updateRack(pop.state, pop.site!.id, { type: 'install', spec: {
      kind: 'router', model: 'Nokia 7750 SR', asn: 65100, label: 'PE', unit: 2,
    } }).state;
  }
  return state;
}

const service = {
  sourceSiteId: 'pop-a', targetSiteId: 'pop-b', sourceDevice: 'pop-a-dev-1', targetDevice: 'pop-b-dev-1',
  name: 'IP', client: 'Lab', vlan: 201, bandwidth: '10G', dwdmChannelId: 'ch-23', protectionType: '1+1',
} as const;

function link(state: NetworkState, medium: FiberMedium, distanceKm: number, reverse = false) {
  return addOpgwLink(state, { medium, distanceKm, transmissionLine: 'Rota ' + state.links.length,
    from: reverse ? 'pop-b' : 'pop-a', to: reverse ? 'pop-a' : 'pop-b' }).state;
}

describe('Fibras paralelas no mesmo par de POPs', () => {
  const single = link(sites(), 'underground', 40);
  const pair = link(single, 'aerial', 25, true);
  const [long, short] = pair.links;
  const protectedState = addCircuit(pair, service).state;

  it('usa o enlace mais curto mesmo cadastrado por último e no sentido inverso', () => {
    expect(addCircuit(single, service).error).toContain('1+1');
    const c = protectedState.circuits[0];
    expect(c.workingPath).toEqual(c.protectionPath);
    expect(c.workingLinkIds).toEqual([short.id]);
    expect(c.protectionLinkIds).toEqual([long.id]);
    expect(measureLink(protectedState, short).rx).toBeGreaterThan(measureLink(protectedState, short).tx);
    expect(measureLink(protectedState, long).tx).toBe(0);
    expect(getChannelUsageOnLink(protectedState, long.id, 'ch-23').usedGbps).toBe(0);
  });

  it('protege o circuito e a sessão, isola corte duplo e retorna após reparo', () => {
    const one = setLinkStatus(protectedState, short.id, 'cut');
    const c = one.circuits[0];
    expect(c).toMatchObject({ currentLinkIds: [long.id], activePath: 'protection', latencyMs: 0.2 });
    expect(session(c, one.sites)?.status).toBe('Established');
    expect(getChannelUsageOnLink(one, long.id, 'ch-23').usedGbps).toBe(10);
    expect(measureLink(one, one.links[0]).tx).toBeGreaterThan(0);
    const both = setLinkStatus(one, long.id, 'cut');
    expect(session(both.circuits[0], both.sites)?.status).toBe('Down');
    const repaired = setLinkStatus(both, short.id, 'up');
    expect(repaired.circuits[0]).toMatchObject({ activePath: 'working', currentLinkIds: [short.id] });
  });

  it('não migra um serviço sem proteção e não duplica carga em rotas de mesma distância', () => {
    const equal = link(single, 'underground', 40);
    const result = addCircuit(equal, { ...service, protectionType: 'unprotected' }).state;
    expect(result.links.map(l => measureLink(result, l).count)).toEqual([1, 0]);
    expect(setLinkStatus(result, long.id, 'cut').circuits[0].activePath).toBe('down');
  });

  it('manobra para outra fibra, revalida o destino e mantém proteção no sentido inverso', () => {
    const id = protectedState.circuits[0].id;
    const options = getAvailableRoutesForCircuit(protectedState, id);
    expect(options.map(o => o.distanceKm)).toEqual([25, 40]);
    const dst = options[1];
    const step2 = advanceManeuverStep(startManeuver(protectedState, id, dst.path, dst.label, dst.linkIds));
    const blocked = advanceManeuverStep(setLinkStatus(step2, long.id, 'cut'));
    expect(blocked.activeManeuver?.validationOk).toBe(false);
    const moved = advanceManeuverStep(step2);
    expect(moved.circuits[0]).toMatchObject({ activePath: 'maneuver', currentLinkIds: [long.id] });
    expect(setLinkStatus(moved, long.id, 'cut').circuits[0].currentLinkIds).toEqual([short.id]);
  });

  it('combina OPGW e fibra urbana de menos de 1 km', () => {
    const mixed = link(link(sites(), 'opgw', 70), 'aerial', 0.8);
    const c = addCircuit(mixed, service).state.circuits[0];
    expect(c.workingLinkIds).toEqual([mixed.links[1].id]);
    expect(c.latencyMs).toBeCloseTo(0.004, 4);
    expect(c.protectionLinkIds).toEqual([mixed.links[0].id]);
  });

  it('reserva posições do rack e libera somente a posição removida', () => {
    const base = sites();
    const spec = { kind: 'switch', label: 'SW', model: 'DATACOM DM 4170', unit: 2 } as const;
    expect(updateRack(base, 'pop-a', { type: 'install', spec }).error).toBeDefined();
    const full = updateRack(base, 'pop-a', { type: 'install', spec: { ...spec, unit: 5, label: 'SW5' } }).state;
    const removed = updateRack(full, 'pop-a', { type: 'remove', id: 'pop-a-dev-1' }).state;
    expect(removed.sites[0].rack?.map(d => d.unit)).toEqual([5]);
    expect(updateRack(removed, 'pop-a', { type: 'install', spec }).error).toBeUndefined();
  });
});
