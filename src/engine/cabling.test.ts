import { describe, expect, it } from 'vitest';
import { circuitPath, pin, traceCsv, traceRows } from './cabling';
import { addCircuit } from './networkSimulation';
import { measureLink } from './linkMonitor';
import { freeUnits, rackSize, usedUnits } from './rack';
import { rackScenario } from './rackScenario';
import { addEquipment, blankTopology, updateRack, type RackAction } from './topologyEditor';
import type { NetworkState } from './types';
import { applyPresetScenario } from './scenarios';

const demo = rackScenario();
const [dc, remote] = demo.sites;
const [panel, core, fw, app, db, nas] = dc.rack!;
const counts = (state: NetworkState) => measureLink(state, state.links[0]).count;
const change = (action: RackAction, state = demo) => {
  const result = updateRack(state, dc.id, action);
  expect(result.error).toBeUndefined();
  return result.state;
};

describe('Unidades de rack e ocupação', () => {
  it('reserva todas as unidades de servidores e impede sobreposição e redução inválida', () => {
    expect(usedUnits(dc.rack!)).toBe(11);
    expect(freeUnits(dc.rack!, 12)).toEqual([1]);
    expect(freeUnits(dc.rack!, 12, 2)).toEqual([]);
    for (const unit of [3, 7, 9, 12, 13]) {
      expect(updateRack(demo, dc.id, { type: 'install', spec: {
        kind: 'switch', model: core.model, label: 'SW', unit,
      } }).error).toBeDefined();
    }
    const refused = updateRack(demo, dc.id, { type: 'resize', units: 9 });
    expect(refused.error).toContain('U12');
    expect(refused.state).toBe(demo);
    const bigger = change({ type: 'resize', units: 42 });
    expect(bigger.sites[0].rackUnits).toBe(42);
    expect(freeUnits(bigger.sites[0].rack!, 42)).toHaveLength(31);
    expect(counts(bigger)).toBe(3);
  });

  it('mantém o modo automático e aceita switches de diferentes densidades', () => {
    let state = addEquipment(blankTopology(), { code: 'DC', name: 'Teste' }).state;
    for (const portCount of [8,16,24,32,48]) {
      state = change({ type: 'install', spec: { kind: 'switch', model: core.model, label: '', portCount } }, state);
      expect(state.sites[0].rack!.at(-1)!.ports).toHaveLength(portCount);
    }
    state = change({ type: 'install', spec: { kind: 'server', model: nas.model, label: '' } }, state);
    expect(rackSize(state.sites[0].rack!)).toBe(12);
    expect(usedUnits(state.sites[0].rack!)).toBe(9);
  });
});

describe('Cabeamento e serviços', () => {
  it('segue o percurso completo nas duas direções e exporta os identificadores', () => {
    const rows = traceRows(dc, pin(app.id, 0));
    expect(rows.map(r => r[4])).toEqual(['NIC 1', 'Trás 5', 'Frente 5', '1', '2', '5']);
    expect(traceRows(dc, pin(core.id, 4)).map(r => r[3])).toEqual(rows.map(r => r[3]).reverse());
    const state = change({ type: 'label', id: panel.id, index: 4, text: '=Teste;"x"' });
    const csv = traceCsv(traceRows(state.sites[0], pin(app.id, 0)));
    expect(csv).toContain("'=Teste;" + '""x""');
    expect(csv).toContain('FW-CORE-05');
    expect(csv.split('\r\n')).toHaveLength(7);
  });

  it('não troca um cabo ocupado nem remove o painel em uso', () => {
    expect(updateRack(demo, dc.id, { type: 'remove', id: panel.id }).error).toContain('cabos');
    const other = { a: pin(nas.id, 1), b: pin(core.id, 4), medium: 'cat6', label: 'test' } as const;
    expect(updateRack(demo, dc.id, { type: 'cable', cable: other }).error).toContain('ocupada');
    const changed = change({ type: 'cable', cable: { ...dc.cables![0], medium: 'om4', label: 'novo' } });
    expect(changed.sites[0].cables).toHaveLength(6);
    expect(counts(changed)).toBe(3);
  });

  it('propaga somente a falha de porta, cabo ou dispositivo presente no caminho', () => {
    const original = counts(demo);
    expect(original).toBe(3);
    for (const j of circuitPath(dc, demo.circuits[0])) {
      const off = change({ type: 'port', id: j.device.id, index: j.index });
      expect(off.circuits.map(c => c.activePath)).toEqual(['down','working','working']);
      expect(counts(off)).toBe(2);
    }
    expect(counts(change({ type: 'port', id: core.id, index: 6 }))).toBe(3);
    expect(counts(change({ type: 'power', id: fw.id }))).toBe(1);
    expect(counts(change({ type: 'power', id: core.id }))).toBe(0);
    const unplugged = change({ type: 'uncable', key: pin(panel.id, 4) });
    expect(counts(unplugged)).toBe(2);
    const restored = change({ type: 'cable', cable: dc.cables![1] }, unplugged);
    expect(counts(restored)).toBe(3);
  });

  it('distingue política, serviço parado, circuito e fibra', () => {
    const rule = { type: 'policy', id: fw.id, service: 'HTTPS' } as const;
    const blocked = change(rule);
    expect(blocked.circuits[0].serviceIssue).toContain('HTTPS');
    expect(blocked.circuits.every(c => c.activePath === 'working')).toBe(true);
    expect(blocked.links[0].status).toBe('up');
    expect(counts(blocked)).toBe(2);
    expect(counts(change(rule, blocked))).toBe(3);
    const stopped = change({ type: 'service', id: db.id }, blocked);
    expect(counts(stopped)).toBe(1);
    expect(stopped.circuits[1].serviceIssue).toContain('parado');
    expect(counts(change({ type: 'policy', id: fw.id, service: 'Backup' }, stopped))).toBe(1);
    expect(counts(demo)).toBe(3);
  });

  it('reserva a porta escolhida no circuito e impede reutilização acidental', () => {
    const input = { ...demo.circuits[0], sourceDevice: core.id, requestedSourcePort: 3, requestedTargetPort: 23 };
    const result = addCircuit(demo, input);
    expect(result.error).toBeUndefined();
    expect(result.state.circuits.at(-1)).toMatchObject({ sourcePort: 3, targetPort: 23 });
    expect(addCircuit(result.state, input).error).toContain('livre');
    expect(addCircuit(demo, { ...input, requestedSourcePort: 4 }).error).toContain('livre');
    expect(updateRack(result.state, dc.id, { type: 'cable', cable: {
      a: pin(nas.id, 1), b: pin(core.id, 3), medium: 'os2', label: 'extra',
    } }).error).toContain('ocupada');
    const stopped = updateRack(result.state, remote.id, { type: 'port', id: remote.rack![0].id, index: 23 }).state;
    expect(stopped.circuits.map(c => c.activePath)).toEqual(['working','working','working','down']);
  });

  it('mantém dois saltos do mesmo switch independentes no laboratório OSPF', () => {
    const lab = applyPresetScenario('protocols');
    const p1 = lab.sites[1];
    const failed = updateRack(lab, p1.id, { type: 'port', id: p1.rack![0].id, index: 0 }).state;
    expect(failed.circuits.map(c => c.activePath)).toEqual(['down','working','working','working','working']);
    expect(measureLink(failed, failed.links[3]).tx).toBe(80);
  });
});
