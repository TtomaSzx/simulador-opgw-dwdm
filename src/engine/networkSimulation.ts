import { protocolFlow, type ProtocolConfig } from './protocols';
import { popConnectivity } from './connectivity';
import { media } from './fiberMedia';
import { availableSwitchPort, cableAt, circuitAt, pin, serviceIssue } from './cabling';
import { endpoint, rackIssue } from './rack';
import { equipSite, type SwitchModel } from './equipment';
import { ampNames, calculateLinkMetrics } from './optics';
import { bestNorthRoute } from './north';
import type { Amplification } from './types';
export { calculateLinkMetrics } from './optics';
import type {
  Circuit,
  NetworkLogEntry,
  NetworkState,
  OpgwLink,
  SiteNode,
} from './types';

function formatTimestamp(): string {
  const now = new Date();
  return now.toTimeString().slice(0, 8);
}

export function createLogEntry(
  severity: NetworkLogEntry['severity'],
  category: NetworkLogEntry['category'],
  message: string
): NetworkLogEntry {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: formatTimestamp(),
    severity,
    category,
    message,
  };
}

export function findLinkBetween(
  links: OpgwLink[],
  siteA: string,
  siteB: string,
  id?: string
): OpgwLink | undefined {
  return links.find(
    (l) => (!id || l.id === id) && ((l.from === siteA && l.to === siteB) || (l.from === siteB && l.to === siteA))
  );
}

export function getRouteLinks(route: string[], links: OpgwLink[], ids?: string[]): OpgwLink[] {
  const result: OpgwLink[] = [];
  for (let i = 0; i < route.length - 1; i++) {
    const link = findLinkBetween(links, route[i], route[i + 1], ids?.[i]);
    if (link) result.push(link);
  }
  return result;
}

export function routeUsesLink(route: string[], linkId: string, links: OpgwLink[], ids?: string[]): boolean {
  return getRouteLinks(route, links, ids).some((l) => l.id === linkId);
}

function recordIsolation(before: NetworkState, after: NetworkState): NetworkState {
  const previous = popConnectivity(before);
  const current = popConnectivity(after);
  const entries: NetworkLogEntry[] = [];
  for (const site of after.sites) {
    const pop = current.get(site.id)!;
    const isolated = pop.status === 'isolated';
    if (isolated === (previous.get(site.id)?.status === 'isolated')) continue;
    entries.push(createLogEntry(isolated ? 'critical' : 'success', 'POP',
      'POP ' + site.shortCode + (isolated ? ' · ' : ' · Conectividade restabelecida · ') + pop.detail));
  }
  return entries.length ? { ...after, logs: [...entries, ...after.logs].slice(0, 60) } : after;
}

export function setAmplification(state: NetworkState, linkId: string, mode: Amplification) {
  const link = state.links.find(l => l.id === linkId);
  if (!link || link.status === 'cut' || mode === link.amplification) return state;
  return recordIsolation(state, recalculateNetworkState({
    ...state,
    links: state.links.map(l => l.id === linkId ? { ...l, amplification: mode } : l),
    logs: [createLogEntry('info', 'DWDM', link.name + ' · ' + ampNames[mode]), ...state.logs],
  }));
}

export function setSwitchModel(state: NetworkState, siteId: string, model: SwitchModel) {
  const site = state.sites.find(s => s.id === siteId);
  if (!site || site.switchModel === model) return state;
  return recalculateNetworkState({
    ...state,
    sites: state.sites.map(s => s.id === siteId ? equipSite(s, model) : s),
    logs: [createLogEntry('info', 'SWITCH', site.name + ' · DATACOM ' + model), ...state.logs],
  });
}

export function calculateRouteLatencyMs(route: string[], links: OpgwLink[], ids?: string[]): number {
  const routeLinks = getRouteLinks(route, links, ids);
  const totalKm = routeLinks.reduce((sum, l) => sum + l.distanceKm, 0);
  // ~5 microseconds per km in optical fiber
  return Number((totalKm * 0.005).toFixed(totalKm < 2 ? 4 : 2));
}

export function checkSiteSwitchForCircuit(
  site: SiteNode,
  vlan: number,
  bandwidth: Circuit['bandwidth'] = '1G'
): { ok: boolean; reason?: string } {
  const matchingPorts = site.ports.filter((p) => p.vlans.includes(vlan));
  if (matchingPorts.length === 0) {
    return {
      ok: false,
      reason: `VLAN ${vlan} não configurada no switch de ${site.name}.`,
    };
  }

  const activeClientOrAccess = matchingPorts.some((p) => p.status === 'up' && !p.dwdmChannelId);
  const activeDwdmUplink = matchingPorts.some((p) => p.status === 'up' && Boolean(p.dwdmChannelId));

  if (!activeClientOrAccess) {
    return {
      ok: false,
      reason: `Porta de cliente (VLAN ${vlan}) desligada em ${site.name}.`,
    };
  }

  if (!activeDwdmUplink) {
    return {
      ok: false,
      reason: `Uplink Trunk para DWDM (VLAN ${vlan}) indisponível em ${site.name}.`,
    };
  }

  const compatible = matchingPorts.filter(p =>
    p.status === 'up' && bandwidthToGbps(p.speed) >= bandwidthToGbps(bandwidth));
  if (!compatible.some(p => p.dwdmChannelId) || !compatible.some(p => !p.dwdmChannelId)) {
    return { ok: false, reason: site.name + ' · DATACOM ' + site.switchModel +
      ' sem par de portas compatível com ' + bandwidth + ' na VLAN ' + vlan + '.' };
  }

  // Check OLT PON ports if this VLAN is an OLT service VLAN
  if (site.olt) {
    const oltPortsForVlan = site.olt.ports.filter((p) => p.serviceVlan === vlan);
    if (oltPortsForVlan.length && site.ports.some(port => port.oltUplink) &&
        !compatible.some(port => port.oltUplink)) {
      return { ok: false, reason: 'Uplink da OLT indisponível para a VLAN ' + vlan + ' em ' + site.name + '.' };
    }
    if (oltPortsForVlan.length > 0 && !oltPortsForVlan.some((p) => p.status === 'up')) {
      return {
        ok: false,
        reason: `Porta PON da OLT (VLAN ${vlan}) desligada em ${site.name}.`,
      };
    }
  }

  // Check Router L3 interfaces if this VLAN has a routed subinterface
  if (site.router) {
    const routerIfacesForVlan = site.router.interfaces.filter((i) => i.vlan === vlan);
    if (routerIfacesForVlan.length > 0 && !routerIfacesForVlan.some((i) => i.status === 'up')) {
      return {
        ok: false,
        reason: `Interface L3 do Roteador (VLAN ${vlan}) desligada em ${site.name}.`,
      };
    }
  }

  return { ok: true };
}

