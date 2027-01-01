import { describe, expect, it } from 'vitest';
import { popConnectivity } from './connectivity';
import { measureLink, trafficBand } from './linkMonitor';
import { addOpgwLink, setAmplification, setLinkStatus } from './networkSimulation';
import { applyPresetScenario } from './scenarios';
import { addEquipment, blankTopology } from './topologyEditor';
import type { NetworkState } from './types';

function fiber(state: NetworkState, a: string, b: string, distanceKm = 57) {
  return addOpgwLink(state, { from: 'pop-' + a, to: 'pop-' + b, distanceKm, medium: 'adss',
    transmissionLine: 'Rota ' + state.links.length }).state;
}

function sites(...codes: string[]) {
  return codes.reduce((s, code) => addEquipment(s, { name: code, code }).state, blankTopology());
}

function isolated(state: NetworkState) {
  const pops = popConnectivity(state);
  return state.sites.filter(s => pops.get(s.id)?.status === 'isolated').map(s => s.shortCode);
}

describe('Isolamento óptico', () => {
  it('mantém o anel e isola somente a ponta depois de dois cortes paralelos', () => {
    let state = sites('esp', 'sbr', 'tns', 'orc', 'rbctr', 'rb2dis', 'novo');
    for (const [a, b] of [['rbctr','rb2dis'], ['rb2dis','rbctr'], ['rbctr','sbr'], ['sbr','esp'],
      ['esp','tns'], ['tns','orc'], ['orc','rbctr']]) state = fiber(state, a, b);
    expect(popConnectivity(state).get('pop-novo')?.status).toBe('unlinked');
    expect(isolated(state)).toEqual([]);
    const one = setLinkStatus(state, 'fiber-01', 'cut');
    expect(popConnectivity(one).get('pop-rb2dis')).toMatchObject({ status: 'partial', active: 1, total: 2 });
    expect(isolated(one)).toEqual([]);
    const two = setLinkStatus(one, 'fiber-02', 'cut');
    expect(isolated(two)).toEqual(['RB2DIS']);
    const again = setLinkStatus(two, 'fiber-02', 'cut');
    expect(again.logs.filter(l => l.category === 'POP' && l.severity === 'critical')).toHaveLength(1);
    const repaired = setLinkStatus(two, 'fiber-01', 'up');
    expect(isolated(repaired)).toEqual([]);
    expect(repaired.logs[0]).toMatchObject({ category: 'POP', severity: 'success' });
    expect(isolated(fiber(two, 'rb2dis', 'orc'))).toEqual([]);
  });

  it('identifica uma ilha com tráfego local quando há referência e aceita uma volta alternativa', () => {
    const chain = fiber(fiber(fiber(sites('a','b','c','d'), 'a','b'), 'b','c'), 'd','c');
    const split = setLinkStatus(chain, 'fiber-02', 'cut');
    expect(isolated(split)).toEqual([]);
    const rooted = { ...split, referenceSiteId: 'pop-a' };
    expect(isolated(rooted)).toEqual(['C','D']);
    expect(isolated(fiber(rooted, 'd','a'))).toEqual([]);
    expect(isolated({ ...split, referenceSiteId: 'pop-d' })).toEqual(['A','B']);
  });

  it('distingue alerta com sinal, falha óptica e recuperação por EDFA', () => {
    const state = fiber(sites('a','b'), 'a','b', 140);
    const warning = setLinkStatus(state, 'fiber-01', 'degraded');
    expect(isolated(warning)).toEqual([]);
    const down = setAmplification(warning, 'fiber-01', 'none');
    expect(isolated(down)).toEqual(['A','B']);
    expect(trafficBand(measureLink(down, down.links[0]))).toBe('down');
    expect(isolated(setAmplification(down, 'fiber-01', 'edfa'))).toEqual([]);
  });
});

describe('Cores do mapa', () => {
  it('acompanha a comutação para a proteção e a volta à rota principal', () => {
    const s = applyPresetScenario('adss');
    const bands = (state: NetworkState) => state.links.map(l => trafficBand(measureLink(state, l)));
    expect(bands(s)).toEqual(['low','idle','idle']);
    const cut = setLinkStatus(s, 'fiber-01', 'cut');
    expect(bands(cut)).toEqual(['down','low','low']);
    expect(bands(setLinkStatus(cut, 'fiber-01', 'up'))).toEqual(bands(s));
  });

  it('usa o maior sentido, mesmo sem SNMP, e prioriza LOS até sob sobrecarga', () => {
    const state = fiber(sites('a','b'), 'a','b');
    const band = (rxPercent: number, txPercent = 0, cut = false) => trafficBand(measureLink(state, {
      ...state.links[0], status: cut ? 'cut' : 'up', monitor: { snmpOff: true, test: { capacity: 50, rxPercent, txPercent } },
    }));
    expect(band(0)).toBe('idle');
    expect(band(0.01)).toBe('low');
    expect(band(29.99)).toBe('low');
    expect(band(30,5)).toBe('medium');
    expect(band(0,79.99)).toBe('medium');
    expect(band(0,80)).toBe('high');
    expect(band(120)).toBe('high');
    expect(band(120,120,true)).toBe('down');
  });
});
