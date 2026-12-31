import { describe, expect, it } from 'vitest';
import { addCircuit, addOpgwLink, setLinkStatus, type AddCircuitInput } from './networkSimulation';
import { session, type DeviceSpec } from './rack';
import { addEquipment, blankTopology, updateRack } from './topologyEditor';
import type { NetworkState } from './types';

const ip: AddCircuitInput = {
  name: 'IP', client: 'Lab', sourceSiteId: 'pop-a', targetSiteId: 'pop-b',
  sourceDevice: 'pop-a-dev-1', targetDevice: 'pop-b-dev-1', bandwidth: '10G',
  protectionType: 'unprotected', dwdmChannelId: 'ch-21', vlan: 205,
};

function install(state: NetworkState, site: string, spec: DeviceSpec) {
  const result = updateRack(state, site, { type: 'install', spec });
  expect(result.error).toBeUndefined();
  return result.state;
}

function pair(transit = false) {
  let state = blankTopology();
  for (const code of transit ? ['A', 'B', 'C'] : ['A', 'B']) {
    state = addEquipment(state, { code, name: 'POP ' + code }).state;
  }
  const hops = transit ? [['pop-a', 'pop-c'], ['pop-c', 'pop-b']] : [['pop-a', 'pop-b']];
  for (const [from, to] of hops) {
    state = addOpgwLink(state, { from, to, transmissionLine: 'Lab', distanceKm: 140 }).state;
  }
  return state;
}

function routers(state: NetworkState, asn = 65200) {
  const a = install(state, 'pop-a', { kind: 'router', model: 'Huawei NE40E', label: 'PE1', asn: 65100 });
  return install(a, 'pop-b', { kind: 'router', model: 'Nokia 7750 SR', label: 'PE2', asn });
}

describe('Rack de um POP criado do zero', () => {
  it('não instala equipamentos implícitos nem entrega circuitos sem terminais', () => {
    const empty = pair();
    expect(empty.sites[0]).toMatchObject({ rack: [], ports: [], opticalEquipment: '' });
    expect(addCircuit(empty, ip).error).toContain('equipamento');
    expect(addCircuit(routers(empty), { ...ip, sourceDevice: ip.targetDevice }).error).toContain('equipamento');
  });

  it.each([[65100, 'iBGP'], [65200, 'eBGP']] as const)('classifica a sessão para AS %i e reage ao corte', (asn, type) => {
    const state = addCircuit(routers(pair(), asn), ip).state;
    expect(session(state.circuits[0], state.sites)).toMatchObject({ type, status: 'Established' });
    const cut = setLinkStatus(state, state.links[0].id, 'cut');
    expect(session(cut.circuits[0], cut.sites)?.status).toBe('Down');
    const repaired = setLinkStatus(cut, state.links[0].id, 'up');
    expect(session(repaired.circuits[0], repaired.sites)?.status).toBe('Established');
  });

  it('isola a falha PON e propaga a falha do switch aos serviços dependentes', () => {
    let state = install(routers(pair()), 'pop-a', { kind: 'switch', model: 'DATACOM DM 4380', label: 'SW1' });
    const uplink = 'pop-a-dev-2';
    const olt = 'pop-a-dev-3';
    state = install(state, 'pop-a', { kind: 'olt', model: 'FiberHome AN6000-15', vlan: 510, label: 'OLT1' });
    const ftth = { ...ip, sourceDevice: olt, vlan: 510, dwdmChannelId: 'ch-23', name: 'FTTH' };
    expect(addCircuit(state, ftth).error).toContain('switch');
    for (const id of ['pop-a-dev-1', olt]) {
      state = updateRack(state, 'pop-a', { type: 'connect', id, uplink }).state;
    }
    expect(addCircuit(state, { ...ftth, vlan: 511 }).error).toContain('510');
    state = addCircuit(addCircuit(state, ip).state, ftth).state;
    expect(updateRack(state, 'pop-a', { type: 'remove', id: uplink }).error).toBeDefined();
    const pon = updateRack(state, 'pop-a', { type: 'port', id: olt, index: 0 }).state;
    const power = updateRack(state, 'pop-a', { type: 'power', id: uplink }).state;
    expect(pon.circuits.map(c => c.activePath)).toEqual(['working', 'down']);
    expect(power.circuits.map(c => c.activePath)).toEqual(['down', 'down']);
    expect(state.circuits.map(c => c.activePath)).toEqual(['working', 'working']);
  });

  it('exige um sistema óptico ativo no POP de passagem', () => {
    const state = routers(pair(true));
    expect(addCircuit(state, ip).error).toContain('MUX');
    const via = install(state, 'pop-c', { kind: 'optical', model: 'ROADM DWDM', label: 'ROADM' });
    const service = addCircuit(via, ip).state;
    expect(service.circuits[0].activePath).toBe('working');
    const fault = updateRack(service, 'pop-c', { type: 'power', id: 'pop-c-dev-1' }).state;
    expect(fault.circuits[0].activePath).toBe('down');
  });

  it('reutiliza posições sem gerar identificações repetidas', () => {
    const spec = { kind: 'switch', model: 'DATACOM DM 4770', label: '' } as const;
    const full = install(install(pair(), 'pop-a', spec), 'pop-a', spec);
    const partial = updateRack(full, 'pop-a', { type: 'remove', id: 'pop-a-dev-1' }).state;
    const devices = install(partial, 'pop-a', spec).sites[0].rack!;
    expect(new Set(devices.map(d => d.label)).size).toBe(2);
    expect(new Set(devices.map(d => d.id)).size).toBe(2);
  });
});
