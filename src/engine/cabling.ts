import type { RackDevice } from './rack';
import type { Circuit, SiteNode } from './types';

export const media = {
  cat6: { label: 'Cat6 UTP', color: '#42d79b' },
  om4: { label: 'Fibra OM4', color: '#50d9ff' },
  os2: { label: 'Fibra OS2', color: '#ffbb55' },
  dac: { label: 'DAC', color: '#bc98ff' },
};
export interface Cable {
  a: string;
  b: string;
  medium: keyof typeof media;
  label: string;
}
export const pin = (id: string, index: number) => id + ':' + index;
export const cableAt = (cables: Cable[], key: string) => cables.find(c => c.a === key || c.b === key);
export const otherPin = (c: Cable, key: string) => c.a === key ? c.b : c.a;

export function jack(rack: RackDevice[], key: string) {
  const [id, n] = key.split(':');
  const device = rack.find(d => d.id === id);
  const index = Number(n);
  const port = device?.ports[index];
  if (device && port && key === pin(device.id, index)) return { device, port, index, key };
}
export type Jack = NonNullable<ReturnType<typeof jack>>;
export function canCable({ device, index }: Jack) {
  return device.kind !== 'optical' && (!['router', 'olt'].includes(device.kind) || index === 1);
}
export function circuitAt(circuits: Circuit[], id: string, index: number) {
  return circuits.find(c => (c.sourceDevice === id && c.sourcePort === index) ||
    (c.targetDevice === id && c.targetPort === index));
}
export function availableSwitchPort(site: SiteNode, device: RackDevice, circuits: Circuit[]) {
  return device.ports.findIndex((p, i) => p.up && !cableAt(site.cables ?? [], pin(device.id, i)) &&
    !circuitAt(circuits, device.id, i));
}

// The patch panel joins front and rear at the same number. The transparent
// firewall bridges 1–2, 3–4, ... . A switch ends an access trace.
export function through(j: Jack) {
  if (j.device.kind === 'patch') return pin(j.device.id, (j.index + 24) % 48);
  if (j.device.kind === 'firewall') return pin(j.device.id, j.index ^ 1);
}

export function trace(site: SiteNode, key: string) {
  const rack = site.rack ?? [];
  const steps: { jack: Jack; via?: Cable }[] = [];
  const seen = new Set<string>();
  let via: Cable | undefined;
  let current = jack(rack, key);
  while (current && !seen.has(current.key)) {
    steps.push({ jack: current, via });
    seen.add(current.key);
    via = via ? undefined : cableAt(site.cables ?? [], current.key);
    const next = via ? otherPin(via, current.key) : through(current);
    if (!next) break;
    current = jack(rack, next);
  }
  return steps;
}

export function accessPath(site: SiteNode, device: RackDevice, port = 0) {
  const index = device.kind === 'router' || device.kind === 'olt' ? 1 : port;
  return trace(site, pin(device.id, index)).map(step => step.jack);
}

export function circuitPath(site: SiteNode, c: Circuit) {
  const source = c.sourceSiteId === site.id;
  const device = site.rack?.find(d => d.id === (source ? c.sourceDevice : c.targetDevice));
  return device ? accessPath(site, device, source ? c.sourcePort : c.targetPort) : [];
}

export const services = ['HTTPS', 'DNS', 'SQL', 'Backup', 'Outros'] as const;
export type Service = typeof services[number];

export function serviceOf(device: RackDevice): Service {
  if (device.kind !== 'server') return 'Outros';
  if (device.model.includes('DNS')) return 'DNS';
  if (device.model.includes('SQL')) return 'SQL';
  if (device.model.includes('NAS')) return 'Backup';
  return 'HTTPS';
}

// A policy drop or stopped service is not LOS and must not trigger 1+1.
export function serviceIssue(sites: SiteNode[], c: Circuit) {
  const devices = sites.flatMap(site => circuitPath(site, c).map(p => p.device));
  const server = devices.find(d => d.kind === 'server');
  const service = server ? serviceOf(server) : 'Outros';
  for (const d of devices) {
    if (d.kind === 'server' && d.stopped) return d.label + ' · serviço ' + serviceOf(d) + ' parado';
    if (d.kind === 'firewall' && d.blocked?.includes(service)) return d.label + ' · firewall bloqueou ' + service;
  }
}

export function traceRows(site: SiteNode, key: string) {
  return trace(site, key).map(({ jack: { device, port }, via }, i) => [
    String(i + 1), site.shortCode, 'U' + device.unit, device.label, port.name, port.label ?? '',
    via ? media[via.medium].label : i === 0 ? 'Origem' : 'Passagem interna',
    via?.label ?? '', device.online && port.up ? 'UP' : 'DOWN',
  ]);
}
export function traceCsv(rows: string[][]) {
  const quote = (value: string) => '"' + (/^\s*[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
  return [['Etapa','POP','Unidade','Equipamento','Porta','Identificação','Meio','Cabo','Estado'], ...rows]
    .map(row => row.map(quote).join(';')).join('\r\n');
}
