import { describe, it, expect } from 'vitest';
import { measureLink, exampleLoad } from './linkMonitor';
import { contentDelivery, initialPolicy } from './contentDelivery';
import { applyPresetScenario } from './scenarios';
import { setAmplification, setLinkStatus, toggleTransportSession } from './networkSimulation';
import { blankTopology, addEquipment } from './topologyEditor';
import { addOpgwLink } from './networkSimulation';

describe('Monitor do enlace', () => {
  const state = applyPresetScenario('edfa');
  const first = state.links[0];
  const example = { ...first, monitor: { test: exampleLoad } };

  it('mede o sentido mais ocupado e mantém o tráfego quando falha apenas a coleta', () => {
    const m = measureLink(state, { ...example, monitor: { test: exampleLoad, snmpOff: true } });
    expect(m.rx * 1000).toBeCloseTo(488.99);
    expect(m.tx).toBeCloseTo(40.23);
    expect(m.usage).toBeCloseTo(80.46);
    expect(m.snmp).toBe(false);
    expect(m.loss).toBe(0);
    expect(measureLink(state, first).capacity).toBe(220);
  });

  it('limita o tráfego e modela a perda por saturação sem alterar o sinal', () => {
    const m = measureLink(state, { ...first, monitor: { test: { ...exampleLoad, rxPercent: 120 } } });
    expect(m.rx).toBe(50);
    expect(m.usage).toBe(100);
    expect(m.loss).toBeCloseTo(16.67);
    expect(m.budget).toEqual(measureLink(state, first).budget);
  });

  it('varia a carga, inverte os contadores na outra ponta e acompanha a proteção', () => {
    const m = measureLink(state, first);
    const reversed = measureLink(state, { ...first, from: first.to, to: first.from });
    expect(m.rx).toBe(reversed.tx);
    expect(m.tx).toBe(reversed.rx);
    expect(m.tx).not.toBe(measureLink(state, first, undefined, 1).tx);
    const fault = setLinkStatus(state, first.id, 'cut');
    expect(measureLink(fault, fault.links[0])).toMatchObject({
      rx: 0, tx: 0, budget: null, loss: 100, snmp: false, rtt: null,
    });
    expect(measureLink(fault, fault.links[3]).tx).toBeGreaterThan(measureLink(state, state.links[3]).tx);
    expect(measureLink(fault, { ...example, status: 'cut' }).tx).toBe(0);
  });

  it('distingue alerta, falha por margem e restauração', () => {
    const degraded = setLinkStatus(state, state.links[1].id, 'degraded');
    const m = measureLink(degraded, degraded.links[1]);
    expect(m.budget?.rx).toBeCloseTo(-25.4);
    expect(m.warning).toBe(true);
    expect(m.loss).toBe(0);
    const failed = setAmplification(degraded, state.links[1].id, 'none');
    expect(measureLink(failed, failed.links[1])).toMatchObject({ down: true, cut: false, tx: 0 });
    const repaired = setAmplification(failed, state.links[1].id, 'edfa');
    expect(measureLink(repaired, repaired.links[1]).tx).toBeGreaterThan(0);
  });

  it('desconta o cache e transfere a demanda somente para o transporte BGP escolhido', () => {
    const north = applyPresetScenario('peering');
    const flow = contentDelivery(north, initialPolicy(true));
    expect(measureLink(north, north.links[0], flow).tx).toBeCloseTo(2.4);
    expect(measureLink(north, north.links[2], flow).tx).toBe(0);
    const other = toggleTransportSession(north, 'A');
    const next = contentDelivery(other, initialPolicy(false));
    expect(measureLink(other, other.links[0], next).tx).toBe(0);
    expect(measureLink(other, other.links[2], next).tx).toBe(6);
  });

  it('não cria tráfego de serviço num enlace novo sem circuitos', () => {
    const a = addEquipment(blankTopology(), { name: 'A', code: 'A' });
    const b = addEquipment(a.state, { name: 'B', code: 'B' });
    const fresh = addOpgwLink(b.state, { from: 'pop-a', to: 'pop-b', transmissionLine: 'Lab', distanceKm: 90 }).state;
    expect(measureLink(fresh, fresh.links[0])).toMatchObject({ rx: 0, tx: 0, count: 0 });
  });
});
