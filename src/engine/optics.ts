import type { Amplification, OpgwLink } from './types';

export const ampNames = {
  none: 'Sem ganho', edfa: 'EDFA', raman: 'Raman', hybrid: 'EDFA + Raman',
};
export const sensitivity = -32;

// Compare a reference channel launched at 0 dBm. Long corridors are groups
// of identical, regenerated sections. The fault affects just one section.
export function opticalBudget(link: OpgwLink) {
  const sections = link.distanceKm > 200 ? Math.ceil(link.distanceKm / 165) : 1;
  const km = link.distanceKm / sections;
  const mode: Amplification = link.amplification ??
    (km > 165 ? 'hybrid' : km > 120 ? 'edfa' : 'none');
  const nominal = km * link.baseAttenuationDbPerKm + 2;
  // Nominal gain is limited to avoid overcompensation on short sections.
  const raman = mode === 'raman' || mode === 'hybrid' ? Math.min(10, nominal) : 0;
  const edfa = mode === 'edfa' || mode === 'hybrid' ? Math.min(18, nominal - raman) : 0;
  const loss = nominal + link.extraAttenuationDb;
  const rx = edfa + raman - loss;
  const margin = rx - sensitivity;
  // Illustrative quality indicator, not an ASE or nonlinear propagation solver.
  const osnr = Math.max(0, 29 - km * 0.01 - (edfa ? 1.5 : 0)
    + (raman ? 1 : 0) - link.extraAttenuationDb * 0.85);
  return { sections, km, mode, nominal, loss, edfa, raman, rx, margin, osnr };
}

export function calculateLinkMetrics(link: OpgwLink): OpgwLink {
  const b = opticalBudget(link);
  const cut = link.status === 'cut';
  const opticalFailure = !cut && (b.margin < 0 || b.osnr < 12);
  const warning = opticalFailure || link.extraAttenuationDb >= 8 || b.margin < 3 || b.osnr < 16;
  return {
    ...link, amplification: b.mode, opticalFailure,
    status: cut ? 'cut' : warning ? 'degraded' : 'up',
    totalAttenuationDb: Number((b.nominal * b.sections + link.extraAttenuationDb).toFixed(1)),
    estimatedOsnrDb: cut ? undefined : Number(b.osnr.toFixed(1)),
  };
}