export function checkRouteHealth(
  route: string[],
  circuit: Circuit,
  sites: SiteNode[],
  links: OpgwLink[],
  ids?: string[]
): { ok: boolean; reason?: string; warning?: string } {
  if (route.length < 2 || (ids && ids.length !== route.length - 1)) {
    return { ok: false, reason: 'Rota inválida.' };
  }

  // Validate that route endpoints match circuit source and target (either direction)
  const first = route[0];
  const last = route[route.length - 1];
  const matchesForward = first === circuit.sourceSiteId && last === circuit.targetSiteId;
  const matchesReverse = first === circuit.targetSiteId && last === circuit.sourceSiteId;
  if (!matchesForward && !matchesReverse) {
    return {
      ok: false,
      reason: `Terminais da rota (${first} → ${last}) incompatíveis com o circuito (${circuit.sourceSiteId} ↔ ${circuit.targetSiteId}).`,
    };
  }

  const degradedWarnings: string[] = [];

  // Check the exact fiber chosen for each hop.
  for (let i = 0; i < route.length - 1; i++) {
    const link = findLinkBetween(links, route[i], route[i + 1], ids?.[i]);
    if (!link) {
      return { ok: false, reason: `Enlace ausente entre ${route[i]} e ${route[i + 1]}.` };
    }
    if (link.status === 'cut') {
      return { ok: false, reason: `Rompimento de fibra em ${link.name} (LOS).` };
    }
    const evaluated = calculateLinkMetrics(link);
    if (evaluated.opticalFailure) {
      return { ok: false, reason: 'Sinal fora do limite de RX ou OSNR em ' + link.name + '.' };
    }
    if (evaluated.status === 'degraded') {
      degradedWarnings.push(
        `Atenuação elevada em ${link.name} (OSNR estimado: ${evaluated.estimatedOsnrDb} dB).`
      );
    }
  }

  if (circuit.switchedTransit) {
    for (const id of route.slice(1, -1)) {
      const site = sites.find(s => s.id === id);
      const ports = site?.ports.filter(p => p.status === 'up' && p.vlans.includes(circuit.vlan)
        && bandwidthToGbps(p.speed) >= bandwidthToGbps(circuit.bandwidth));
      if (!ports || ports.length < 2) {
        return { ok: false, reason: 'Trânsito L2 indisponível em ' + site?.name +
          ' · confira portas ' + circuit.bandwidth + ' e VLAN ' + circuit.vlan + '.' };
      }
    }
  }

  for (const site of sites) {
    if (!site.rack || !route.includes(site.id)) continue;
    const from = site.id === circuit.sourceSiteId;
    const to = site.id === circuit.targetSiteId;
    const error = rackIssue(site, from ? circuit.sourceDevice : circuit.targetDevice, circuit.vlan,
      bandwidthToGbps(circuit.bandwidth), !from && !to, from ? circuit.sourcePort : circuit.targetPort);
    if (error) return { ok: false, reason: error };
  }
  // Check L2 Switch ports and VLANs at ingress and egress sites
  const sourceSite = sites.find((s) => s.id === circuit.sourceSiteId);
  const targetSite = sites.find((s) => s.id === circuit.targetSiteId);

  if (sourceSite && !sourceSite.rack) {
    const srcCheck = checkSiteSwitchForCircuit(sourceSite, circuit.vlan, circuit.bandwidth);
    if (!srcCheck.ok) return srcCheck;
  }

  if (targetSite && !targetSite.rack) {
    const dstCheck = checkSiteSwitchForCircuit(targetSite, circuit.vlan, circuit.bandwidth);
    if (!dstCheck.ok) return dstCheck;
  }

  return {
    ok: true,
    warning: degradedWarnings.length > 0 ? degradedWarnings.join(' ') : undefined,
  };
}

function protocolEvents(before: NetworkState, after: NetworkState, action?: string) {
  const flow = protocolFlow(after);
  if (!flow) return after;
  const prior = protocolFlow(before);
  const changed = !prior || prior.cost !== flow.cost || prior.problem !== flow.problem ||
    prior.hops.map(h => h.edge.circuit.id).join('/') !== flow.hops.map(h => h.edge.circuit.id).join('/');
  if (!action && !changed) return after;
  const summary = flow.route ? flow.route + ' · custo ' + flow.cost : '';
  const detail = flow.problem || (flow.config.mpls ? 'MPLS' : 'IP') + ' · ' + flow.delivered + ' Gb/s';
  const entry = createLogEntry(flow.problem ? 'critical' : prior?.problem ? 'success' : 'info',
    flow.config.mpls ? 'MPLS' : 'OSPF', [action, summary, detail].filter(Boolean).join(' · '));
  return { ...after, logs: [entry, ...after.logs].slice(0, 60) };
}

export function configureProtocols(state: NetworkState, protocols: ProtocolConfig | undefined, action: string): NetworkState {
  if (!protocols) return {
    ...state, protocols, savedProtocols: state.protocols,
    logs: [createLogEntry('info', 'OSPF', action), ...state.logs].slice(0, 60),
  };
  return protocolEvents(state, { ...state, protocols, savedProtocols: undefined }, action);
}

