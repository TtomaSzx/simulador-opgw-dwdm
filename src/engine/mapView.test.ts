import { describe, expect, it } from 'vitest';
import { addEquipment, blankTopology, moveSite } from './topologyEditor';
import { defaultView, dimensions, fitsArea } from './mapView';
import { applyPresetScenario } from './scenarios';
import { measureLink } from './linkMonitor';
import { addOpgwLink, setLinkStatus } from './networkSimulation';

describe('Backbone ADSS', () => {
  const state = applyPresetScenario('adss');
  const [adss, duct, lashed] = state.links;
  it('identifica métodos de instalação e calcula o sinal do enlace principal', () => {
    expect(state.links.map(l => l.medium)).toEqual(['adss', 'underground', 'lashed']);
    expect(state.links.map(l => l.name.split(' ')[0])).toEqual(['ADSS-01', 'SUB-02', 'ESP-03']);
    expect(adss.amplification).toBe('edfa');
    expect(measureLink(state, adss).budget?.rx).toBeCloseTo(-13.4);
    expect(state.links.map(l => measureLink(state, l).count)).toEqual([1, 0, 0]);
  });

  it('protege por dutos e espinado, perde o serviço com corte duplo e restaura', () => {
    const cut = setLinkStatus(state, adss.id, 'cut');
    expect(cut.circuits[0].currentLinkIds).toEqual([duct.id, lashed.id]);
    expect(cut.links.map(l => measureLink(cut, l).count)).toEqual([0, 1, 1]);
    const down = setLinkStatus(cut, lashed.id, 'cut');
    expect(down.circuits[0].activePath).toBe('down');
    expect(setLinkStatus(down, adss.id, 'up').circuits[0].activePath).toBe('working');
  });

  it('aplica o coeficiente escolhido à fibra cadastrada sem impor perda por instalação', () => {
    const input = { from: adss.from, to: adss.to, transmissionLine: 'Lab', distanceKm: 140 };
    for (const medium of ['adss', 'underground', 'lashed'] as const) {
      const result = addOpgwLink(state, { ...input, medium, attenuation: 0.23 });
      expect(measureLink(result.state, result.state.links.at(-1)!).budget?.rx).toBeCloseTo(-16.2);
    }
    for (const attenuation of [NaN, 0, -1, Infinity]) {
      expect(addOpgwLink(state, { ...input, attenuation }).error).toBeDefined();
    }
  });
});

describe('Área de desenho', () => {
  it('cresce ao instalar muitos POPs e mantém todas as posições sem sobreposição', () => {
    let state = blankTopology();
    for (let i = 0; i < 100; i++) {
      const result = addEquipment(state, { code: 'P' + i, name: 'POP ' + i });
      expect(result.error).toBeUndefined();
      state = result.state;
    }
    const area = state.mapView!.area;
    expect(area).toBeGreaterThan(0);
    expect(fitsArea(state.sites, area)).toBe(true);
    expect(fitsArea(state.sites, 0)).toBe(false);
    state.sites.forEach((a, i) => {
      expect(state.sites.slice(i + 1).some(b => Math.abs(a.x - b.x) < 125 && Math.abs(a.y - b.y) < 108)).toBe(false);
    });
  });

  it('permite mover para além do desenho original sem alterar o transporte', () => {
    const original = applyPresetScenario('adss');
    const state = { ...original, mapView: { ...defaultView, area: 2, zoom: 150 } };
    expect(dimensions(2)).toEqual({ width: 1800, height: 840 });
    const moved = moveSite(state, 'pop-b', 1510, 685);
    expect(moved.sites[1]).toMatchObject({ x: 1510, y: 685 });
    expect(moved.links).toBe(original.links);
    expect(moved.circuits).toBe(original.circuits);
    expect(moved.mapView).toEqual(state.mapView);
  });
});
