import { rackIssue } from './rack';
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
  siteB: string
): OpgwLink | undefined {
  return links.find(
    (l) => (l.from === siteA && l.to === siteB) || (l.from === siteB && l.to === siteA)
  );
}

export function getRouteLinks(route: string[], links: OpgwLink[]): OpgwLink[] {
  const result: OpgwLink[] = [];
  for (let i = 0; i < route.length - 1; i++) {
    const link = findLinkBetween(links, route[i], route[i + 1]);
    if (link) result.push(link);
  }
  return result;
}

export function routeUsesLink(route: string[], linkId: string, links: OpgwLink[]): boolean {
  return getRouteLinks(route, links).some((l) => l.id === linkId);
}

export function setAmplification(state: NetworkState, linkId: string, mode: Amplification) {
  const link = state.links.find(l => l.id === linkId);
  if (!link || link.status === 'cut' || mode === link.amplification) return state;
  return recalculateNetworkState({
    ...state,
    links: state.links.map(l => l.id === linkId ? { ...l, amplification: mode } : l),
    logs: [createLogEntry('info', 'DWDM', link.name + ' · ' + ampNames[mode]), ...state.logs],
  });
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

export function calculateRouteLatencyMs(route: string[], links: OpgwLink[]): number {
  const routeLinks = getRouteLinks(route, links);
  const totalKm = routeLinks.reduce((sum, l) => sum + l.distanceKm, 0);
  // ~5 microseconds per km in optical fiber
  return Number((totalKm * 0.005).toFixed(2));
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
  links: OpgwLink[]
): { ok: boolean; reason?: string; warning?: string } {
  if (route.length < 2) {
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

  // Check physical OPGW links along the route
  for (let i = 0; i < route.length - 1; i++) {
    const link = findLinkBetween(links, route[i], route[i + 1]);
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
      bandwidthToGbps(circuit.bandwidth), !from && !to);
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

export function recalculateNetworkState(state: NetworkState): NetworkState {
  const updatedLinks = state.links.map(calculateLinkMetrics);
  const newLogs = [...state.logs];

  const updatedCircuits = state.circuits.map((circuit) => {
    const prevActive = circuit.activePath;
    const primaryRoute = circuit.maneuveredPath ?? circuit.workingPath;
    const primaryCheck = checkRouteHealth(primaryRoute, circuit, state.sites, updatedLinks);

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
          createLogEntry('success', 'OPGW', `${circuit.name}: conectividade restabelecida.`)
        );
      }
      return {
        ...circuit,
        activePath: nextActive,
        currentRoute: primaryRoute,
        latencyMs: calculateRouteLatencyMs(primaryRoute, updatedLinks),
        downReason: primaryCheck.warning,
      };
    }

    // Primary failed — check 1+1 protection
    if (circuit.protectionType === '1+1') {
      const protCheck = checkRouteHealth(circuit.protectionPath, circuit, state.sites, updatedLinks);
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
          currentRoute: circuit.protectionPath,
          latencyMs: calculateRouteLatencyMs(circuit.protectionPath, updatedLinks),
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
          'OPGW',
          `${circuit.name}: circuito INTERROMPIDO — ${primaryCheck.reason}`
        )
      );
    }

    return {
      ...circuit,
      activePath: 'down' as const,
      currentRoute: [],
      latencyMs: 0,
      downReason: primaryCheck.reason,
    };
  });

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
  return {
    ...state,
    sites: updatedSites,
    links: updatedLinks,
    circuits: updatedCircuits,
    logs: newLogs.slice(0, 60),
  };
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
    logs: [createLogEntry(severity, 'OPGW', logMsg), ...state.logs],
  };

  return recalculateNetworkState(nextState);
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
  distanceKm: number;
  isHealthy: boolean;
}

function discoverSimplePaths(
  sourceId: string,
  targetId: string,
  links: OpgwLink[],
  maxPaths = 4
): string[][] {
  const adj = new Map<string, string[]>();
  for (const link of links) {
    if (!adj.has(link.from)) adj.set(link.from, []);
    if (!adj.has(link.to)) adj.set(link.to, []);
    adj.get(link.from)!.push(link.to);
    adj.get(link.to)!.push(link.from);
  }

  const found: string[][] = [];
  const dfs = (node: string, path: string[], visited: Set<string>) => {
    if (path.length > 5) return;
    if (node === targetId) {
      found.push([...path]);
      return;
    }
    const neighbors = adj.get(node) ?? [];
    for (const next of neighbors) {
      if (visited.has(next)) continue;
      visited.add(next);
      path.push(next);
      dfs(next, path, visited);
      path.pop();
      visited.delete(next);
    }
  };

  dfs(sourceId, [sourceId], new Set([sourceId]));
  found.sort((a, b) => {
    const distA = getRouteLinks(a, links).reduce((s, l) => s + l.distanceKm, 0);
    const distB = getRouteLinks(b, links).reduce((s, l) => s + l.distanceKm, 0);
    return distA - distB;
  });

  return found.slice(0, maxPaths);
}