export function recalculateNetworkState(state: NetworkState): NetworkState {
  const updatedLinks = state.links.map(calculateLinkMetrics);
  const newLogs = [...state.logs];

  const updatedCircuits = state.circuits.map((circuit) => {
    const prevActive = circuit.activePath;
    const primaryRoute = circuit.maneuveredPath ?? circuit.workingPath;
    const primaryIds = circuit.maneuveredPath ? circuit.maneuveredLinkIds : circuit.workingLinkIds;
    const primaryCheck = checkRouteHealth(primaryRoute, circuit, state.sites, updatedLinks, primaryIds);

    if (primaryCheck.ok) {
      const nextActive: Circuit['activePath'] = circuit.maneuveredPath ? 'maneuver' : 'working';
      if (prevActive === 'protection' && nextActive === 'working') {
        newLogs.unshift(
          createLogEntry(
            'success',
            'PROTEÇÃO',
            `${circuit.name}: rota principal restaurada; tráfego normalizado.`
          )
        );
      } else if (prevActive === 'down') {
        newLogs.unshift(
          createLogEntry('success', 'CIRCUITO', `${circuit.name}: conectividade restabelecida.`)
        );
      }
      return {
        ...circuit,
        activePath: nextActive,
        currentRoute: primaryRoute,
        currentLinkIds: primaryIds,
        latencyMs: calculateRouteLatencyMs(primaryRoute, updatedLinks, primaryIds),
        downReason: primaryCheck.warning,
      };
    }

    // Primary failed — check 1+1 protection
    if (circuit.protectionType === '1+1') {
      // If a planned cutover selected the reserve, the original working fiber is now the fallback.
      const swapped = circuit.maneuveredPath && sameLinks(
        routeIds(primaryRoute, updatedLinks, primaryIds),
        routeIds(circuit.protectionPath, updatedLinks, circuit.protectionLinkIds)
      );
      const fallback = swapped ? circuit.workingPath : circuit.protectionPath;
      const fallbackIds = swapped ? circuit.workingLinkIds : circuit.protectionLinkIds;
      const protCheck = checkRouteHealth(fallback, circuit, state.sites, updatedLinks, fallbackIds);
      if (protCheck.ok) {
        if (prevActive !== 'protection') {
          newLogs.unshift(
            createLogEntry(
              'warning',
              'PROTEÇÃO',
              `${circuit.name}: comutação automática 1+1 simulada (~18 ms, ref. < 50 ms) para rota de proteção (${primaryCheck.reason}).`
            )
          );
        }
        return {
          ...circuit,
          activePath: 'protection' as const,
          currentRoute: fallback,
          currentLinkIds: fallbackIds,
          latencyMs: calculateRouteLatencyMs(fallback, updatedLinks, fallbackIds),
          switchoverTimeMs: 18,
          downReason: protCheck.warning
            ? `${primaryCheck.reason} | ${protCheck.warning}`
            : primaryCheck.reason,
        };
      }
    }

    // Both failed or unprotected
    if (prevActive !== 'down') {
      newLogs.unshift(
        createLogEntry(
          'critical',
          'CIRCUITO',
          `${circuit.name}: circuito INTERROMPIDO — ${primaryCheck.reason}`
        )
      );
    }

    return {
      ...circuit,
      activePath: 'down' as const,
      currentRoute: [],
      currentLinkIds: [],
      latencyMs: 0,
      downReason: primaryCheck.reason,
    };
  });

  for (const c of updatedCircuits) {
    if (!c.sourceDevice && !c.targetDevice) continue;
    const issue = serviceIssue(state.sites, c);
    if (issue !== c.serviceIssue) {
      const message = issue ?? 'restrição de serviço removida';
      newLogs.unshift(createLogEntry(issue ? 'warning' : 'info', 'POP', c.name + ' · ' + message));
      c.serviceIssue = issue;
    }
  }
  const updatedSites = state.sites.map((site) => {
    if (!site.router) return site;
    const hasLocalInterfaceUp = site.router.interfaces.some((i) => i.status === 'up');
    const updatedPeers = site.router.bgpPeers.map((peer) => {
      const peerReachable =
        !peer.disabled && hasLocalInterfaceUp &&
        updatedCircuits.some(
          (c) =>
            c.activePath !== 'down' &&
            (!peer.transportId || peer.transportId === c.id) &&
            c.currentRoute.includes(site.id) &&
            c.currentRoute.includes(peer.peerSiteId)
        );
      return {
        ...peer,
        status: peerReachable ? ('Established' as const) : ('Down' as const),
      };
    });
    return {
      ...site,
      router: {
        ...site.router,
        bgpPeers: updatedPeers,
      },
    };
  });

  const before = bestNorthRoute(state);
  const after = bestNorthRoute({ ...state, sites: updatedSites, circuits: updatedCircuits });
  if (before?.id !== after?.id) {
    newLogs.unshift(createLogEntry(after ? 'info' : 'critical', 'ROTEADOR',
      'BGP · 203.0.113.0/24 · ' + (before?.id ?? 'sem rota') + ' → ' +
      (after ? after.circuit.name + ' (custo ' + after.cost + ')' : 'sem rota disponível')));
  }
  return protocolEvents(state, {
    ...state,
    sites: updatedSites,
    links: updatedLinks,
    circuits: updatedCircuits,
    logs: newLogs.slice(0, 60),
  });
}

export function toggleTransportSession(state: NetworkState, transportId: string) {
  const session = state.sites.find(s => s.id === 'sp')?.router?.bgpPeers
    .find(p => p.transportId === transportId);
  if (!session) return state;
  const disabled = !session.disabled;
  const sites = state.sites.map(site => {
    if (!site.router) return site;
    const bgpPeers = site.router.bgpPeers.map(p =>
      p.transportId === transportId ? { ...p, disabled } : p);
    return { ...site, router: { ...site.router, bgpPeers } };
  });
  const message = 'Sessão iBGP ' + transportId + (disabled ? ' desativada' : ' habilitada') +
    ' sem alteração na fibra.';
  return recalculateNetworkState({ ...state, sites,
    logs: [createLogEntry(disabled ? 'warning' : 'info', 'ROTEADOR', message), ...state.logs] });
}

export function setLinkStatus(
  state: NetworkState,
  linkId: string,
  status: OpgwLink['status']
): NetworkState {
  const target = state.links.find((l) => l.id === linkId);
  if (!target || (target.status === 'cut' && status === 'degraded')) return state;

  const extraAttenuationDb = status === 'degraded' ? 12 : status === 'up' ? 0 : target.extraAttenuationDb;
  const logMsg =
    status === 'cut'
      ? `Alarme LOS: rompimento simulado no cabo ${target.name} (${target.transmissionLine}).`
      : status === 'degraded'
        ? `Alerta óptico: atenuação elevada (+12 dB) em ${target.name}.`
        : `Enlace ${target.name} com perda extra removida. Confira a margem óptica.`;

  const severity = status === 'cut' ? 'critical' : status === 'degraded' ? 'warning' : 'success';

  const nextState: NetworkState = {
    ...state,
    links: state.links.map((l) =>
      l.id === linkId ? { ...l, status, extraAttenuationDb } : l
    ),
    logs: [createLogEntry(severity, target.medium && target.medium !== 'opgw' ? 'FIBRA' : 'OPGW', logMsg), ...state.logs],
  };

  return recordIsolation(state, recalculateNetworkState(nextState));
}

