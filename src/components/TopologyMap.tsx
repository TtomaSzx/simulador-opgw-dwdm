import type { ProtocolFlow } from '../engine/protocols';
import type { PopStatus } from '../engine/connectivity';
import { trafficBand, trafficBands, type LinkSample } from '../engine/linkMonitor';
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
  protocols?: ProtocolFlow;
  samples: Map<string, LinkSample>;
  pops: Map<string, PopStatus>;
  reference?: string;
  onReference: (id?: string) => void;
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
  protocols, samples, pops, reference, onReference,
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

  const isolated = sites.filter(site => pops.get(site.id)?.status === 'isolated');
  const usage = (sample: LinkSample) => sample.usage > 0 && sample.usage < 0.01
    ? '<0,01%' : sample.usage.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
  const describe = (link: OpgwLink, sample: LinkSample) => [
    link.name, link.distanceKm + ' km', sample.cut ? 'Rompimento · LOS' : sample.down ? 'Falha óptica'
      : usage(sample) + ' em uso · OSNR ' + link.estimatedOsnrDb + ' dB' + (sample.warning ? ' · Alerta óptico' : ''),
  ].join(' · ');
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
    getRouteLinks(path, links, ids).filter(l => !samples.get(l.id)?.down).map(l => geometry.get(l.id)!.d()).join(' ');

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
      </div> : <MapViewport sites={sites} view={view} change={onView} selectedSiteId={selectedSiteId}
        legend={<div className="topology-legend traffic-key">
          <div className="traffic-scale">
            {protocols && <strong>OSPF · {protocols.route || 'Sem rota'} · {protocols.problem || (protocols.delivered.toLocaleString('pt-BR') + ' Gb/s')}</strong>}
            <strong>Tráfego</strong>
            {Object.values(trafficBands).map(band => <span className="legend-item" key={band.label}>
              <span className="legend-dot" style={{ background: band.color }} />{band.label}
            </span>)}
          </div>
          {links.length > 0 && <div className="pop-summary">
            <label>Isolamento
              <select aria-label="Isolamento" className="text-input" value={reference ?? ''} onChange={e => onReference(e.target.value || undefined)}>
                <option value="">Enlaces locais</option>
                {sites.filter(site => pops.get(site.id)?.total).map(site =>
                  <option key={site.id} value={site.id}>Até {site.shortCode}</option>)}
              </select>
            </label>
            <strong role="status" className={isolated.length ? 'pop-alarm' : ''}>
              {isolated.length ? 'POPs isolados · ' + isolated.map(s => s.shortCode).join(', ') : 'Nenhum POP isolado'}
            </strong>
            <span>Borda âmbar · falha parcial ou porta desligada. <b>!</b> · alerta óptico.</span>
          </div>}
          <details>
            <summary>Como ler o mapa</summary>
            Arraste os POPs ou use as setas. Selecione uma fibra para ver o sinal e o maior uso entre RX e TX.
            O contorno azul destaca a rota selecionada. Em Enlaces locais, o POP fica isolado ao perder a última fibra ativa.
            Escolha um POP de referência para detectar também grupos sem caminho até ele.
            ADSS · autossustentado, ESP · espinado, SUB · dutos, AÉR · aéreo genérico.
          </details>
        </div>}>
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

          {/* A seleção contorna a rota sem esconder a utilização de cada fibra. */}
          {protocols && (layerMode === 'circuits' || layerMode === 'all') &&
            <g pointerEvents="none" fill="none" stroke="var(--accent-primary)" strokeWidth="13" opacity="0.28">
              {protocols.hops.map(({ edge: { circuit } }) => <path key={circuit.id}
                d={routeShape(circuit.currentRoute, circuit.currentLinkIds)} />)}
            </g>}
          {!protocols && selectedCircuit && (layerMode === 'circuits' || layerMode === 'all') && (
            <g pointerEvents="none" fill="none" strokeLinecap="round">
              {selectedCircuit.protectionType === '1+1' && selectedCircuit.activePath !== 'protection' &&
                <path d={routeShape(selectedCircuit.protectionPath, selectedCircuit.protectionLinkIds)}
                  stroke="var(--text-muted)" strokeWidth="10" strokeDasharray="4 8" opacity="0.24" />}
              {selectedCircuit.activePath !== 'down' &&
                <path d={routeShape(selectedCircuit.currentRoute, selectedCircuit.currentLinkIds)}
                  stroke="var(--accent-primary)" strokeWidth="13" opacity="0.26" />}
            </g>
          )}

          {links.map((link) => {
            const from = siteMap.get(link.from);
            const to = siteMap.get(link.to);
            if (!from || !to) return null;

            const isSelected = link.id === selectedLinkId;
            const { midX, midY, d } = geometry.get(link.id)!;

            const sample = samples.get(link.id)!;
            const band = trafficBand(sample);
            const carrying = !sample.down && sample.usage > 0;
            const channelsOnLink = new Set<string>();
            if (layerMode === 'dwdm' && carrying) {
              for (const c of circuits) {
                if (!c.serviceIssue && c.activePath !== 'down' && routeUsesLink(c.currentRoute, link.id, links, c.currentLinkIds)) {
                  channelsOnLink.add(c.dwdmChannelId);
                }
              }
            }

            return (
              <g
                key={link.id} data-link-id={link.id} data-band={band}
                role="button"
                tabIndex={0}
                aria-label={describe(link, sample)}
                onClick={() => onSelectLink(link.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectLink(link.id);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <title>{describe(link, sample)}</title>
                {/* Hit area */}
                <path d={d()} fill="none"
                  stroke="transparent"
                  strokeWidth={24}
                />

                <path d={d()} fill="none" stroke={trafficBands[band].color}
                  strokeWidth={Math.max(isSelected ? 7 : 5, channelsOnLink.size * 3 + 3)}
                  strokeDasharray={sample.down ? '7 6' : undefined}
                  strokeLinecap="round"
                />
                {carrying && !channelsOnLink.size && <path d={d()} fill="none" stroke="white"
                  strokeWidth="1.4" opacity="0.65" className="animated-traffic" />}
                {[...channelsOnLink].map((id, idx) =>
                  <path key={id} d={d((idx - (channelsOnLink.size - 1) / 2) * 3)} fill="none"
                    stroke={channelMap.get(id)?.color} strokeWidth="2" className="animated-traffic" />
                )}

                {sample.down && (
                  <g transform={`translate(${midX}, ${midY})`}>
                    <circle r="13" fill="#fef2f2" stroke="#dc2626" strokeWidth="2" />
                    <path d="M-5,-5 L5,5 M5,-5 L-5,5" stroke="#dc2626" strokeWidth="2.5" strokeLinecap="round" />
                  </g>
                )}
              </g>
            );
          })}

          {/* Rótulos acima das linhas de tráfego */}
          {links.map((link) => {
            const from = siteMap.get(link.from);
            const to = siteMap.get(link.to);
            if (!from || !to) return null;
            const isSelected = link.id === selectedLinkId;
            const { midX, midY, parallel } = geometry.get(link.id)!;
            const showCode = parallel || (link.medium && link.medium !== 'opgw');
            const compact = Math.abs(from.x - to.x) < (showCode ? 250 : 190) && Math.abs(from.y - to.y) < 170;
            const sample = samples.get(link.id)!;
            const traffic = layerMode === 'all' || layerMode === 'circuits';
            const reading = sample.cut ? 'LOS' : sample.down ? 'FALHA'
              : (sample.warning ? '! ' : '') + (traffic ? usage(sample) : link.estimatedOsnrDb + ' dB');
            const label = compact ? (traffic || sample.down || sample.warning ? reading : linkCode(link))
              : [showCode && linkCode(link), link.distanceKm + ' km', reading].filter(Boolean).join(' · ');
            const width = Math.max(56, label.length * 6.2 + 14);
            const offsetY = compact && !parallel && Math.abs(from.y - to.y) > 100 ? 21 : 0;
            return (
              <g
                key={`label-${link.id}`} data-link-label={link.id}
                transform={`translate(${midX}, ${midY + (sample.down ? 24 : offsetY)})`}
                onClick={() => onSelectLink(link.id)}
                style={{ cursor: 'pointer' }}
              >
                <title>{describe(link, sample)}</title>
                <rect
                  x={-width / 2}
                  y="-11"
                  width={width}
                  height="22"
                  rx="6"
                  fill={isSelected ? 'var(--node-selected-bg)' : 'var(--bg-surface)'}
                  stroke={sample.down ? trafficBands.down.color : sample.warning ? 'var(--status-warn)'
                    : isSelected ? 'var(--node-selected-stroke)' : 'var(--border-strong)'}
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
                  {label}
                </text>
              </g>
            );
          })}

          {/* 3. Nós (Subestações / POPs com Switches, OLT, Roteador e ROADM) */}
          {sites.map((site) => {
            const isSelected = site.id === selectedSiteId;
            const pop = pops.get(site.id)!;
            const isolated = pop.status === 'isolated';
            const hasDownPort =
              site.rack?.some(d => !d.online || d.ports.some(p => !p.up)) ||
              site.ports.some((p) => p.status === 'down') ||
              Boolean(site.olt?.ports.some((p) => p.status === 'down')) ||
              Boolean(site.router?.interfaces.some((i) => i.status === 'down'));
            const isEndpointOfSelected = protocols
              ? [protocols.config.source, protocols.config.target].some(id => protocols.byId.get(id)?.site === site.id)
              : selectedCircuit &&
              (selectedCircuit.sourceSiteId === site.id || selectedCircuit.targetSiteId === site.id);

            return (
              <g
                key={site.id} data-pop-id={site.id} data-status={pop.status}
                role="button"
                tabIndex={0}
                aria-label={`Subestação ${site.name} (${site.shortCode}) · ${pop.detail}`}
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
                <title>{site.name} · {pop.detail} · {site.rack ? site.rack.map(d => d.model).join(', ') || 'POP vazio' : site.switchModel}</title>
                {(isEndpointOfSelected || (isolated && isSelected)) && (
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
                  fill={isolated ? '#b91c1c' : isSelected ? 'var(--node-selected-bg)' : 'var(--bg-surface)'}
                  stroke={isolated ? '#ff7373' :
                    hasDownPort || pop.status === 'partial'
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
                  fill={isolated ? 'white' : isSelected ? 'var(--node-selected-text)' : 'var(--text-primary)'}
                >
                  {site.shortCode}
                </text>

                <text
                  x="0"
                  y="10"
                  textAnchor="middle"
                  fontSize={isolated ? 10 : 8.5}
                  fontWeight={isolated ? 800 : 600}
                  fill={isolated ? 'white' : isSelected ? 'var(--node-selected-sub)' : 'var(--text-muted)'}
                >
                  {isolated ? 'ISOLADO' : site.rack ? site.rack.length ? site.rack.length + ' equip.' : 'POP vazio' : site.switchModel}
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
                  {[...new Set(site.rack.map(d => ({ switch: 'SW', olt: 'OLT', router: 'L3', optical: 'DWDM', server: 'SRV', firewall: 'FW', patch: 'PP' })[d.kind]))].join(' · ')}
                </text>}
                {site.olt && <text x={site.id === 'cps' ? -16 : 0} y={isEndpointOfSelected ? 67 : 56} textAnchor="middle"
                  fontSize="10" fill="var(--text-secondary)">OLT FiberHome</text>}
              </g>
            );
          })}
        </svg>
      </MapViewport>}

    </section>
  );
};
