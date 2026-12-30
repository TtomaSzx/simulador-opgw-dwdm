import React from 'react';
import {
  Activity,
  AlertTriangle,
  Cable,
  CheckCircle2,
  Cpu,
  Network,
  Power,
  Radio,
  Router,
  Scissors,
  Wrench,
} from 'lucide-react';
import type {
  Circuit,
  DwdmChannel,
  OpgwLink,
  SiteNode,
} from '../engine/types';
import { routeUsesLink } from '../engine/networkSimulation';

export type InspectorTab = 'circuits' | 'optical' | 'switches' | 'olt_router';

interface InspectorPanelProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  sites: SiteNode[];
  links: OpgwLink[];
  channels: DwdmChannel[];
  circuits: Circuit[];
  selectedSiteId: string;
  selectedLinkId: string;
  selectedCircuitId: string | null;
  onSelectCircuit: (id: string) => void;
  onSelectLink: (id: string) => void;
  onSelectSite: (id: string) => void;
  onSetLinkStatus: (linkId: string, status: OpgwLink['status']) => void;
  onTogglePortStatus: (siteId: string, portId: string) => void;
  onTogglePortVlan: (siteId: string, portId: string, vlan: number) => void;
  onToggleOltPortStatus: (siteId: string, oltPortId: string) => void;
  onCycleOltSplitter: (siteId: string, oltPortId: string) => void;
  onToggleRouterInterfaceStatus: (siteId: string, ifaceId: string) => void;
  onAdjustRouterOspfCost: (siteId: string, ifaceId: string, delta: number) => void;
  onStartManeuverForCircuit: (circuitId: string) => void;
}