export function toggleSwitchPortStatus(
  state: NetworkState,
  siteId: string,
  portId: string
): NetworkState {
  const site = state.sites.find((s) => s.id === siteId);
  const port = site?.ports.find((p) => p.id === portId);
  if (!site || !port) return state;

  const nextStatus = port.status === 'up' ? 'down' : 'up';
  const nextState: NetworkState = {
    ...state,
    sites: state.sites.map((s) =>
      s.id === siteId
        ? {
            ...s,
            ports: s.ports.map((p) => (p.id === portId ? { ...p, status: nextStatus } : p)),
          }
        : s
    ),
    logs: [
      createLogEntry(
        nextStatus === 'down' ? 'warning' : 'success',
        'SWITCH',
        `${site.name} · Porta ${port.name} (${port.connectedTo}) alterada para ${nextStatus.toUpperCase()}.`
      ),
      ...state.logs,
    ],
  };

  return recalculateNetworkState(nextState);
}

export function togglePortVlan(
  state: NetworkState,
  siteId: string,
  portId: string,
  vlan: number
): NetworkState {
  const site = state.sites.find((s) => s.id === siteId);
  const port = site?.ports.find((p) => p.id === portId);
  if (!site || !port) return state;

  const hasVlan = port.vlans.includes(vlan);
  const nextVlans = hasVlan
    ? port.vlans.filter((v) => v !== vlan)
    : [...port.vlans, vlan].sort((a, b) => a - b);

  const nextState: NetworkState = {
    ...state,
    sites: state.sites.map((s) =>
      s.id === siteId
        ? {
            ...s,
            ports: s.ports.map((p) => (p.id === portId ? { ...p, vlans: nextVlans } : p)),
          }
        : s
    ),
    logs: [
      createLogEntry(
        hasVlan ? 'warning' : 'info',
        'SWITCH',
        `${site.name} · Porta ${port.name}: VLAN ${vlan} ${hasVlan ? 'removida' : 'adicionada'}.`
      ),
      ...state.logs,
    ],
  };

  return recalculateNetworkState(nextState);
}

export interface AlternateRouteOption {
  label: string;
  path: string[];
  linkIds: string[];
  distanceKm: number;
  isHealthy: boolean;
}

export function routeIds(path: string[], links: OpgwLink[], ids?: string[]) {
  return ids ?? getRouteLinks(path, links).map(l => l.id);
}