export function getAvailableRoutesForCircuit(
  state: NetworkState,
  circuitId: string
): AlternateRouteOption[] {
  const circuit = state.circuits.find((c) => c.id === circuitId);
  if (!circuit) return [];

  const candidates: { label: string; path: string[] }[] = [];
  const seenKeys = new Set<string>();
  const pushCandidate = (label: string, path: string[]) => {
    const key = path.join('->');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({ label, path });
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
  if (candidates.length === 0) {
    pushCandidate('Rota principal', circuit.workingPath);
    if (circuit.protectionType === '1+1') pushCandidate('Proteção 1+1', circuit.protectionPath);
  }

  // Also include dynamically discovered paths (for custom circuits or newly added OPGW links)
  const discovered = discoverSimplePaths(circuit.sourceSiteId, circuit.targetSiteId, state.links);
  const siteMap = new Map(state.sites.map((s) => [s.id, s]));
  for (const path of discovered) {
    const readable = path.map((id) => siteMap.get(id)?.shortCode ?? id.toUpperCase()).join(' → ');
    pushCandidate(`Rota OPGW (${readable})`, path);
  }

  return candidates.map((cand) => {
    const routeLinks = getRouteLinks(cand.path, state.links);
    const distanceKm = routeLinks.reduce((sum, l) => sum + l.distanceKm, 0);
    const health = checkRouteHealth(cand.path, circuit, state.sites, state.links);
    return {
      ...cand,
      distanceKm,
      isHealthy: health.ok,
    };
  });
}

export function startManeuver(
  state: NetworkState,
  circuitId: string,
  targetPath: string[],
  targetTransportLabel: string
): NetworkState {
  const circuit = state.circuits.find((c) => c.id === circuitId);
  if (!circuit) return state;

  const health = checkRouteHealth(targetPath, circuit, state.sites, state.links);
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
      state.links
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
      JSON.stringify(maneuver.targetPath) === JSON.stringify(circuit.workingPath);

    const updatedCircuits = state.circuits.map((c) =>
      c.id === circuit.id
        ? {
            ...c,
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
      routeUsesLink(c.currentRoute, linkId, state.links)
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

export function findLowestCostPath(
  sourceId: string,
  targetId: string,
  links: OpgwLink[],
  options?: { excludedLinkIds?: Set<string>; linkExtraCost?: Map<string, number> }
): string[] | null {
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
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
        prev.set(neighbor, current);
      }
    }
  }

  if ((dist.get(targetId) ?? Infinity) === Infinity) return null;

  const path: string[] = [];
  let step: string | null = targetId;
  while (step !== null) {
    path.unshift(step);
    step = prev.get(step) ?? null;
  }
  return path[0] === sourceId ? path : null;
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
        const onPrimary = routeUsesLink(circuit.workingPath, link.id, state.links);
        if (onPrimary && nextCost > 20) {
          linkExtraCost.set(link.id, (nextCost - 20) * 15);
        }
      }
    }

    const bestPath = findLowestCostPath(
      circuit.sourceSiteId,
      circuit.targetSiteId,
      state.links,
      { linkExtraCost }
    );
    if (!bestPath) return circuit;

    const changed = JSON.stringify(bestPath) !== JSON.stringify(circuit.currentRoute);
    const matchesWorking = JSON.stringify(bestPath) === JSON.stringify(circuit.workingPath);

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

export interface AddOpgwLinkInput {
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
    return { state, error: 'Selecione duas subestações diferentes.' };
  }
  if (findLinkBetween(state.links, input.from, input.to)) {
    return { state, error: 'Já existe um enlace OPGW entre esses dois sites.' };
  }
  if (!Number.isInteger(input.distanceKm) || input.distanceKm < 5 || input.distanceKm > 800) {
    return { state, error: 'A distância deve ser um número inteiro de 5 a 800 km.' };
  }
  const distanceKm = input.distanceKm;
  const siteA = state.sites.find((s) => s.id === input.from);
  const siteB = state.sites.find((s) => s.id === input.to);
  if (!siteA || !siteB) {
    return { state, error: 'Site de origem ou destino inválido.' };
  }

  const nextIdx = String(state.links.length + 1).padStart(2, '0');
  const newLink: OpgwLink = {
    id: `opgw-${input.from}-${input.to}-${Date.now().toString(36).slice(-3)}`,
    name: `OPGW-${nextIdx} · ${siteA.shortCode} ↔ ${siteB.shortCode}`,
    transmissionLine: input.transmissionLine.trim() || `LT 230kV ${siteA.shortCode}-${siteB.shortCode}`,
    from: input.from,
    to: input.to,
    distanceKm,
    baseAttenuationDbPerKm: 0.21,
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
        'OPGW',
        `Novo enlace criado: ${newLink.name} (${newLink.transmissionLine}, ${distanceKm} km).`
      ),
      ...state.logs,
    ],
  });

  return { state: nextState };
}

export interface AddCircuitInput {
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
  const workingPath = findLowestCostPath(input.sourceSiteId, input.targetSiteId, eligible);
  if (!workingPath) {
    return { state, error: 'Sem caminho disponível. Confira os enlaces e o MUX ou ROADM nos POPs de passagem.' };
  }

  // A 1+1 path cannot share the same OPGW links as the working path.
  const workingLinks = getRouteLinks(workingPath, state.links);
  const protectionPath = input.protectionType === '1+1'
    ? findLowestCostPath(input.sourceSiteId, input.targetSiteId, eligible, {
        excludedLinkIds: new Set(workingLinks.map(link => link.id)),
      })
    : [];
  if (!protectionPath) {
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
  for (const id of [input.sourceSiteId, input.targetSiteId]) {
    const site = state.sites.find(s => s.id === id);
    if (site?.rack) {
      const error = rackIssue(site, id === input.sourceSiteId ? input.sourceDevice : input.targetDevice, vlan, requestedGbps);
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
    protectionPath,
    protectionType: input.protectionType,
    activePath: 'working',
    currentRoute: workingPath,
    latencyMs: calculateRouteLatencyMs(workingPath, state.links),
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

