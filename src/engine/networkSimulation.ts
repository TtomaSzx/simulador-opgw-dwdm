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

export function calculateLinkMetrics(link: OpgwLink): OpgwLink {
  const baseLoss = link.distanceKm * link.baseAttenuationDbPerKm;
  const totalAttenuationDb = Number((baseLoss + link.extraAttenuationDb).toFixed(1));
  // EDFA inline amplification compensates nominal span loss; ASE noise scales gently with distance
  const ampStages = Math.floor(link.distanceKm / 100);
  const estimatedOsnrDb =
    link.status === 'cut'
      ? 0
      : Number(Math.max(8, 27.5 - ampStages * 0.9 - link.extraAttenuationDb * 0.85).toFixed(1));

  let status = link.status;
  if (status !== 'cut') {
    status = link.extraAttenuationDb >= 8 || estimatedOsnrDb < 16 ? 'degraded' : 'up';
  }

  return {
    ...link,
    status,
    totalAttenuationDb,
    estimatedOsnrDb,
  };
}

export function calculateRouteLatencyMs(route: string[], links: OpgwLink[]): number {
  const routeLinks = getRouteLinks(route, links);
  const totalKm = routeLinks.reduce((sum, l) => sum + l.distanceKm, 0);
  // ~5 microseconds per km in optical fiber
  return Number((totalKm * 0.005).toFixed(2));
}

export function checkSiteSwitchForCircuit(
  site: SiteNode,
  vlan: number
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

  // Check OLT PON ports if this VLAN is an OLT service VLAN
  if (site.olt) {
    const oltPortsForVlan = site.olt.ports.filter((p) => p.serviceVlan === vlan);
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
    if (evaluated.status === 'degraded') {
      degradedWarnings.push(
        `Atenuação elevada em ${link.name} (OSNR estimado: ${evaluated.estimatedOsnrDb} dB).`
      );
    }
  }

  // Check L2 Switch ports and VLANs at ingress and egress sites
  const sourceSite = sites.find((s) => s.id === circuit.sourceSiteId);
  const targetSite = sites.find((s) => s.id === circuit.targetSiteId);

  if (sourceSite) {
    const srcCheck = checkSiteSwitchForCircuit(sourceSite, circuit.vlan);
    if (!srcCheck.ok) return srcCheck;
  }

  if (targetSite) {
    const dstCheck = checkSiteSwitchForCircuit(targetSite, circuit.vlan);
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
        hasLocalInterfaceUp &&
        updatedCircuits.some(
          (c) =>
            c.activePath !== 'down' &&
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

  return {
    ...state,
    sites: updatedSites,
    links: updatedLinks,
    circuits: updatedCircuits,
    logs: newLogs.slice(0, 60),
  };
}

export function setLinkStatus(
  state: NetworkState,
  linkId: string,
  status: OpgwLink['status']
): NetworkState {
  const target = state.links.find((l) => l.id === linkId);
  if (!target) return state;

  const extraAttenuationDb = status === 'degraded' ? 12 : status === 'up' ? 0 : target.extraAttenuationDb;
  const logMsg =
    status === 'cut'
      ? `Alarme LOS: rompimento simulado no cabo ${target.name} (${target.transmissionLine}).`
      : status === 'degraded'
        ? `Alerta óptico: atenuação elevada (+12 dB) em ${target.name}.`
        : `Enlace ${target.name} reparado e operando com atenuação nominal.`;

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

export function getAvailableRoutesForCircuit(
  state: NetworkState,
  circuitId: string
): AlternateRouteOption[] {
  const circuit = state.circuits.find((c) => c.id === circuitId);
  if (!circuit) return [];

  const candidates: { label: string; path: string[] }[] = [];

  if (circuit.sourceSiteId === 'sp' && circuit.targetSiteId === 'rj') {
    candidates.push(
      { label: 'Transporte Norte (OPGW Vale 500kV)', path: ['sp', 'cps', 'sjc', 'rj'] },
      { label: 'Transporte Sul (OPGW Anel Litoral)', path: ['sp', 'sts', 'rj'] },
      { label: 'Transporte Transversal (SP → CPS → STS → RJ)', path: ['sp', 'cps', 'sts', 'rj'] }
    );
  } else if (circuit.sourceSiteId === 'cps' && circuit.targetSiteId === 'sjc') {
    candidates.push(
      { label: 'Transporte Direto Vale (CPS → SJC)', path: ['cps', 'sjc'] },
      { label: 'Transporte Anel Sul (CPS → STS → RJ → SJC)', path: ['cps', 'sts', 'rj', 'sjc'] }
    );
  } else if (circuit.sourceSiteId === 'sts' && circuit.targetSiteId === 'cps') {
    candidates.push(
      { label: 'Transporte Transversal Direto (STS → CPS)', path: ['sts', 'cps'] },
      { label: 'Transporte via SP-Centro (STS → SP → CPS)', path: ['sts', 'sp', 'cps'] }
    );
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
  return {
    ...state,
    sites: state.sites.map((s) =>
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
    ),
    logs: [
      createLogEntry(
        'info',
        'ROTEADOR',
        `${site.name} · ${iface.name}: métrica OSPF ajustada para custo ${nextCost}.`
      ),
      ...state.logs,
    ],
  };
}

