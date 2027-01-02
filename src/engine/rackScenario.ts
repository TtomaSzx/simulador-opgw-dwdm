import { pin, type Cable } from './cabling';
import { addCircuit, addOpgwLink } from './networkSimulation';
import { addEquipment, blankTopology, updateRack } from './topologyEditor';
import type { DeviceSpec } from './rack';

export function rackScenario() {
  let state = blankTopology();
  for (const [code, name] of [['DC', 'Datacenter'], ['POP', 'Acesso']]) {
    state = addEquipment(state, { code, name, rackUnits: code === 'DC' ? 12 : 6 }).state;
  }
  const install = (spec: DeviceSpec, id = 'pop-dc') => {
    const result = updateRack(state, id, { type: 'install', spec });
    if (result.error) throw new Error(result.error);
    state = result.state;
  };
  install({ kind: 'patch', model: 'Patch panel · 24 posições', label: 'Patch panel A', unit: 12 });
  install({ kind: 'switch', model: 'DATACOM DM 4380', label: 'Core 01', unit: 11, portCount: 48 });
  install({ kind: 'firewall', model: 'Firewall transparente · 8 portas', label: 'Firewall 01', unit: 10 });
  install({ kind: 'server', model: 'Aplicação HTTPS', label: 'Aplicação', unit: 8 });
  install({ kind: 'server', model: 'Banco de dados SQL', label: 'Banco de dados', unit: 6 });
  install({ kind: 'server', model: 'Backup NAS', label: 'Backup', unit: 2 });
  install({ kind: 'switch', model: 'DATACOM DM 4270', label: 'Acesso 01', unit: 4, portCount: 24 }, 'pop-pop');

  const [panel, core, fw, app, db, nas] = state.sites[0].rack!;
  const patch = (a: string, b: string, medium: Cable['medium'], label: string) => {
    const result = updateRack(state, 'pop-dc', { type: 'cable', cable: { a, b, medium, label } });
    if (result.error) throw new Error(result.error);
    state = result.state;
  };
  patch(pin(app.id, 0), pin(panel.id, 28), 'cat6', 'APP-05');
  patch(pin(panel.id, 4), pin(fw.id, 0), 'cat6', 'LAN-05');
  patch(pin(fw.id, 1), pin(core.id, 4), 'om4', 'FW-CORE-05');
  patch(pin(db.id, 0), pin(fw.id, 2), 'dac', 'DB-03');
  patch(pin(fw.id, 3), pin(core.id, 19), 'om4', 'FW-CORE-20');
  patch(pin(nas.id, 0), pin(core.id, 47), 'os2', 'NAS-48');

  state = addOpgwLink(state, { from: 'pop-dc', to: 'pop-pop', medium: 'adss',
    transmissionLine: 'Datacenter', distanceKm: 75 }).state;
  for (const [i, device] of [app, db, nas].entries()) {
    const result = addCircuit(state, {
      name: device.model, client: 'Serviços do datacenter', vlan: 201 + i, bandwidth: '10G',
      dwdmChannelId: 'ch-21', protectionType: 'unprotected', sourceSiteId: 'pop-dc', targetSiteId: 'pop-pop',
      sourceDevice: device.id, targetDevice: state.sites[1].rack![0].id,
    });
    if (result.error) throw new Error(result.error);
    state = result.state;
  }
  return state;
}
