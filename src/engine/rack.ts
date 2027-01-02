import { accessPath, type Service } from './cabling';
import { profiles, type SwitchModel } from './equipment';
import type { Circuit, SiteNode } from './types';

export const catalog = {
  switch: Object.keys(profiles).map(m => 'DATACOM ' + m),
  olt: ['FiberHome AN6000-2', 'FiberHome AN6000-7', 'FiberHome AN6000-15', 'FiberHome AN6000-17'],
  router: ['Huawei NE40E', 'Huawei NetEngine 8000 M', 'Nokia 7750 SR', 'Nokia 7250 IXR', 'Cisco NCS 540', 'Cisco ASR 9000'],
  server: ['Aplicação HTTPS', 'Servidor DNS', 'Banco de dados SQL', 'Backup NAS'],
  firewall: ['Firewall transparente · 8 portas'],
  patch: ['Patch panel · 24 posições'],
  optical: ['MUX/DEMUX DWDM', 'ROADM DWDM'],
};
export const kinds = { server: 'Servidor', firewall: 'Firewall', patch: 'Patch panel', switch: 'Switch', olt: 'OLT', router: 'Roteador', optical: 'Transporte óptico' };
export type Kind = keyof typeof catalog;
export interface DeviceSpec {
  unit?: number;
  portCount?: number;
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
  ports: { name: string; up: boolean; label?: string }[];
  blocked?: Service[];
  stopped?: boolean;
  wired?: boolean;
}
export function deviceRate(d: DeviceSpec) {
  if (d.kind === 'server' || d.kind === 'firewall' || d.kind === 'olt') return 10;
  if (d.kind !== 'switch') return 100;
  const rates = profiles[d.model.replace('DATACOM ', '') as SwitchModel].speeds;
  return parseInt(rates[rates.length - 1]);
}

export const rackSizes = [6, 9, 12, 16, 18, 24, 32, 36, 42, 48];
export const portCounts = [8, 16, 24, 32, 48];
export function heightOf(d: DeviceSpec) {
  return d.kind === 'server' ? d.model.includes('NAS') ? 4 : 2 : 1;
}
export const topUnit = (d: RackDevice) => d.unit + heightOf(d) - 1;
export const usedUnits = (rack: RackDevice[]) => rack.reduce((sum, d) => sum + heightOf(d), 0);
export function rackSize(rack: RackDevice[], fixed?: number) {
  return fixed ?? Math.ceil(Math.max(6, ...rack.map(topUnit)) / 6) * 6;
}

export function freeUnits(rack: RackDevice[], fixed?: number, height = 1) {
  const size = rackSize(rack, fixed);
  const available = Array.from({ length: size - height + 1 }, (_, i) => i + 1)
    .filter(n => rack.every(d => n + height <= d.unit || n > topUnit(d)));
  if (fixed) return available;
  return available.length ? available.reverse() : [size + 6 - height + 1];
}

export function buildDevice(site: SiteNode, spec: DeviceSpec): RackDevice | string {
  const rack = site.rack ?? [];
  const available = freeUnits(rack, site.rackUnits, heightOf(spec));
  if (!available.length) return 'Sem espaço contínuo. Aumente o rack ou libere posições.';
  if (spec.portCount !== undefined && !portCounts.includes(spec.portCount)) return 'Quantidade de portas inválida.';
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
  const numbered = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
  const names = {
    switch: numbered(spec.portCount ?? 24),
    server: numbered(4).map(n => 'NIC ' + n),
    firewall: numbered(8),
    patch: ['Frente', 'Trás'].flatMap(face => numbered(24).map(n => face + ' ' + n)),
    router: ['LAN', 'WAN'],
    olt: [spec.technology ?? 'GPON', 'Uplink'], optical: ['Cliente', 'Linha'],
  };
  let n = 1;
  while (rack.some(d => d.id === site.id + '-dev-' + n)) n++;
  return { ...spec, unit, label, id: site.id + '-dev-' + n, online: true,
    ports: names[spec.kind].map(name => ({ name, up: true })) };
}

export function endpoint(site: SiteNode | undefined, id?: string) {
  return site?.rack?.find(d => d.id === id && d.kind !== 'optical' && d.kind !== 'patch');
}

export function rackIssue(site: SiteNode, id: string | undefined, vlan: number, gbps: number, transit = false, selectedPort = 0) {
  const devices = site.rack ?? [];
  const terminal = endpoint(site, id);
  const line = devices.find(d => d.kind === 'optical');
  if (!transit && !terminal) return 'Selecione um equipamento de entrega em ' + site.name + '.';
  if (transit && !line) return 'Instale MUX ou ROADM para dar passagem em ' + site.name + '.';
  if (terminal && !transit) {
    const path = accessPath(site, terminal, selectedPort);
    const last = path.at(-1)?.device;
    if (!last) return 'Porta de entrega inválida.';
    if ((terminal.kind !== 'router' || terminal.wired || path.length > 1) && last.kind !== 'switch') {
      return 'Conecte ' + terminal.label + ' a um switch no rack de ' + site.name + '.';
    }
    if (terminal.kind === 'olt' && terminal.vlan !== vlan) return site.name + ' · a OLT usa VLAN ' + terminal.vlan + '.';
    if ((terminal.kind === 'router' || terminal.kind === 'olt') && !terminal.ports[0].up) {
      return terminal.label + ' · ' + terminal.ports[0].name + ' DOWN.';
    }
    for (const { device, port } of path) {
      const prefix = site.name + ' · ' + device.label;
      if (!device.online) return prefix + ' desligado.';
      if (!port.up) return prefix + ' · porta ' + port.name + ' DOWN.';
      if (deviceRate(device) < gbps) return prefix + ' comporta até ' + deviceRate(device) + 'G.';
    }
  }
  if (line && (!line.online || line.ports.some(p => !p.up))) return site.name + ' · ' + line.label + ' indisponível.';
}

export function session(circuit: Circuit, sites: SiteNode[]) {
  const a = endpoint(sites.find(s => s.id === circuit.sourceSiteId), circuit.sourceDevice);
  const b = endpoint(sites.find(s => s.id === circuit.targetSiteId), circuit.targetDevice);
  if (a?.kind !== 'router' || b?.kind !== 'router') return null;
  return { a, b, type: a.asn === b.asn ? 'iBGP' : 'eBGP',
    status: circuit.activePath === 'down' ? 'Down' : 'Established' };
}