const KNOWN_VLANS = [102, 205, 301, 410, 510];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  activeTab,
  onChangeTab,
  sites,
  links,
  channels,
  circuits,
  selectedSiteId,
  selectedLinkId,
  selectedCircuitId,
  onSelectCircuit,
  onSelectLink,
  onSelectSite,
  onSetLinkStatus,
  onTogglePortStatus,
  onTogglePortVlan,
  onToggleOltPortStatus,
  onCycleOltSplitter,
  onToggleRouterInterfaceStatus,
  onAdjustRouterOspfCost,
  onStartManeuverForCircuit,
}) => {
  const selectedLink = links.find((l) => l.id === selectedLinkId) ?? links[0];
  const selectedSite = sites.find((s) => s.id === selectedSiteId) ?? sites[0];
  const channelMap = new Map(channels.map((c) => [c.id, c]));
  const siteMap = new Map(sites.map((s) => [s.id, s]));

  const formatRoute = (route: string[]) =>
    route.map((id) => siteMap.get(id)?.shortCode ?? id).join(' → ');

  return (
    <aside className="card inspector-card" aria-label="Inspetor de Rede e Configuração">
      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'circuits'}
          className={`tab-btn ${activeTab === 'circuits' ? 'active' : ''}`}
          onClick={() => onChangeTab('circuits')}
        >
          <Activity size={14} />
          Circuitos
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'optical'}
          className={`tab-btn ${activeTab === 'optical' ? 'active' : ''}`}
          onClick={() => onChangeTab('optical')}
        >
          <Radio size={14} />
          OPGW/DWDM
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'switches'}
          className={`tab-btn ${activeTab === 'switches' ? 'active' : ''}`}
          onClick={() => onChangeTab('switches')}
        >
          <Cpu size={14} />
          Switches
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'olt_router'}
          className={`tab-btn ${activeTab === 'olt_router' ? 'active' : ''}`}
          onClick={() => onChangeTab('olt_router')}
        >
          <Router size={14} />
          OLT &amp; L3
        </button>
      </div>

      <div className="inspector-body">
        {activeTab === 'circuits' && (
          <>
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Selecione um circuito para destacar seu caminho na topologia, verificar a camada óptica/VLAN ou realizar uma manobra.
            </p>
            {circuits.map((circuit) => {
              const ch = channelMap.get(circuit.dwdmChannelId);
              const isSelected = circuit.id === selectedCircuitId;
              const getDownLabel = (reason?: string) => {
                if (!reason) return 'Interrompido';
                if (reason.includes('OLT')) return 'Interrompido (OLT)';
                if (reason.includes('Roteador')) return 'Interrompido (L3)';
                if (reason.includes('VLAN') || reason.includes('Porta de cliente') || reason.includes('Uplink')) {
                  return 'Interrompido (VLAN/L2)';
                }
                if (reason.includes('LOS') || reason.includes('Rompimento')) {
                  return 'Interrompido (LOS)';
                }
                return 'Interrompido';
              };

              const statusBadge =
                circuit.activePath === 'working'
                  ? circuit.downReason
                    ? { cls: 'badge-warn', text: 'Ativo (Atenuação)' }
                    : { cls: 'badge-ok', text: 'Ativo (Principal)' }
                  : circuit.activePath === 'protection'
                    ? { cls: 'badge-warn', text: `Proteção 1+1 (~${circuit.switchoverTimeMs ?? 18}ms)` }
                    : circuit.activePath === 'maneuver'
                      ? { cls: 'badge-info', text: 'Manobrado (Ativo)' }
                      : { cls: 'badge-crit', text: getDownLabel(circuit.downReason) };

              return (
                <div
                  key={circuit.id}
                  className={`item-box ${isSelected ? 'selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onClick={() => onSelectCircuit(circuit.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectCircuit(circuit.id);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <div className="item-box-top">
                    <div>
                      <h3 className="item-title">{circuit.name}</h3>
                      <p className="item-sub">
                        {circuit.client} · <span className="mono">{circuit.bandwidth}</span>
                      </p>
                    </div>
                    <span className={`badge ${statusBadge.cls}`}>{statusBadge.text}</span>
                  </div>

                  <div className="meta-row">
                    <span className="vlan-chip">VLAN {circuit.vlan}</span>
                    {ch && (
                      <span
                        className="badge badge-neutral mono"
                        style={{ borderLeft: `3px solid ${ch.color}` }}
                      >
                        CH {ch.channelNumber} ({ch.wavelengthNm}nm)
                      </span>
                    )}
                    <span className="badge badge-neutral">
                      {circuit.protectionType === '1+1' ? 'Proteção 1+1' : 'Sem Proteção'}
                    </span>
                  </div>

                  <div style={{ marginTop: 8, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                    <strong>Rota atual:</strong>{' '}
                    <span className="mono">
                      {circuit.activePath === 'down'
                        ? 'Sem caminho disponível'
                        : formatRoute(circuit.currentRoute)}
                    </span>
                    {circuit.activePath !== 'down' && (
                      <span className="mono" style={{ marginLeft: 8, color: 'var(--text-muted)' }}>
                        ({circuit.latencyMs} ms)
                      </span>
                    )}
                  </div>

                  {circuit.downReason && (
                    <div
                      style={{
                        marginTop: 6,
                        padding: '6px 8px',
                        borderRadius: '6px',
                        background:
                          circuit.activePath === 'down'
                            ? 'var(--status-crit-bg)'
                            : 'var(--status-warn-bg)',
                        color:
                          circuit.activePath === 'down'
                            ? 'var(--status-crit)'
                            : 'var(--status-warn)',
                        fontSize: '0.74rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                      <span>{circuit.downReason}</span>
                    </div>
                  )}

                  <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectCircuit(circuit.id);
                        onStartManeuverForCircuit(circuit.id);
                      }}
                    >
                      <Network size={13} />
                      Manobrar Transporte
                    </button>
                  </div>
                </div>
              );
            })}
          </>
        )}

        {activeTab === 'optical' && selectedLink && (
          <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {links.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`btn btn-sm ${l.id === selectedLink.id ? 'btn-primary' : ''}`}
                  onClick={() => onSelectLink(l.id)}
                >
                  {l.id.replace('opgw-', '').toUpperCase()}
                </button>
              ))}
            </div>

            <div className="item-box selected">
              <div className="item-box-top">
                <div>
                  <h3 className="item-title">{selectedLink.name}</h3>
                  <p className="item-sub">{selectedLink.transmissionLine}</p>
                </div>
                <span
                  className={`badge ${
                    selectedLink.status === 'up'
                      ? 'badge-ok'
                      : selectedLink.status === 'degraded'
                        ? 'badge-warn'
                        : 'badge-crit'
                  }`}
                >
                  {selectedLink.status === 'up'
                    ? 'OPGW Íntegro'
                    : selectedLink.status === 'degraded'
                      ? 'Atenuação Alta'
                      : 'Rompido (LOS)'}
                </span>
              </div>

              <div className="meta-row mono">
                <span>Distância: {selectedLink.distanceKm} km</span>
                <span>Atenuação: {selectedLink.totalAttenuationDb} dB</span>
                <span>OSNR: {selectedLink.estimatedOsnrDb} dB</span>
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={selectedLink.status === 'cut'}
                  onClick={() => onSetLinkStatus(selectedLink.id, 'cut')}
                >
                  <Scissors size={13} />
                  Simular Rompimento
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-warning"
                  disabled={selectedLink.status === 'degraded' || selectedLink.status === 'cut'}
                  onClick={() => onSetLinkStatus(selectedLink.id, 'degraded')}
                >
                  <AlertTriangle size={13} />
                  Injetar Atenuação
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-success"
                  disabled={selectedLink.status === 'up'}
                  onClick={() => onSetLinkStatus(selectedLink.id, 'up')}
                >
                  <Wrench size={13} />
                  Reparar OPGW
                </button>
              </div>
            </div>

            <div className="item-box">
              <h3 className="item-title" style={{ marginBottom: 8 }}>
                Canais DWDM Multiplexados neste Enlace
              </h3>
              <p style={{ margin: '0 0 10px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Cada canal (λ) viaja em uma frequência de luz independente dentro da mesma fibra do cabo OPGW.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {channels.map((ch) => {
                  const circuitsInChannel = circuits.filter(
                    (c) =>
                      c.dwdmChannelId === ch.id &&
                      c.activePath !== 'down' &&
                      routeUsesLink(c.currentRoute, selectedLink.id, links)
                  );
                  const isActiveHere =
                    selectedLink.status !== 'cut' && circuitsInChannel.length > 0;

                  return (
                    <div
                      key={ch.id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        borderLeft: `4px solid ${ch.color}`,
                        background: isActiveHere ? 'var(--bg-surface)' : 'var(--bg-subtle)',
                        opacity: isActiveHere ? 1 : 0.65,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: '0.8rem' }}>{ch.label}</strong>
                        <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          {ch.frequencyThz} THz · {ch.wavelengthNm} nm
                        </span>
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                        {selectedLink.status === 'cut' ? (
                          <span style={{ color: 'var(--status-crit)' }}>Sem portadora óptica (LOS)</span>
                        ) : circuitsInChannel.length > 0 ? (
                          <span>
                            Transportando:{' '}
                            <strong>{circuitsInChannel.map((c) => c.name).join(', ')}</strong>
                          </span>
                        ) : (
                          <span>Canal livre / reserva neste trecho</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {activeTab === 'switches' && selectedSite && (
          <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {sites.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`btn btn-sm ${s.id === selectedSite.id ? 'btn-primary' : ''}`}
                  onClick={() => onSelectSite(s.id)}
                >
                  {s.shortCode}
                </button>
              ))}
            </div>

            <div className="item-box selected">
              <div className="item-box-top">
                <div>
                  <h3 className="item-title">
                    {selectedSite.name} ({selectedSite.shortCode})
                  </h3>
                  <p className="item-sub">
                    {selectedSite.switchModel} · {selectedSite.opticalEquipment}
                  </p>
                </div>
                <span className="badge badge-info">{selectedSite.substationVoltage ?? 'POP'}</span>
              </div>
              <p style={{ margin: '6px 0 0', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Desligue uma porta ou clique em uma VLAN abaixo para simular como erros de configuração L2 derrubam o circuito mesmo com o cabo OPGW íntegro.
              </p>
            </div>

            {selectedSite.ports.map((port) => (
              <div key={port.id} className="item-box">
                <div className="item-box-top">
                  <div>
                    <h4 className="item-title mono" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Cable size={14} />
                      Porta {port.name} ({port.speed} · {port.mode.toUpperCase()})
                    </h4>
                    <p className="item-sub">{port.connectedTo}</p>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${port.status === 'up' ? 'btn-success' : 'btn-danger'}`}
                    onClick={() => onTogglePortStatus(selectedSite.id, port.id)}
                    title="Alternar estado administrativo da porta"
                  >
                    <Power size={12} />
                    {port.status === 'up' ? 'UP' : 'DOWN'}
                  </button>
                </div>

                <div style={{ marginTop: 8 }}>
                  <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                    VLANs configuradas (clique para adicionar/remover):
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {KNOWN_VLANS.map((vlan) => {
                      const enabled = port.vlans.includes(vlan);
                      return (
                        <button
                          key={vlan}
                          type="button"
                          onClick={() => onTogglePortVlan(selectedSite.id, port.id, vlan)}
                          className={`vlan-chip ${enabled ? '' : 'inactive'}`}
                          style={{ border: '1px solid var(--accent-primary-border)', cursor: 'pointer' }}
                        >
                          {enabled ? <CheckCircle2 size={11} /> : null}
                          VLAN {vlan}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </>
        )}

        {activeTab === 'olt_router' && selectedSite && (
          <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {sites.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`btn btn-sm ${s.id === selectedSite.id ? 'btn-primary' : ''}`}
                  onClick={() => onSelectSite(s.id)}
                >
                  {s.shortCode}
                </button>
              ))}
            </div>

            {/* OLT Section */}
            <div className="item-box">
              <div className="item-box-top">
                <div>
                  <h3 className="item-title">
                    {selectedSite.olt ? selectedSite.olt.model : `OLT não instalada em ${selectedSite.name}`}
                  </h3>
                  <p className="item-sub">
                    {selectedSite.olt
                      ? `Uplink para Switch: ${selectedSite.olt.uplinkSpeed} · Acesso GPON / XGS-PON`
                      : 'Esta subestação atua apenas como nó de passagem/transporte.'}
                  </p>
                </div>
                {selectedSite.olt && <span className="badge badge-info">OLT Óptica</span>}
              </div>

              {selectedSite.olt && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                  {selectedSite.olt.ports.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-subtle)',
                      }}
                    >
                      <div className="item-box-top">
                        <div>
                          <div className="mono" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                            {p.name} ({p.technology})
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                            {p.description}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`btn btn-sm ${p.status === 'up' ? 'btn-success' : 'btn-danger'}`}
                          onClick={() => onToggleOltPortStatus(selectedSite.id, p.id)}
                        >
                          <Power size={12} />
                          {p.status === 'up' ? 'UP' : 'DOWN'}
                        </button>
                      </div>

                      <div className="meta-row mono" style={{ alignItems: 'center' }}>
                        <span>TX: +{p.txPowerDbm} dBm</span>
                        <span>RX ONU: {p.rxOnuAvgDbm} dBm</span>
                        <span>
                          ONUs: {p.onusOnline}/{p.onusTotal}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onCycleOltSplitter(selectedSite.id, p.id)}
                          title="Alterar taxa de divisão óptica (splitter)"
                        >
                          Splitter {p.splitterRatio}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Router L3 Section */}
            {selectedSite.router && (
              <div className="item-box selected">
                <div className="item-box-top">
                  <div>
                    <h3 className="item-title">{selectedSite.router.model}</h3>
                    <p className="item-sub mono">
                      AS {selectedSite.router.asn} · Loopback {selectedSite.router.loopbackIp}
                    </p>
                  </div>
                  <span className="badge badge-ok">Camada 3 (IP/MPLS)</span>
                </div>

                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                    Interfaces L3 &amp; Métrica OSPF:
                  </span>
                  {selectedSite.router.interfaces.map((iface) => (
                    <div
                      key={iface.id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-subtle)',
                      }}
                    >
                      <div className="item-box-top">
                        <div>
                          <div className="mono" style={{ fontSize: '0.79rem', fontWeight: 700 }}>
                            {iface.name} · {iface.ipAddress}
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                            {iface.description}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`btn btn-sm ${iface.status === 'up' ? 'btn-success' : 'btn-danger'}`}
                          onClick={() => onToggleRouterInterfaceStatus(selectedSite.id, iface.id)}
                        >
                          <Power size={12} />
                          {iface.status === 'up' ? 'UP' : 'DOWN'}
                        </button>
                      </div>
                      <div className="meta-row" style={{ alignItems: 'center' }}>
                        <span className="vlan-chip">VLAN {iface.vlan}</span>
                        <span className="mono">OSPF Cost: {iface.ospfCost}</span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onAdjustRouterOspfCost(selectedSite.id, iface.id, -5)}
                        >
                          -5
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onAdjustRouterOspfCost(selectedSite.id, iface.id, 5)}
                        >
                          +5
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {selectedSite.router.bgpPeers.length > 0 && (
                  <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                      Sessões BGP (iBGP / MPLS VPN):
                    </span>
                    {selectedSite.router.bgpPeers.map((peer) => (
                      <div
                        key={peer.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '6px 10px',
                          borderRadius: '6px',
                          border: '1px solid var(--border-subtle)',
                          background: 'var(--bg-subtle)',
                          fontSize: '0.75rem',
                        }}
                      >
                        <div>
                          <strong className="mono">{peer.peerIp}</strong> ({peer.peerSiteName}) ·{' '}
                          <span className="mono">VRF {peer.vrf}</span>
                        </div>
                        <span className={`badge ${peer.status === 'Established' ? 'badge-ok' : 'badge-crit'}`}>
                          {peer.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
