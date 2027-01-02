import { describe, expect, it } from 'vitest';
import { measureLink } from './linkMonitor';
import { addCircuit, configureProtocols, setLinkStatus } from './networkSimulation';
import { protocolFlow, startProtocols, type ProtocolConfig } from './protocols';
import { applyPresetScenario } from './scenarios';
import { blankTopology, updateRack } from './topologyEditor';
import type { NetworkState } from './types';

const lab = applyPresetScenario('protocols');
const settings = lab.protocols!;
function change(state: NetworkState, id: number, patch: Partial<ProtocolConfig['interfaces'][string]>) {
  const config = state.protocols!;
  const key = 'cir-custom-' + id;
  return configureProtocols(state, { ...config, interfaces: {
    ...config.interfaces, [key]: { ...config.interfaces[key], ...patch },
  } }, 'Teste');
}
const rates = (s: NetworkState) => s.links.map(l => measureLink(s, l).tx);

describe('Backbone OSPF, MPLS e LDP', () => {
  it('calcula o custo acumulado e usa as operações de rótulo do caminho de três saltos', () => {
    expect(protocolFlow(lab)).toMatchObject({
      route: 'PE1 → P1 → P2 → PE2', cost: 30, delivered: 80,
      operations: ['PUSH 16002', 'SWAP 16002 → 16003', 'POP 16003 · PHP'],
    });
    expect(rates(lab)).toEqual([80,80,80,0,0]);
    const other = change(lab, 1, { cost: 30 });
    expect(protocolFlow(other)).toMatchObject({ route: 'PE1 → P3 → PE2', cost: 40 });
    expect(rates(other)).toEqual([0,0,0,80,80]);
    expect(other.logs[0].message).toContain('PE1 → P3 → PE2');
    expect(settings.interfaces['cir-custom-1'].cost).toBe(10);
  });

  it('preserva IP sem LDP, interrompe MPLS e muda a métrica quando sincronizado', () => {
    const off = change(lab, 2, { ldp: false });
    const flow = protocolFlow(off)!;
    expect(flow.edges[1]).toMatchObject({ full: true, operational: false, metric: 10 });
    expect(flow.problem).toContain('P1–P2');
    expect(rates(off)).toEqual([0,0,0,0,0]);
    expect(rates({ ...off, protocols: { ...off.protocols!, mpls: false } })).toEqual(rates(lab));
    const sync = { ...off, protocols: { ...off.protocols!, sync: true } };
    expect(protocolFlow(sync)!.edges[1].metric).toBe(65535);
    expect(rates(sync)).toEqual([0,0,0,80,80]);
    const last = setLinkStatus(sync, 'fiber-04', 'cut');
    expect(protocolFlow(last)).toMatchObject({ cost: 65555, delivered: 0 });
    expect(rates(change(last, 2, { ldp: true }))).toEqual(rates(lab));
  });

  it('derruba a vizinhança no corte físico e reage a falha de equipamento e reparo', () => {
    const cut = setLinkStatus(lab, 'fiber-01', 'cut');
    expect(protocolFlow(cut)!.edges[0]).toMatchObject({ full: false, operational: false });
    expect(rates(cut)).toEqual([0,0,0,80,80]);
    const down = updateRack(cut, 'pop-p3', { type: 'power', id: 'pop-p3-dev-1' }).state;
    expect(protocolFlow(down)!.problem).toContain('OSPF sem rota');
    expect(rates(down)).toEqual([0,0,0,0,0]);
    expect(down.logs.some(l => l.category === 'MPLS' && l.severity === 'critical')).toBe(true);
    const repaired = setLinkStatus(down, 'fiber-01', 'up');
    expect(rates(repaired)).toEqual(rates(lab));
    expect(repaired.logs.some(l => l.category === 'MPLS' && l.severity === 'success')).toBe(true);
  });

  it('permite desligar somente OSPF, inverter RX/TX e voltar ao tráfego automático', () => {
    const off = change(lab, 3, { ospf: false });
    expect(protocolFlow(off)!.edges[2]).toMatchObject({ full: false, operational: true });
    expect(rates(off)).toEqual([0,0,0,80,80]);
    const reversed = { ...lab, protocols: { ...settings, source: settings.target, target: settings.source } };
    expect(reversed.links.map(l => measureLink(reversed, l).rx)).toEqual(rates(lab));
    expect(rates(reversed)).toEqual([0,0,0,0,0]);
    const original = configureProtocols(lab, undefined, 'Voltar');
    expect(protocolFlow(original)).toBeUndefined();
    expect(startProtocols(original)).toEqual(settings);
    expect(rates(original).every(rate => rate > 0)).toBe(true);
  });

  it('mantém a adjacência quando a proteção 1+1 salva o circuito e respeita a velocidade contratada', () => {
    expect(startProtocols(blankTopology())).toBeUndefined();
    const adss = applyPresetScenario('adss');
    const state = { ...adss, protocols: { ...startProtocols(adss)!, demand: 80 } };
    const cut = setLinkStatus(state, 'fiber-01', 'cut');
    expect(protocolFlow(cut)).toMatchObject({ delivered: 10, cost: 10, operations: ['IP · PHP'] });
    expect(rates(cut)).toEqual([0,10,10]);
    expect(protocolFlow(setLinkStatus(cut, 'fiber-03', 'cut'))!.hops).toHaveLength(0);
  });

  it('separa circuitos paralelos e equipamentos diferentes no mesmo POP', () => {
    const first = lab.circuits[0];
    const parallel = addCircuit(lab, { ...first, name: 'Paralelo', vlan: 900, dwdmChannelId: 'ch-27' }).state;
    const pref = change({ ...parallel, protocols: { ...settings, interfaces: {
      ...settings.interfaces, 'cir-custom-6': { cost: 10, ospf: true, ldp: true },
    } } }, 6, { cost: 2 });
    expect(protocolFlow(pref)!.loads.get(first.id)).toBe(0);
    expect(protocolFlow(pref)!.cost).toBe(22);
    expect(protocolFlow(pref)!.loads.get('cir-custom-6')).toBe(80);
    const split = updateRack(lab, 'pop-p1', { type: 'install', spec: {
      kind: 'switch', model: 'DATACOM DM 4770', label: 'Outro',
    } }).state;
    const circuits = split.circuits.map(c => c.id === first.id ? { ...c, targetDevice: 'pop-p1-dev-2' } : c);
    expect(protocolFlow({ ...split, circuits })!.route).toBe('PE1 → P3 → PE2');
  });
});
