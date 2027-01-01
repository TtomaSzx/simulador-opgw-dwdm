import { defaultView, dimensions, type MapView } from '../engine/mapView';
import { MapViewport } from './MapViewport';
import { rate, type Delivery } from '../engine/contentDelivery';
import React from 'react';
import type {
  Circuit,
  DwdmChannel,
  LayerViewMode,
  OpgwLink,
  SiteNode,
} from '../engine/types';
import { routeUsesLink, getRouteLinks, linkCode } from '../engine/networkSimulation';

interface TopologyMapProps {
  view?: MapView;
  onView: (view: MapView) => void;
  onMove: (id: string, x: number, y: number) => void;
  onAdd: () => void;
  delivery?: Delivery;
  sites: SiteNode[];
  links: OpgwLink[];
  channels: DwdmChannel[];
  circuits: Circuit[];
  layerMode: LayerViewMode;
  onChangeLayerMode: (mode: LayerViewMode) => void;
  selectedSiteId: string;
  selectedLinkId: string;
  selectedCircuitId: string | null;
  onSelectSite: (siteId: string) => void;
  onSelectLink: (linkId: string) => void;
  onSelectCircuit: (circuitId: string) => void;
}

export const TopologyMap: React.FC<TopologyMapProps> = ({
  delivery, onMove, onAdd, view = defaultView, onView,
  sites,
  links,
  channels,
  circuits,
  layerMode,
  onChangeLayerMode,
  selectedSiteId,
  selectedLinkId,
  selectedCircuitId,
  onSelectSite,
  onSelectLink,
}) => {
  const size = dimensions(view.area);
  const drag = React.useRef<{ id: string; pointer: number; dx: number; dy: number } | null>(null);
  const point = (event: React.PointerEvent<SVGGElement>) => {
    const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM();
    return matrix && new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  };
  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const channelMap = new Map(channels.map((c) => [c.id, c]));
  const selectedCircuit = circuits.find((c) => c.id === selectedCircuitId) ?? null;

  const north = circuits.some(c => c.switchedTransit);
  // Use a common orientation even when the return fiber was entered B → A.
  const pair = (link: OpgwLink) => [link.from, link.to].sort().join('/');
  const groups = new Map<string, OpgwLink[]>();
  for (const link of links) {
    const key = pair(link);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(link);
  }
  const geometry = new Map(links.map(link => {
    const a = siteMap.get(link.from)!;
    const b = siteMap.get(link.to)!;
    const group = groups.get(pair(link))!;
    const index = group.indexOf(link) - (group.length - 1) / 2;
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length, ny = dx / length;
    const offset = index * (group[0].from === a.id ? 1 : -1) * Math.min(118, 250 / group.length);
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    const midX = Math.min(size.width - 82, Math.max(82, x + nx * offset));
    const midY = Math.min(size.height - 42, Math.max(20, y + ny * offset));
    const d = (shift = 0) => {
      const sx = nx * shift, sy = ny * shift;
      return 'M' + (a.x + sx) + ',' + (a.y + sy) + ' Q' +
        (2 * midX - x + sx) + ',' + (2 * midY - y + sy) + ' ' + (b.x + sx) + ',' + (b.y + sy);
    };
    return [link.id, { d, midX, midY, parallel: group.length > 1 }];
  }));
  const routeShape = (path: string[], ids?: string[]) =>
    getRouteLinks(path, links, ids).map(l => geometry.get(l.id)!.d()).join(' ');

  return (
    <section className="card" aria-label="Topologia da Rede Óptica">
      <div className="card-header">
        <h2 className="card-title">Topologia · Fibras e equipamentos</h2>
        <div className="segmented-control" role="tablist" aria-label="Camada de visualização">
          {(
            [
              { id: 'all', label: 'Visão Completa' },
              { id: 'opgw', label: 'Física (fibra)' },
              { id: 'dwdm', label: 'Óptica (DWDM)' },
              { id: 'circuits', label: 'Switches / Circuitos' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={layerMode === tab.id}
              className={`segmented-btn ${layerMode === tab.id ? 'active' : ''}`}
              onClick={() => onChangeLayerMode(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!sites.length ? <div className="empty-map">
        <strong>Seu mapa está vazio</strong>
        <span>Crie o primeiro POP e monte o rack equipamento por equipamento.</span>
        <button className="btn btn-primary" onClick={onAdd}>Adicionar primeiro POP</button>
      </div> : <MapViewport sites={sites} view={view} change={onView} selectedSiteId={selectedSiteId}>
        <svg
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="topology-svg"
          role="img"
          aria-label="Diagrama interativo de enlaces ópticos, canais DWDM e subestações"
        >
          <defs>
            <filter id="node-shadow" x="-15%" y="-15%" width="130%" height="130%">
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#0f172a" floodOpacity="0.1" />
            </filter>
          </defs>

          {delivery && <g textAnchor="middle" fontSize="13" fontWeight="650">
            {[
              { x: 110, name: delivery.upstream ?? 'Sem rota externa', value: delivery.remote },
              { x: 790, name: 'Cache CDN · AC', value: delivery.local },
            ].map(node => <g key={node.x} transform={'translate(' + node.x + ',64)'}>
              <path d="M0 25 V102" stroke={node.value ? 'var(--status-ok)' : 'var(--border-strong)'}
                strokeWidth="3" strokeDasharray={node.value ? undefined : '4 4'} />
              <rect x="-75" y="-24" width="150" height="49" rx="9" fill="var(--bg-subtle)"
                stroke={node.value ? 'var(--status-ok)' : 'var(--border-strong)'} />
              <text y="-4" fill="var(--text-primary)">{node.name}</text>
              <text y="14" fill="var(--text-secondary)">{rate(node.value)} Gb/s</text>
            </g>)}
          </g>}

          {/* 1. Camada Física: Enlaces OPGW */}
          {links.map((link) => {
            const from = siteMap.get(link.from);
            const to = siteMap.get(link.to);
            if (!from || !to) return null;

            const isSelected = link.id === selectedLinkId;
            const { midX, midY, d } = geometry.get(link.id)!;

            // Active channels on this link
            const activeChannelsOnLink = circuits
              .filter((c) => c.activePath !== 'down' && routeUsesLink(c.currentRoute, link.id, links, c.currentLinkIds))
              .map((c) => channelMap.get(c.dwdmChannelId))
              .filter((ch): ch is DwdmChannel => Boolean(ch));

            // Deduplicate channels
            const uniqueChannels = Array.from(
              new Map(activeChannelsOnLink.map((ch) => [ch.id, ch])).values()
            );

            const strokeColor =
              link.status === 'cut' || link.opticalFailure
                ? '#dc2626'
                : link.status === 'degraded'
                  ? '#d97706'
                  : layerMode === 'opgw' || isSelected
                    ? '#059669'
                    : '#94a3b8';

            return (
              <g
                key={link.id}
                role="button"
                tabIndex={0}
                aria-label={`Enlace ${link.name}, ${link.distanceKm} km, status ${link.status}`}
                onClick={() => onSelectLink(link.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectLink(link.id);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                {/* Hit area */}
                <path d={d()} fill="none"
                  stroke="transparent"
                  strokeWidth={24}
                />

                {/* Outer OPGW cable */}
                <path d={d()} fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 7 : 5}
                  strokeDasharray={link.status === 'cut' ? '7 6' : undefined}
                  strokeLinecap="round"
                  opacity={layerMode === 'circuits' && !isSelected ? 0.35 : 0.9}
                />

                {/* DWDM Multiplexed Lambdas inside the OPGW */}
                {(layerMode === 'dwdm' || layerMode === 'all') &&
                  link.status !== 'cut' &&
                  uniqueChannels.map((ch, idx) => {
                    const offset = (idx - (uniqueChannels.length - 1) / 2) * 4.2;
                    return (
                      <path key={ch.id} d={d(offset)} fill="none"
                        stroke={ch.color}
                        strokeWidth={layerMode === 'dwdm' ? 3 : 2}
                        className={north ? undefined : 'animated-traffic'}
                        opacity={north ? 0.3 : 0.95}
                      />
                    );
                  })}

                {/* Cut Indicator */}
                {link.status === 'cut' && (
                  <g transform={`translate(${midX}, ${midY})`}>
                    <circle r="13" fill="#fef2f2" stroke="#dc2626" strokeWidth="2" />
                    <path d="M-5,-5 L5,5 M5,-5 L-5,5" stroke="#dc2626" strokeWidth="2.5" strokeLinecap="round" />
                  </g>
                )}
              </g>
            );
          })}

          {/* 2. Camada Lógica: Circuito Selecionado (Rota Ativa + Proteção) */}
          {selectedCircuit && (layerMode === 'circuits' || layerMode === 'all') && (
            <g pointerEvents="none">
              {/* Standby / Protection route */}
              {selectedCircuit.protectionType === '1+1' &&
                selectedCircuit.activePath !== 'protection' && (
                  <path
                    d={routeShape(selectedCircuit.protectionPath, selectedCircuit.protectionLinkIds)}
                    fill="none"
                    stroke="#64748b"
                    strokeWidth="3"
                    className="animated-protection"
                    opacity="0.55"
                  />
                )}

              {/* Active traffic route */}
              {selectedCircuit.activePath !== 'down' &&
                selectedCircuit.currentRoute.length >= 2 && (
                  <>
                    <path
                      d={routeShape(selectedCircuit.currentRoute, selectedCircuit.currentLinkIds)}
                      fill="none"
                      stroke={
                        selectedCircuit.activePath === 'protection'
                          ? '#d97706'
                          : selectedCircuit.activePath === 'maneuver'
                            ? '#4f46e5'
                            : '#0284c7'
                      }
                      strokeWidth="6"
                      opacity="0.22"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={routeShape(selectedCircuit.currentRoute, selectedCircuit.currentLinkIds)}
                      fill="none"
                      stroke={
                        selectedCircuit.activePath === 'protection'
                          ? '#d97706'
                          : selectedCircuit.activePath === 'maneuver'
                            ? '#4f46e5'
                            : '#0284c7'
                      }
                      strokeWidth="3.5"
                      strokeDasharray={delivery?.remote === 0 ? '5 6' : undefined}
                      className={delivery?.remote === 0 ? undefined : 'animated-traffic'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                )}
            </g>
          )}

          {/* 2.5. Rótulos dos Enlaces OPGW (acima das linhas de tráfego) */}
          {links.map((link) => {
            const from = siteMap.get(link.from);
            const to = siteMap.get(link.to);
            if (!from || !to) return null;
            const isSelected = link.id === selectedLinkId;
            const { midX, midY, parallel } = geometry.get(link.id)!;
            const showCode = parallel || (link.medium && link.medium !== 'opgw');
            const compact = Math.abs(from.x - to.x) < (showCode ? 250 : 190) && Math.abs(from.y - to.y) < 170;
            const width = compact ? 58 : showCode ? 162 : 102;
            const reading = link.status === 'cut' ? 'LOS' : link.opticalFailure ? 'FALHA' : link.estimatedOsnrDb + 'dB';
            const label = (showCode ? linkCode(link) + ' · ' : '') + link.distanceKm + 'km · ' + reading;
            const offsetY = compact && !parallel && Math.abs(from.y - to.y) > 100 ? 21 : 0;
            return (
              <g
                key={`label-${link.id}`} data-link-label={link.id}
                transform={`translate(${midX}, ${midY + (link.status === 'cut' ? 22 : offsetY)})`}
                onClick={() => onSelectLink(link.id)}
                style={{ cursor: 'pointer' }}
              >
                <title>{link.name} · {link.distanceKm} km · {reading}</title>
                <rect
                  x={-width / 2}
                  y="-11"
                  width={width}
                  height="22"
                  rx="6"
                  fill={isSelected ? 'var(--node-selected-bg)' : 'var(--bg-surface)'}
                  stroke={isSelected ? 'var(--node-selected-stroke)' : 'var(--border-strong)'}
                  strokeWidth={isSelected ? 1.5 : 1}
                />
                <text
                  x="0"
                  y="4"
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                  fontWeight="600"
                  fill={isSelected ? 'var(--node-selected-text)' : 'var(--text-secondary)'}
                >
                  {compact ? linkCode(link) : label}
                </text>
              </g>
            );
          })}

          {/* 3. Nós (Subestações / POPs com Switches, OLT, Roteador e ROADM) */}
          {sites.map((site) => {
            const isSelected = site.id === selectedSiteId;
            const hasDownPort =
              site.rack?.some(d => !d.online || d.ports.some(p => !p.up)) ||
              site.ports.some((p) => p.status === 'down') ||
              Boolean(site.olt?.ports.some((p) => p.status === 'down')) ||
              Boolean(site.router?.interfaces.some((i) => i.status === 'down'));
            const isEndpointOfSelected =
              selectedCircuit &&
              (selectedCircuit.sourceSiteId === site.id || selectedCircuit.targetSiteId === site.id);

            return (
              <g
                key={site.id}
                role="button"
                tabIndex={0}
                aria-label={`Subestação ${site.name} (${site.shortCode})`}
                transform={`translate(${site.x}, ${site.y})`}
                onPointerDown={event => {
                  if (!event.isPrimary || event.button !== 0) return;
                  const pos = point(event);
                  if (!pos) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drag.current = { id: site.id, pointer: event.pointerId, dx: pos.x - site.x, dy: pos.y - site.y };
                }}
                onPointerMove={event => {
                  const origin = drag.current;
                  if (!origin || origin.id !== site.id || origin.pointer !== event.pointerId) return;
                  const pos = point(event);
                  if (pos) onMove(site.id, pos.x - origin.dx, pos.y - origin.dy);
                }}
                onLostPointerCapture={() => { drag.current = null; }}
                onClick={() => onSelectSite(site.id)}
                onKeyDown={(e) => {
                  const delta: Record<string, number[]> = {
                    ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10],
                  };
                  if (delta[e.key]) {
                    e.preventDefault();
                    const [dx, dy] = delta[e.key];
                    onMove(site.id, site.x + dx, site.y + dy);
                  } else if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectSite(site.id);
                  }
                }}
                style={{ cursor: 'grab', touchAction: 'none', userSelect: 'none' }}
              >
                <title>{site.name} · {site.rack ? site.rack.map(d => d.model).join(', ') || 'POP vazio' : site.switchModel}</title>
                {isEndpointOfSelected && (
                  <circle
                    r="38"
                    fill="none"
                    stroke="var(--accent-primary)"
                    strokeWidth="2"
                    strokeDasharray="4 3"
                  />
                )}

                <rect
                  x="-34"
                  y="-27"
                  width="68"
                  height="54"
                  rx="12"
                  fill={isSelected ? 'var(--node-selected-bg)' : 'var(--bg-surface)'}
                  stroke={
                    hasDownPort
                      ? 'var(--status-warn)'
                      : isSelected
                        ? 'var(--node-selected-stroke)'
                        : 'var(--border-strong)'
                  }
                  strokeWidth={isSelected ? 2.5 : 1.5}
                  filter="url(#node-shadow)"
                />

                <text
                  x="0"
                  y="-5"
                  textAnchor="middle"
                  fontSize={site.shortCode.length > 5 ? 11 : 13}
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                  fill={isSelected ? 'var(--node-selected-text)' : 'var(--text-primary)'}
                >
                  {site.shortCode}
                </text>

                <text
                  x="0"
                  y="10"
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="600"
                  fill={isSelected ? 'var(--node-selected-sub)' : 'var(--text-muted)'}
                >
                  {site.rack ? site.rack.length ? site.rack.length + ' equip.' : 'POP vazio' : site.switchModel}
                </text>

                {/* Site Name below */}
                <text
                  x="0"
                  y={isEndpointOfSelected ? '54' : '43'}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="700"
                  fill="var(--text-primary)"
                >
                  {site.name.length > 17 ? site.name.slice(0, 16) + '…' : site.name}
                </text>
                {site.rack && site.rack.length > 0 && <text x="0" y={isEndpointOfSelected ? 68 : 57}
                  textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--accent-primary)">
                  {[...new Set(site.rack.map(d => ({ switch: 'SW', olt: 'OLT', router: 'L3', optical: 'DWDM' })[d.kind]))].join(' · ')}
                </text>}
                {site.olt && <text x={site.id === 'cps' ? -16 : 0} y={isEndpointOfSelected ? 67 : 56} textAnchor="middle"
                  fontSize="10" fill="var(--text-secondary)">OLT FiberHome</text>}
              </g>
            );
          })}
        </svg>
      </MapViewport>}

      {sites.length > 0 && <div className="topology-legend">
        <span className="legend-item">
          <span className="legend-dot" style={{ background: '#059669' }} />
          Fibra íntegra
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: '#d97706' }} />
          Atenuação / Proteção 1+1
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: '#dc2626' }} />
          Corte (×) ou falha óptica
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: '#0284c7' }} />
          {north ? 'Rota IP preferida' : 'Tráfego Ativo / λ DWDM'}
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: '#4f46e5' }} />
          Manobra Ativa
        </span>
        <span style={{ marginLeft: 'auto', fontSize: '0.73rem', color: 'var(--text-muted)' }}>
          Arraste um POP ou use as setas para movê-lo. Selecione uma fibra para inspecionar tráfego e sinal. ADSS · Autossustentado / ESP · Espinado / SUB · Dutos / AÉR · Aéreo genérico.
        </span>
      </div>}
    </section>
  );
};
