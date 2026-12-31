import type { SiteNode, SwitchPort } from './types';

// One representative SKU per family. The lab uses a subset of its physical ports.
export const profiles = {
  'DM 4170': { sku: '24GX+12XS', ports: '24 × 1G · 12 × 10G', speeds: ['1G', '10G'] },
  'DM 4270': { sku: '48XS+6CX', ports: '48 × 10G · 6 × 40/100G', speeds: ['10G', '100G'] },
  'DM 4360': { sku: 'Acesso GE', ports: '4 × 1G SFP · 4 × 1G RJ45', speeds: ['1G'] },
  'DM 4370': { sku: 'Acesso 10GE', ports: '8 × 1G · 4 × 10G', speeds: ['1G', '10G'] },
  'DM 4380': { sku: 'Agregação', ports: '12 × 10G · 3 × 40/100G', speeds: ['10G', '100G'] },
  'DM 4770': { sku: '32CX', ports: '32 × 100G · 2 × 10G', speeds: ['10G', '100G'] },
} as const;

export type SwitchModel = keyof typeof profiles;

export function equipSite(site: SiteNode, switchModel: SwitchModel): SiteNode {
  const speeds = profiles[switchModel].speeds;
  // The 32CX has only two native SFP+ ports.
  let remaining10G = switchModel === 'DM 4770' ? 2 : Infinity;
  const ports = site.ports.map((port) => {
    if (port.useModelRate) return { ...port, speed: speeds[speeds.length - 1] };
    // Preserve the requested rate across model changes. A faster port can carry a smaller service.
    const requested = port.requestedSpeed ?? port.speed;
    const speed: SwitchPort['speed'] = speeds.find(s =>
      (s !== '10G' || remaining10G > 0) && parseInt(s) >= parseInt(requested))
      ?? speeds[speeds.length - 1];
    if (speed === '10G') remaining10G--;
    return { ...port, speed, requestedSpeed: requested };
  });
  return { ...site, switchModel, ports };
}
