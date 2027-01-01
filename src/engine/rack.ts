import { profiles, type SwitchModel } from './equipment';
import type { Circuit, SiteNode } from './types';

export const catalog = {
  switch: Object.keys(profiles).map(m => 'DATACOM ' + m),
  olt: ['FiberHome AN6000-2', 'FiberHome AN6000-7', 'FiberHome AN6000-15', 'FiberHome AN6000-17'],
  router: ['Huawei NE40E', 'Huawei NetEngine 8000 M', 'Nokia 7750 SR', 'Nokia 7250 IXR', 'Cisco NCS 540', 'Cisco ASR 9000'],
  optical: ['MUX/DEMUX DWDM', 'ROADM DWDM'],
};
export const kinds = { switch: 'Switch', olt: 'OLT', router: 'Roteador', optical: 'Transporte óptico' };
export type Kind = keyof typeof catalog;
export interface DeviceSpec {
  unit?: number;
  kind: Kind;
  model: string;
  label: string;
  vlan?: number;
  technology?: 'GPON' | 'XGS-PON';
  asn?: number;
  uplink?: string;
}
export interface RackDevice extends DeviceSpec {
  unit: number;
  id: string;
  online: boolean;
  ports: { name: string; up: boolean }[];
}
export function deviceRate(d: DeviceSpec) {
  if (d.kind === 'olt') return 10;
  if (d.kind !== 'switch') return 100;
  const rates = profiles[d.model.replace('DATACOM ', '') as SwitchModel].speeds;
  return parseInt(rates[rates.length - 1]);
}

// The teaching rack grows in groups of six. Installed units keep their positions.
export function rackSize(rack: RackDevice[]) {
  return Math.ceil(Math.max(6, ...rack.map(d => d.unit)) / 6) * 6;
}

export function freeUnits(rack: RackDevice[]) {
  const size = rackSize(rack);
  const height = size + (rack.length === size ? 6 : 0);
  return Array.from({ length: height }, (_, i) => height - i)
    .filter(n => !rack.some(device => device.unit === n));
}

export function buildDevice(site: SiteNode, spec: DeviceSpec): RackDevice | string {
  const rack = site.rack ?? [];
  const available = freeUnits(rack);
  const unit = spec.unit ?? available[0];
  if (!available.includes(unit)) return 'Posição indisponível no rack.';
  let label = spec.label.trim();
  const exists = (name: string) => rack.some(d => d.label.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (!label) {
    let index = rack.length + 1;
    do { label = kinds[spec.kind] + ' ' + index++; } while (exists(label));
  }
  if (!catalog[spec.kind]?.includes(spec.model)) return 'Modelo inválido.';
  if (exists(label)) return 'Nome em uso neste POP.';
  if (spec.kind === 'optical' && rack.some(d => d.kind === 'optical')) {
    return 'Este POP já tem um sistema de linha. Remova-o antes de trocar de modelo.';
  }
  if (spec.kind === 'olt' && (!Number.isInteger(spec.vlan) || !spec.vlan || spec.vlan < 1 || spec.vlan > 4094)) {
    return 'Informe uma VLAN de 1 a 4094.';
  }
  if (spec.kind === 'router' && (!Number.isInteger(spec.asn) || !spec.asn || spec.asn < 64512 || spec.asn > 65534)) {
    return 'Para o laboratório, use um AS privado de 64512 a 65534.';
  }
  if (spec.uplink && !rack.some(d => d.kind === 'switch' && d.id === spec.uplink)) return 'Selecione um switch deste POP.';
  const names = {
    switch: ['Cliente', 'Linha'], router: ['LAN', 'WAN'],
    olt: [spec.technology ?? 'GPON', 'Uplink'], optical: ['Cliente', 'Linha'],
  };
  let n = 1;
  while (rack.some(d => d.id === site.id + '-dev-' + n)) n++;
  return { ...spec, unit, label, id: site.id + '-dev-' + n, online: true,
    ports: names[spec.kind].map(name => ({ name, up: true })) };
}

export function endpoint(site: SiteNode | undefined, id?: string) {
  return site?.rack?.find(d => d.id === id && d.kind !== 'optical');
}

export function rackIssue(site: SiteNode, id: string | undefined, vlan: number, gbps: number, transit = false) {
  const devices = site.rack ?? [];
  const terminal = endpoint(site, id);
  const line = devices.find(d => d.kind === 'optical');
  if (!transit && !terminal) return 'Selecione um equipamento de entrega em ' + site.name + '.';
  if (transit && !line) return 'Instale MUX ou ROADM para dar passagem em ' + site.name + '.';
  const via = devices.find(d => d.id === terminal?.uplink);
  if (terminal?.uplink && !via) return 'Switch de acesso ausente em ' + site.name + '.';
  if (terminal?.kind === 'olt' && !via) return 'Conecte a OLT a um switch em ' + site.name + '.';
  if (terminal?.kind === 'olt' && terminal.vlan !== vlan) return site.name + ' · a OLT usa VLAN ' + terminal.vlan + '.';
  for (const d of [terminal, via, line]) {
    if (!d) continue;
    const prefix = site.name + ' · ' + d.label;
    if (!d.online) return prefix + ' desligado.';
    const port = d.ports.find(p => !p.up);
    if (port) return prefix + ' · porta ' + port.name + ' DOWN.';
    if (deviceRate(d) < gbps) return prefix + ' comporta até ' + deviceRate(d) + 'G.';
  }
}

export function session(circuit: Circuit, sites: SiteNode[]) {
  const a = endpoint(sites.find(s => s.id === circuit.sourceSiteId), circuit.sourceDevice);
  const b = endpoint(sites.find(s => s.id === circuit.targetSiteId), circuit.targetDevice);
  if (a?.kind !== 'router' || b?.kind !== 'router') return null;
  return { a, b, type: a.asn === b.asn ? 'iBGP' : 'eBGP',
    status: circuit.activePath === 'down' ? 'Down' : 'Established' };
}
