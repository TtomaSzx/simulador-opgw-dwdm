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

export type InspectorTab = 'circuits' | 'optical' | 'switches';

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
  onStartManeuverForCircuit: (circuitId: string) => void;
}

const KNOWN_VLANS = [102, 205, 301, 410];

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
          <Activity size={15} />
          Circuitos
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'optical'}
          className={`tab-btn ${activeTab === 'optical' ? 'active' : ''}`}
          onClick={() => onChangeTab('optical')}
        >
          <Radio size={15} />
          OPGW &amp; DWDM
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'switches'}
          className={`tab-btn ${activeTab === 'switches' ? 'active' : ''}`}
          onClick={() => onChangeTab('switches')}
        >
          <Cpu size={15} />
          Switches &amp; VLANs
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
              const statusBadge =
                circuit.activePath === 'working'
                  ? { cls: 'badge-ok', text: 'Ativo (Principal)' }
                  : circuit.activePath === 'protection'
                    ? { cls: 'badge-warn', text: `Comutado 1+1 (${circuit.switchoverTimeMs ?? 18}ms)` }
                    : circuit.activePath === 'maneuver'
                      ? { cls: 'badge-info', text: 'Manobrado (Ativo)' }
                      : { cls: 'badge-crit', text: 'Interrompido (LOS)' };

              return (
                <div
                  key={circuit.id}
                  className={`item-box ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectCircuit(circuit.id)}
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
                        background: isActiveHere ? '#ffffff' : 'var(--bg-subtle)',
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
                          style={{ border: '1px solid #c7d2fe', cursor: 'pointer' }}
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
      </div>
    </aside>
  );
};