export function sameLinks(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

interface PhysicalRoute { path: string[]; linkIds: string[] }

function discoverSimplePaths(source: string, target: string, links: OpgwLink[]): PhysicalRoute[] {
  const found: (PhysicalRoute & { km: number })[] = [];
  const visit = (node: string, path: string[], linkIds: string[], km: number) => {
    if (path.length > 5 || found.length >= 128) return;
    if (node === target) {
      found.push({ path, linkIds, km });
      return;
    }
    for (const link of links) {
      const next = node === link.from ? link.to : node === link.to ? link.from : undefined;
      if (next && !path.includes(next)) {
        visit(next, [...path, next], [...linkIds, link.id], km + link.distanceKm);
      }
    }
  };
  visit(source, [source], [], 0);
  return found.sort((a, b) => a.km - b.km).slice(0, 8);
}

export function getAvailableRoutesForCircuit(
  state: NetworkState,
  circuitId: string
): AlternateRouteOption[] {
  const circuit = state.circuits.find((c) => c.id === circuitId);
  if (!circuit) return [];

  const candidates: (PhysicalRoute & { label: string })[] = [];
  const seenKeys = new Set<string>();
  const pushCandidate = (label: string, path: string[], ids?: string[]) => {
    const linkIds = routeIds(path, state.links, ids);
    const key = JSON.stringify(linkIds);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({ label, path, linkIds });
  };

  if (circuit.sourceSiteId === 'sp' && circuit.targetSiteId === 'rj') {
    pushCandidate('Transporte Norte (OPGW Vale 500kV)', ['sp', 'cps', 'sjc', 'rj']);
    pushCandidate('Transporte Sul (OPGW Anel Litoral)', ['sp', 'sts', 'rj']);
    pushCandidate('Transporte Transversal (SP → CPS → STS → RJ)', ['sp', 'cps', 'sts', 'rj']);
  } else if (circuit.sourceSiteId === 'cps' && circuit.targetSiteId === 'sjc') {
    pushCandidate('Transporte Direto Vale (CPS → SJC)', ['cps', 'sjc']);
    pushCandidate('Transporte Anel Sul (CPS → STS → RJ → SJC)', ['cps', 'sts', 'rj', 'sjc']);
  } else if (circuit.sourceSiteId === 'sts' && circuit.targetSiteId === 'cps') {
    pushCandidate('Transporte Transversal Direto (STS → CPS)', ['sts', 'cps']);
    pushCandidate('Transporte via SP-Centro (STS → SP → CPS)', ['sts', 'sp', 'cps']);
  }

  // Include provisioned paths even for chains longer than the discovery depth.
  pushCandidate('Rota principal', circuit.workingPath, circuit.workingLinkIds);
  if (circuit.protectionType === '1+1') pushCandidate('Proteção 1+1', circuit.protectionPath, circuit.protectionLinkIds);

  const discovered = discoverSimplePaths(circuit.sourceSiteId, circuit.targetSiteId, state.links);
  const siteMap = new Map(state.sites.map((s) => [s.id, s]));
  for (const { path, linkIds } of discovered) {
    const readable = path.map((id) => siteMap.get(id)?.shortCode ?? id.toUpperCase()).join(' → ');
    pushCandidate(`Rota (${readable})`, path, linkIds);
  }

  return candidates.map((cand) => {
    const routeLinks = getRouteLinks(cand.path, state.links, cand.linkIds);
    const distanceKm = routeLinks.reduce((sum, l) => sum + l.distanceKm, 0);
    const health = checkRouteHealth(cand.path, circuit, state.sites, state.links, cand.linkIds);
    return {
      ...cand,
      label: cand.label + ' · ' + routeLinks.map(linkCode).join(' / '),
      distanceKm,
      isHealthy: health.ok,
    };
  });
}

export function startManeuver(
  state: NetworkState,
  circuitId: string,
  targetPath: string[],
  targetTransportLabel: string,
  targetLinkIds?: string[]
): NetworkState {
  const circuit = state.circuits.find((c) => c.id === circuitId);
  if (!circuit) return state;

  const health = checkRouteHealth(targetPath, circuit, state.sites, state.links, targetLinkIds);
  const validationMessage = !health.ok
    ? `Bloqueio na rota destino: ${health.reason}`
    : health.warning
      ? `Rota destino disponível com alerta óptico estimado (${targetPath.join(' → ')}): ${health.warning}`
      : `Rota destino íntegra (${targetPath.join(' → ')}). OSNR estimado e VLAN ${circuit.vlan} verificados.`;

  const nextState: NetworkState = {
    ...state,
    activeManeuver: {
      circuitId,
      targetPath,
      targetLinkIds,
      targetTransportLabel,
      step: 1,
      completed: false,
      validationOk: health.ok,
      validationMessage,
    },
    logs: [
      createLogEntry(
        health.ok ? (health.warning ? 'warning' : 'info') : 'critical',
        'MANOBRA',
        `Iniciada manobra programada do circuito "${circuit.name}" para ${targetTransportLabel}.`
      ),
      ...state.logs,
    ],
  };

  return nextState;
}

export function advanceManeuverStep(state: NetworkState): NetworkState {
  const maneuver = state.activeManeuver;
  if (!maneuver || maneuver.completed) return state;

  const circuit = state.circuits.find((c) => c.id === maneuver.circuitId);
  if (!circuit) return state;

  if (maneuver.step === 1) {
    if (!maneuver.validationOk) return state;
    return {
      ...state,
      activeManeuver: { ...maneuver, step: 2 },
      logs: [
        createLogEntry(
          'info',
          'MANOBRA',
          `[Etapa 2/4] Pré-provisionamento simulado em paralelo para canal DWDM e VLAN ${circuit.vlan} (make-before-break).`
        ),
        ...state.logs,
      ],
    };
  }

  if (maneuver.step === 2) {
    // Re-validate right before cutover so failures after step 1 block the migration
    const cutoverHealth = checkRouteHealth(
      maneuver.targetPath,
      circuit,
      state.sites,
      state.links,
      maneuver.targetLinkIds
    );
    if (!cutoverHealth.ok) {
      return {
        ...state,
        activeManeuver: {
          ...maneuver,
          validationOk: false,
          validationMessage: `Cutover abortado: ${cutoverHealth.reason}`,
        },
        logs: [
          createLogEntry(
            'critical',
            'MANOBRA',
            `[Etapa 3/4] Cutover ABORTADO para "${circuit.name}": ${cutoverHealth.reason}`
          ),
          ...state.logs,
        ],
      };
    }

    // Cutover: migrate active traffic to targetPath
    const isReturningToOriginal =
      sameLinks(routeIds(maneuver.targetPath, state.links, maneuver.targetLinkIds),
        routeIds(circuit.workingPath, state.links, circuit.workingLinkIds));

    const updatedCircuits = state.circuits.map((c) =>
      c.id === circuit.id
        ? {
            ...c,
            maneuveredLinkIds: isReturningToOriginal ? undefined : maneuver.targetLinkIds,
            maneuveredPath: isReturningToOriginal ? undefined : maneuver.targetPath,
          }
        : c
    );

    const cutoverMsg = cutoverHealth.warning
      ? `[Etapa 3/4] Cutover simulado: "${circuit.name}" migrado para ${maneuver.targetTransportLabel} com alerta (${cutoverHealth.warning})`
      : `[Etapa 3/4] Cutover simulado: "${circuit.name}" migrado para ${maneuver.targetTransportLabel} (make-before-break).`;

    const withCutover = recalculateNetworkState({
      ...state,
      circuits: updatedCircuits,
      activeManeuver: {
        ...maneuver,
        step: 3,
        validationOk: true,
        validationMessage: cutoverHealth.warning
          ? `Cutover concluído com alerta óptico estimado: ${cutoverHealth.warning}`
          : `Cutover simulado concluído para ${maneuver.targetTransportLabel}.`,
      },
      logs: [
        createLogEntry(cutoverHealth.warning ? 'warning' : 'success', 'MANOBRA', cutoverMsg),
        ...state.logs,
      ],
    });
    return withCutover;
  }

  if (maneuver.step === 3) {
    return {
      ...state,
      activeManeuver: { ...maneuver, step: 4, completed: true },
      logs: [
        createLogEntry(
          'success',
          'MANOBRA',
          `[Etapa 4/4] Manobra concluída! Transporte anterior liberado para manutenção.`
        ),
        ...state.logs,
      ],
    };
  }

  return state;
}

export function cancelManeuver(state: NetworkState): NetworkState {
  if (!state.activeManeuver) return state;
  return {
    ...state,
    activeManeuver: null,
    logs: [
      createLogEntry('info', 'MANOBRA', 'Painel de manobra fechado.'),
      ...state.logs,
    ],
  };
}

export function toggleOltPortStatus(
  state: NetworkState,
  siteId: string,
  oltPortId: string
): NetworkState {
  const site = state.sites.find((s) => s.id === siteId);
  const port = site?.olt?.ports.find((p) => p.id === oltPortId);
  if (!site || !site.olt || !port) return state;

  const nextStatus = port.status === 'up' ? 'down' : 'up';
  const nextState: NetworkState = {
    ...state,
    sites: state.sites.map((s) =>
      s.id === siteId && s.olt
        ? {
            ...s,
            olt: {
              ...s.olt,
              ports: s.olt.ports.map((p) =>
                p.id === oltPortId
                  ? {
                      ...p,
                      status: nextStatus,
                      onusOnline: nextStatus === 'down' ? 0 : Math.floor(p.onusTotal * 0.85),
                    }
                  : p
              ),
            },
          }
        : s
    ),
    logs: [
      createLogEntry(
        nextStatus === 'down' ? 'warning' : 'success',
        'OLT',
        `${site.name} · ${port.name} (${port.technology} VLAN ${port.serviceVlan}) alterada para ${nextStatus.toUpperCase()}.`
      ),
      ...state.logs,
    ],
  };

  return recalculateNetworkState(nextState);
}

export function cycleOltSplitter(
  state: NetworkState,
  siteId: string,
  oltPortId: string
): NetworkState {
  const site = state.sites.find((s) => s.id === siteId);
  const port = site?.olt?.ports.find((p) => p.id === oltPortId);
  if (!site || !site.olt || !port) return state;

  const order: Array<'1:16' | '1:32' | '1:64'> = ['1:16', '1:32', '1:64'];
  const nextRatio = order[(order.indexOf(port.splitterRatio) + 1) % order.length];
  const rxByRatio = { '1:16': -17.8, '1:32': -19.4, '1:64': -22.6 } as const;
  const totalByRatio = { '1:16': 16, '1:32': 32, '1:64': 64 } as const;
  const nextTotal = totalByRatio[nextRatio];
  const nextOnline = port.status === 'up' ? Math.floor(nextTotal * 0.85) : 0;

  return {
    ...state,
    sites: state.sites.map((s) =>
      s.id === siteId && s.olt
        ? {
            ...s,
            olt: {
              ...s.olt,
              ports: s.olt.ports.map((p) =>
                p.id === oltPortId
                  ? {
                      ...p,
                      splitterRatio: nextRatio,
                      rxOnuAvgDbm: rxByRatio[nextRatio],
                      onusTotal: nextTotal,
                      onusOnline: nextOnline,
                    }
                  : p
              ),
            },
          }
        : s
    ),
    logs: [
      createLogEntry(
        'info',
        'OLT',
        `${site.name} · ${port.name}: splitter ajustado para ${nextRatio} (RX médio ONU: ${rxByRatio[nextRatio]} dBm).`
      ),
      ...state.logs,
    ],
  };
}

export function toggleRouterInterfaceStatus(
  state: NetworkState,
  siteId: string,
  ifaceId: string
): NetworkState {
  const site = state.sites.find((s) => s.id === siteId);
  const iface = site?.router?.interfaces.find((i) => i.id === ifaceId);
  if (!site || !site.router || !iface) return state;

  const nextStatus = iface.status === 'up' ? 'down' : 'up';
  const nextState: NetworkState = {
    ...state,
    sites: state.sites.map((s) =>
      s.id === siteId && s.router
        ? {
            ...s,
            router: {
              ...s.router,
              interfaces: s.router.interfaces.map((i) =>
                i.id === ifaceId ? { ...i, status: nextStatus } : i
              ),
            },
          }
        : s
    ),
    logs: [
      createLogEntry(
        nextStatus === 'down' ? 'warning' : 'success',
        'ROTEADOR',
        `${site.name} · Interface ${iface.name} (${iface.ipAddress}) alterada para ${nextStatus.toUpperCase()}.`
      ),
      ...state.logs,
    ],
  };

  return recalculateNetworkState(nextState);
}

export function bandwidthToGbps(bandwidth: '1G' | '10G' | '100G'): number {
  if (bandwidth === '1G') return 1;
  if (bandwidth === '10G') return 10;
  return 100;
}

export interface ChannelLinkUsage {
  usedGbps: number;
  capacityGbps: number;
  utilizationPct: number;
  overloaded: boolean;
  circuits: Circuit[];
}

export function getChannelUsageOnLink(
  state: NetworkState,
  linkId: string,
  channelId: string
): ChannelLinkUsage {
  const channel = state.channels.find((c) => c.id === channelId);
  const capacityGbps = channel ? bandwidthToGbps(channel.rate) : 10;
  const circuits = state.circuits.filter(
    (c) =>
      c.dwdmChannelId === channelId &&
      c.activePath !== 'down' &&
      routeUsesLink(c.currentRoute, linkId, state.links, c.currentLinkIds)
  );
  const usedGbps = circuits.reduce((sum, c) => sum + bandwidthToGbps(c.bandwidth), 0);
  const utilizationPct = capacityGbps > 0 ? Math.round((usedGbps / capacityGbps) * 100) : 0;

  return {
    usedGbps,
    capacityGbps,
    utilizationPct,
    overloaded: usedGbps > capacityGbps,
    circuits,
  };
}

export function findLowestCostRoute(
  sourceId: string,
  targetId: string,
  links: OpgwLink[],
  options?: { excludedLinkIds?: Set<string>; linkExtraCost?: Map<string, number> }
): PhysicalRoute | null {
  const dist = new Map<string, number>();
  const prev = new Map<string, { site: string; linkId: string }>();
  const unvisited = new Set<string>();

  for (const link of links) {
    if (link.status === 'cut' || link.opticalFailure) continue;
    if (options?.excludedLinkIds?.has(link.id)) continue;
    unvisited.add(link.from);
    unvisited.add(link.to);
    if (!dist.has(link.from)) dist.set(link.from, Infinity);
    if (!dist.has(link.to)) dist.set(link.to, Infinity);
  }

  if (!unvisited.has(sourceId) || !unvisited.has(targetId)) return null;
  dist.set(sourceId, 0);

  while (unvisited.size > 0) {
    let current: string | null = null;
    let best = Infinity;
    for (const node of unvisited) {
      const d = dist.get(node) ?? Infinity;
      if (d < best) {
        best = d;
        current = node;
      }
    }
    if (current === null || best === Infinity) break;
    if (current === targetId) break;
    unvisited.delete(current);

    for (const link of links) {
      if (link.status === 'cut' || link.opticalFailure) continue;
      if (options?.excludedLinkIds?.has(link.id)) continue;
      const neighbor =
        link.from === current ? link.to : link.to === current ? link.from : null;
      if (!neighbor || !unvisited.has(neighbor)) continue;

      const penalty = options?.linkExtraCost?.get(link.id) ?? 0;
      const weight = link.distanceKm + penalty;
      const alt = best + weight;
      if (alt < (dist.get(neighbor) ?? Infinity)) {
        dist.set(neighbor, alt);
        prev.set(neighbor, { site: current, linkId: link.id });
      }
    }
  }

  if ((dist.get(targetId) ?? Infinity) === Infinity) return null;

  const path = [targetId];
  const linkIds: string[] = [];
  while (path[0] !== sourceId) {
    const hop = prev.get(path[0]);
    if (!hop) return null;
    linkIds.unshift(hop.linkId);
    path.unshift(hop.site);
  }
  return { path, linkIds };
}

export function findLowestCostPath(...args: Parameters<typeof findLowestCostRoute>) {
  return findLowestCostRoute(...args)?.path ?? null;
}

export function adjustRouterOspfCost(
  state: NetworkState,
  siteId: string,
  ifaceId: string,
  delta: number
): NetworkState {
  const site = state.sites.find((s) => s.id === siteId);
  const iface = site?.router?.interfaces.find((i) => i.id === ifaceId);
  if (!site || !site.router || !iface) return state;

  const nextCost = Math.max(1, Math.min(1000, iface.ospfCost + delta));
  const updatedSites = state.sites.map((s) =>
    s.id === siteId && s.router
      ? {
          ...s,
          router: {
            ...s.router,
            interfaces: s.router.interfaces.map((i) =>
              i.id === ifaceId ? { ...i, ospfCost: nextCost } : i
            ),
          },
        }
      : s
  );

  // Recalculate dynamic OSPF path for circuits matching this interface's VLAN
  const newLogs = [
    createLogEntry(
      'info',
      'ROTEADOR',
      `${site.name} · ${iface.name}: métrica OSPF ajustada para custo ${nextCost}.`
    ),
    ...state.logs,
  ];

  const updatedCircuits = state.circuits.map((circuit) => {
    if (circuit.switchedTransit || circuit.vlan !== iface.vlan) return circuit;
    // Build dynamic link penalty derived from OSPF cost difference relative to baseline 10
    const linkExtraCost = new Map<string, number>();
    for (const link of state.links) {
      if (link.from === siteId || link.to === siteId) {
        // Apply higher penalty along the primary egress path when cost rises above 20
        const onPrimary = routeUsesLink(circuit.workingPath, link.id, state.links, circuit.workingLinkIds);
        if (onPrimary && nextCost > 20) {
          linkExtraCost.set(link.id, (nextCost - 20) * 15);
        }
      }
    }

    const best = findLowestCostRoute(
      circuit.sourceSiteId,
      circuit.targetSiteId,
      state.links,
      { linkExtraCost }
    );
    if (!best) return circuit;
    const { path: bestPath, linkIds } = best;
    const changed = !sameLinks(linkIds, routeIds(circuit.currentRoute, state.links, circuit.currentLinkIds));
    const matchesWorking = sameLinks(linkIds, routeIds(circuit.workingPath, state.links, circuit.workingLinkIds));

    if (changed) {
      newLogs.unshift(
        createLogEntry(
          'warning',
          'ROTEADOR',
          `OSPF convergiu "${circuit.name}" para nova rota de menor custo: ${bestPath.join(' → ').toUpperCase()}.`
        )
      );
      return {
        ...circuit,
        maneuveredLinkIds: matchesWorking ? undefined : linkIds,
        maneuveredPath: matchesWorking ? undefined : bestPath,
      };
    }

    return circuit;
  });

  return recalculateNetworkState({
    ...state,
    sites: updatedSites,
    circuits: updatedCircuits,
    logs: newLogs,
  });
}

export const linkCode = (link: OpgwLink) => link.name.split(' · ')[0];

export interface AddOpgwLinkInput {
  medium?: OpgwLink['medium'];
  attenuation?: number;
  from: string;
  to: string;
  transmissionLine: string;
  distanceKm: number;
}

export function addOpgwLink(
  state: NetworkState,
  input: AddOpgwLinkInput
): { state: NetworkState; error?: string } {
  if (!input.from || !input.to || input.from === input.to) {
    return { state, error: 'Selecione dois POPs diferentes.' };
  }
  const medium = input.medium ?? 'opgw';
  const attenuation = input.attenuation ?? 0.21;
  if (!Number.isFinite(attenuation) || attenuation <= 0) {
    return { state, error: 'Informe uma atenuação positiva em dB/km.' };
  }
  const line = input.transmissionLine.trim();
  if (line && state.links.some(l => (l.medium ?? 'opgw') === medium &&
    l.transmissionLine.toLowerCase() === line.toLowerCase() &&
    findLinkBetween([l], input.from, input.to))) {
    return { state, error: 'Nome de rota já utilizado neste trecho. Identifique o segundo caminho físico.' };
  }
  if (!Number.isFinite(input.distanceKm) || input.distanceKm < 0.1 || input.distanceKm > 800) {
    return { state, error: 'Informe uma distância de 0,1 a 800 km.' };
  }
  const distanceKm = input.distanceKm;
  const siteA = state.sites.find((s) => s.id === input.from);
  const siteB = state.sites.find((s) => s.id === input.to);
  if (!siteA || !siteB) {
    return { state, error: 'Site de origem ou destino inválido.' };
  }

  const nextIdx = String(state.links.length + 1).padStart(2, '0');
  const newLink: OpgwLink = {
    id: 'fiber-' + nextIdx,
    medium,
    name: media[medium].code + '-' + nextIdx +
      ' · ' + siteA.shortCode + ' ↔ ' + siteB.shortCode,
    transmissionLine: line || 'Rota ' + nextIdx,
    from: input.from,
    to: input.to,
    distanceKm,
    baseAttenuationDbPerKm: attenuation,
    extraAttenuationDb: 0,
    status: 'up',
    maxChannels: 40,
  };

  const nextState = recalculateNetworkState({
    ...state,
    links: [...state.links, newLink],
    logs: [
      createLogEntry(
        'success',
        medium === 'opgw' ? 'OPGW' : 'FIBRA',
        `Novo enlace criado: ${newLink.name} (${newLink.transmissionLine}, ${distanceKm} km).`
      ),
      ...state.logs,
    ],
  });

  return { state: recordIsolation(state, nextState) };
}

export interface AddCircuitInput {
  requestedSourcePort?: number;
  requestedTargetPort?: number;
  sourceDevice?: string;
  targetDevice?: string;
  name: string;
  client: string;
  sourceSiteId: string;
  targetSiteId: string;
  bandwidth: '1G' | '10G' | '100G';
  vlan: number;
  dwdmChannelId: string;
  protectionType: '1+1' | 'unprotected';
}

export function addCircuit(
  state: NetworkState,
  input: AddCircuitInput
): { state: NetworkState; error?: string } {
  if (!input.sourceSiteId || !input.targetSiteId || input.sourceSiteId === input.targetSiteId) {
    return { state, error: 'Origem e destino devem ser diferentes.' };
  }
  const vlan = input.vlan;
  if (!Number.isInteger(vlan) || vlan < 1 || vlan > 4094) {
    return { state, error: 'VLAN deve estar entre 1 e 4094.' };
  }

  // A bare intermediate POP cannot relay an optical signal.
  const transitBlocked = new Set(state.sites.filter(site => site.rack &&
    site.id !== input.sourceSiteId && site.id !== input.targetSiteId &&
    rackIssue(site, undefined, vlan, 0, true)).map(site => site.id));
  const eligible = state.links.filter(l => !transitBlocked.has(l.from) && !transitBlocked.has(l.to));
  const working = findLowestCostRoute(input.sourceSiteId, input.targetSiteId, eligible);
  if (!working) {
    return { state, error: 'Sem caminho disponível. Confira os enlaces e o MUX ou ROADM nos POPs de passagem.' };
  }

  // Parallel paths may share POPs, but not physical link IDs.
  const { path: workingPath, linkIds: workingLinkIds } = working;
  const workingLinks = getRouteLinks(workingPath, state.links, workingLinkIds);
  const protection = input.protectionType === '1+1'
    ? findLowestCostRoute(input.sourceSiteId, input.targetSiteId, eligible, {
        excludedLinkIds: new Set(workingLinks.map(link => link.id)),
      })
    : { path: [], linkIds: [] };
  if (!protection) {
    return { state, error: 'A proteção 1+1 exige outro caminho sem enlaces em comum. Adicione uma rota ou escolha Sem Proteção.' };
  }

  const channel = state.channels.find((c) => c.id === input.dwdmChannelId);
  const requestedGbps = bandwidthToGbps(input.bandwidth);
  if (!channel || bandwidthToGbps(channel.rate) < requestedGbps) {
    return { state, error: 'Escolha um canal DWDM compatível com a banda solicitada.' };
  }
  const accessPort = (site: SiteNode) => {
    const local = site.ports.filter(port => !port.dwdmChannelId);
    const pon = site.olt?.ports.some(port => port.serviceVlan === vlan);
    const uplink = pon && local.find(port => port.oltUplink);
    if (uplink) return bandwidthToGbps(uplink.speed) >= requestedGbps ? uplink : undefined;
    return local.find(port => !port.oltUplink && bandwidthToGbps(port.speed) >= requestedGbps);
  };
  const assigned: { sourcePort?: number; targetPort?: number } = {};
  for (const id of [input.sourceSiteId, input.targetSiteId]) {
    const site = state.sites.find(s => s.id === id);
    if (site?.rack) {
      const src = id === input.sourceSiteId;
      const terminal = endpoint(site, src ? input.sourceDevice : input.targetDevice);
      const key = src ? 'sourcePort' : 'targetPort';
      const requested = src ? input.requestedSourcePort : input.requestedTargetPort;
      if (terminal?.kind === 'switch') {
        const index = requested ?? availableSwitchPort(site, terminal, state.circuits);
        if (!terminal.ports[index] || cableAt(site.cables ?? [], pin(terminal.id, index)) ||
            circuitAt(state.circuits, terminal.id, index)) {
          return { state, error: terminal.label + ' · selecione uma porta livre.' };
        }
        assigned[key] = index;
      } else if (terminal?.kind === 'server' || terminal?.kind === 'firewall') {
        assigned[key] = requested ?? 0;
      }
      const error = rackIssue(site, terminal?.id, vlan, requestedGbps, false, assigned[key]);
      if (error) return { state, error };
      continue;
    }
    if (!site || !accessPort(site) ||
        !site.ports.some(p => p.dwdmChannelId && bandwidthToGbps(p.speed) >= requestedGbps)) {
      return { state, error: 'Confira as portas de acesso e DWDM em ' + (site?.name ?? id) +
        '. A banda solicitada é ' + input.bandwidth + '.' };
    }
  }
  const overloadedLink = workingLinks.find((link) => {
    const usage = getChannelUsageOnLink(state, link.id, input.dwdmChannelId);
    return usage.usedGbps + requestedGbps > usage.capacityGbps;
  });

  // Automatically provision the circuit VLAN on ingress & egress switch access + DWDM trunk ports
  const updatedSites = state.sites.map((site) => {
    if (site.id !== input.sourceSiteId && site.id !== input.targetSiteId) return site;
    if (site.rack) return site;
    const access = accessPort(site);
    return {
      ...site,
      ports: site.ports.map((port) => {
        const shouldTag = Boolean(port.dwdmChannelId) || port === access;
        if (!shouldTag || port.vlans.includes(vlan)) return port;
        return {
          ...port,
          vlans: [...port.vlans, vlan].sort((a, b) => a - b),
        };
      }),
    };
  });

  const newCircuit: Circuit = {
    ...assigned,
    id: 'cir-custom-' + (state.circuits.length + 1),
    name: input.name.trim() || `Circuito ${input.sourceSiteId.toUpperCase()} ↔ ${input.targetSiteId.toUpperCase()}`,
    client: input.client.trim() || 'Cliente Customizado',
    bandwidth: input.bandwidth,
    vlan,
    dwdmChannelId: input.dwdmChannelId,
    sourceDevice: input.sourceDevice,
    targetDevice: input.targetDevice,
    sourceSiteId: input.sourceSiteId,
    targetSiteId: input.targetSiteId,
    workingPath,
    workingLinkIds,
    protectionPath: protection.path,
    protectionLinkIds: protection.linkIds,
    protectionType: input.protectionType,
    activePath: 'working',
    currentRoute: workingPath,
    currentLinkIds: workingLinkIds,
    latencyMs: calculateRouteLatencyMs(workingPath, state.links, workingLinkIds),
  };

  const capacityNote = overloadedLink
    ? ` Alerta DWDM: canal ${channel?.channelNumber ?? ''} em ${overloadedLink.name} ultrapassou a taxa nominal (${channel?.rate ?? ''}).`
    : '';

  const nextState = recalculateNetworkState({
    ...state,
    sites: updatedSites,
    circuits: [...state.circuits, newCircuit],
    logs: [
      createLogEntry(
        overloadedLink ? 'warning' : 'success',
        'DWDM',
        `Novo circuito provisionado: "${newCircuit.name}" (VLAN ${vlan}, ${input.bandwidth}, ${workingPath.join(' → ').toUpperCase()}).${capacityNote}`
      ),
      ...state.logs,
    ],
  });

  return { state: nextState };
}

