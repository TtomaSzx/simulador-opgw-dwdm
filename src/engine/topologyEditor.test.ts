import { describe, expect, it } from 'vitest';
import { addEquipment, blankTopology, moveSite } from './topologyEditor';
import {
  addCircuit, addOpgwLink, setLinkStatus, setSwitchModel, toggleOltPortStatus,
  toggleSwitchPortStatus, type AddCircuitInput,
} from './networkSimulation';
import { applyPresetScenario } from './scenarios';
import { bestNorthRoute } from './north';
import type { NetworkState } from './types';

const acre = { name: 'Rio Branco', code: 'rbr', model: 'DM 4380', oltVlan: 510 } as const;
const circuit: AddCircuitInput = {
  name: 'Acesso', client: 'FTTH', vlan: 510, sourceSiteId: 'pop-rbr', targetSiteId: 'pop-sen',
  dwdmChannelId: 'ch-21', bandwidth: '10G', protectionType: 'unprotected',
};

function link(state: NetworkState, from: string, to: string, distanceKm = 140) {
  return addOpgwLink(state, { from, to, distanceKm, transmissionLine: 'Corredor de teste' });
}

function pair() {
  const first = addEquipment(blankTopology(), acre);
  const second = addEquipment(first.state, { name: 'Sena', code: 'SEN', model: 'DM 4170' });
  return link(second.state, 'pop-rbr', 'pop-sen').state;
}

describe('Editor de topologias', () => {
  it('isola as redes e mantém apenas o catálogo de canais no mapa vazio', () => {
    const a = blankTopology();
    const b = blankTopology();
    const result = addEquipment(a, acre);
    expect(result.site?.shortCode).toBe('RBR');
    expect(result.site?.olt?.model).toBe('FiberHome AN6000-7');
    expect(a).toEqual(b);
    expect(a.channels).not.toBe(b.channels);
    expect(b).toMatchObject({ sites: [], links: [], circuits: [], logs: [], activeManeuver: null });
  });

  it('rejeita siglas duplicadas, VLAN inválida e POP sem nome', () => {
    const state = pair();
    for (const input of [{ ...acre, code: ' RBR ' }, { ...acre, code: 'abc', oltVlan: 4095 },
      { ...acre, code: 'abc', name: ' ' }, { ...acre, code: '###' }]) {
      const result = addEquipment(state, input);
      expect(result.error).toBeDefined();
      expect(result.state).toBe(state);
    }
  });

  it('valida o primeiro enlace e provisiona a VLAN no uplink da OLT', () => {
    const base = pair();
    expect(base.links[0].amplification).toBe('edfa');
    expect(link(base, 'pop-sen', 'pop-rbr').error).toBeDefined();
    expect(link(base, 'pop-sen', 'missing').error).toBeDefined();
    const state = addCircuit(base, circuit).state;
    expect(state.circuits[0].activePath).toBe('working');
    expect(state.sites[0].ports[0].vlans).toEqual([]);
    for (const fault of [
      toggleOltPortStatus(state, 'pop-rbr', 'pop-rbr-pon'),
      toggleSwitchPortStatus(state, 'pop-rbr', 'pop-rbr-olt'),
      setLinkStatus(state, state.links[0].id, 'cut'),
    ]) expect(fault.circuits[0].activePath).toBe('down');
  });

  it('recusa 100G em porta de 10G ou lambda de 10G e não altera o mapa', () => {
    const base = pair();
    for (const ch of ['ch-23', 'ch-21', 'missing']) {
      const result = addCircuit(base, { ...circuit, dwdmChannelId: ch, bandwidth: '100G' });
      expect(result.error).toBeDefined();
      expect(result.state).toBe(base);
    }
  });

  it('permite ampliar a banda de um POP trocando o switch', () => {
    const upgraded = setSwitchModel(pair(), 'pop-sen', 'DM 4770');
    const result = addCircuit(upgraded, { ...circuit, vlan: 620, bandwidth: '100G' });
    expect(result.state.circuits[0].activePath).toBe('working');
  });

  it('exige proteção disjunta e seleciona o caminho alternativo após o corte', () => {
    const base = pair();
    const protectedInput = { ...circuit, protectionType: '1+1' } as const;
    expect(addCircuit(base, protectedInput).error).toContain('1+1');
    const third = addEquipment(base, { name: 'Trânsito', code: 'TR', model: 'DM 4370' });
    const hop = link(third.state, 'pop-rbr', 'pop-tr').state;
    const ring = link(hop, 'pop-tr', 'pop-sen').state;
    const provisioned = addCircuit(ring, protectedInput).state;
    const cut = setLinkStatus(provisioned, ring.links[0].id, 'cut');
    expect(cut.circuits[0].activePath).toBe('protection');
    expect(cut.circuits[0].currentRoute).toEqual(['pop-rbr', 'pop-tr', 'pop-sen']);
  });

  it('reposiciona sem alterar distâncias ou permitir sobreposição', () => {
    const state = pair();
    const moved = moveSite(state, 'pop-rbr', -100, 800);
    expect(moved.sites[0]).toMatchObject({ x: 80, y: 342 });
    expect(moved.links).toBe(state.links);
    expect(moveSite(moved, 'pop-rbr', state.sites[1].x, state.sites[1].y)).toBe(moved);
  });

  it('adiciona um POP sem reiniciar o cenário Norte nem suas sessões', () => {
    const base = applyPresetScenario('north');
    const result = addEquipment(base, { ...acre, code: 'PVH' });
    expect(result.state.sites).toHaveLength(5);
    expect(bestNorthRoute(result.state)?.id).toBe('A');
    expect(result.state.circuits).toEqual(base.circuits);
  });
});
