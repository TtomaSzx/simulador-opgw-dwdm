import { cableAt, circuitAt, pin } from '../engine/cabling';
import { media } from '../engine/fiberMedia';
import { PopRack } from './PopRack';
import { endpoint, session } from '../engine/rack';
import type { RackAction } from '../engine/topologyEditor';
import { OpticalLab } from './OpticalLab';
import { FiberPanel, SwitchPanel } from './EquipmentPanel';
import type { SwitchModel } from '../engine/equipment';
import type { Amplification } from '../engine/types';
import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cable,
  CheckCircle2,
  Cpu,
  Network,
  Plus,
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
import {
  bandwidthToGbps, linkCode, getRouteLinks,
  routeUsesLink,
  type AddCircuitInput,
  type AddOpgwLinkInput,
} from '../engine/networkSimulation';

export type InspectorTab = 'circuits' | 'optical' | 'switches' | 'olt_router';

interface InspectorPanelProps {
  north: boolean;
  custom: boolean;
  openRack: (id: string, index: number) => void;
  onAddPop: () => void;
  onRack: (id: string, action: RackAction) => string | undefined;
  onAddEquipment: (unit?: number) => void;
  peeringPanel: React.ReactNode;
  onSwitchModel: (id: string, model: SwitchModel) => void;
  onAmplification: (id: string, mode: Amplification) => void;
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
  onAddCircuit: (input: AddCircuitInput) => string | undefined;
  onAddOpgwLink: (input: AddOpgwLinkInput) => string | undefined;
}

const KNOWN_VLANS = [102, 205, 301, 410, 510];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  north, custom, openRack, onAddPop, onRack, onAddEquipment, peeringPanel, onSwitchModel, onAmplification,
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
  onAddCircuit,
  onAddOpgwLink,
}) => {
  const first = sites[0];
  const last = sites.at(-1);
  const serviceVlan = first?.olt?.ports[0]?.serviceVlan ?? last?.olt?.ports[0]?.serviceVlan;
  const [showNewCircuit, setShowNewCircuit] = useState(false);
  const [newCircuitName, setNewCircuitName] = useState('');
  const [newCircuitClient, setNewCircuitClient] = useState('');
  const [newCircuitSrc, setNewCircuitSrc] = useState(first?.id ?? '');
  const [newCircuitDst, setNewCircuitDst] = useState(last?.id ?? '');
  const [srcPort, setSrcPort] = useState('');
  const [dstPort, setDstPort] = useState('');
  const [srcDevice, setSrcDevice] = useState('');
  const [dstDevice, setDstDevice] = useState('');
  const [newCircuitBw, setNewCircuitBw] = useState<'1G' | '10G' | '100G'>(
    [first, last].some(site => site?.switchModel === 'DM 4360') ? '1G' : '10G');
  const [newCircuitVlan, setNewCircuitVlan] = useState(String(circuits.length ? 600 : serviceVlan ?? 600));
  const [newCircuitCh, setNewCircuitCh] = useState(channels[0]?.id ?? '');
  const [newCircuitProt, setNewCircuitProt] = useState<'1+1' | 'unprotected'>('unprotected');
  const [circuitFormError, setCircuitFormError] = useState<string | null>(null);

  const [showNewLink, setShowNewLink] = useState(false);
  const [newLinkFrom, setNewLinkFrom] = useState(sites.at(-2)?.id ?? '');
  const [newLinkTo, setNewLinkTo] = useState(last?.id ?? '');
  const [medium, setMedium] = useState<keyof typeof media>('opgw');
  const [newLinkLine, setNewLinkLine] = useState('');
  const [attenuation, setAttenuation] = useState('0.21');
  const [newLinkKm, setNewLinkKm] = useState('155');
  const [linkFormError, setLinkFormError] = useState<string | null>(null);

  const [customVlanByPort, setCustomVlanByPort] = useState<Record<string, string>>({});

  const selectedLink = links.find((l) => l.id === selectedLinkId) ?? links[0];
  const selectedSite = sites.find((s) => s.id === selectedSiteId) ?? sites[0];
  const channelMap = new Map(channels.map((c) => [c.id, c]));
  const siteMap = new Map(sites.map((s) => [s.id, s]));

  const deviceField = (id: string, value: string, choose: (next: string) => void, direction: string) => {
    const site = siteMap.get(id);
    if (!site?.rack) return null;
    const terminals = site.rack.filter(d => d.kind !== 'optical' && d.kind !== 'patch');
    const device = endpoint(site, value);
    const src = direction === 'origem';
    const selectPort = src ? setSrcPort : setDstPort;
    return <div className="form-field">
      <label htmlFor={'terminal-' + direction}>Equipamento de {direction}</label>
      <select id={'terminal-' + direction} className="text-input" value={value} required
        onChange={e => {
          choose(e.target.value);
          selectPort('');
          const device = endpoint(site, e.target.value);
          if (device?.vlan) setNewCircuitVlan(String(device.vlan));
          if (device?.model === 'DATACOM DM 4360') setNewCircuitBw('1G');
        }}>
        <option value="">{terminals.length ? 'Escolher no rack' : 'Instale um terminal'}</option>
        {terminals.map(d => <option value={d.id} key={d.id}>{d.label} · {d.model}</option>)}
      </select>
      {device && ['switch', 'server', 'firewall'].includes(device.kind) && <>
        <label htmlFor={'port-' + direction}>Porta de {direction}</label>
        <select id={'port-' + direction} className="text-input" value={src ? srcPort : dstPort} onChange={e => selectPort(e.target.value)}>
          <option value="">{device.kind === 'switch' ? 'Primeira porta livre' : 'Padrão · ' + device.ports[0].name}</option>
          {device.ports.map((p, index) => {
            const cable = cableAt(site.cables ?? [], pin(device.id, index));
            const used = device.kind === 'switch' && (cable || circuitAt(circuits, device.id, index));
            return <option key={index} value={index} disabled={!!used || !p.up}>
              {p.name} {p.label} {!p.up ? '· DOWN' : used ? '· Ocupada' : cable ? '· ' + cable.label : ''}
            </option>;
          })}
        </select>
      </>}
    </div>;
  };

  const inspectCircuit = (circuit: Circuit) => {
    if (!circuit.switchedTransit) return onSelectCircuit(circuit.id);
    const firstLink = links.find(l => l.from === circuit.sourceSiteId && l.to === circuit.workingPath[1]);
    if (firstLink) onSelectLink(firstLink.id);
  };

  const formatRoute = (route: string[]) =>
    route.map((id) => siteMap.get(id)?.shortCode ?? id).join(' → ');

  return (
    <aside className="card inspector-card" aria-label="Inspetor de Rede e Configuração">
      <div className={custom ? "tabs-bar custom-tabs" : "tabs-bar"} role="tablist">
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
          Enlaces
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'switches'}
          className={`tab-btn ${activeTab === 'switches' ? 'active' : ''}`}
          onClick={() => onChangeTab('switches')}
        >
          <Cpu size={14} />
          {custom ? 'POP e rack' : 'Switches'}
        </button>
        {!custom && <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'olt_router'}
          className={`tab-btn ${activeTab === 'olt_router' ? 'active' : ''}`}
          onClick={() => onChangeTab('olt_router')}
        >
          <Router size={14} />
          OLT &amp; L3
        </button>}
      </div>

      <div className="inspector-body" key={activeTab}>
        {sites.length < 2 && <section className="lab item-box">
          <strong>{first ? 'Adicione o segundo POP' : 'Comece pelo primeiro POP'}</strong>
          <span>Instale os equipamentos, conecte dois pontos por fibra e provisione um circuito.</span>
          <button className="btn btn-primary" onClick={onAddPop}>{first ? 'Adicionar outro POP' : 'Criar POP'}</button>
        </section>}
        {sites.length >= 2 && !links.length && activeTab !== 'optical' && <section className="lab item-box">
          <strong>Conecte os POPs</strong>
          <button className="btn btn-primary" onClick={() => {
            setShowNewLink(true);
            onChangeTab('optical');
          }}>Criar primeiro enlace</button>
        </section>}
        {links.length > 0 && !circuits.length && activeTab !== 'circuits' && <section className="lab item-box">
          <strong>O enlace está no mapa. Agora escolha a VLAN e a banda.</strong>
          <button className="btn btn-primary" onClick={() => {
            setShowNewCircuit(true);
            onChangeTab('circuits');
          }}>Criar primeiro circuito</button>
        </section>}
        {activeTab === 'circuits' && links.length > 0 && (
          <>
            {peeringPanel}
            {north && <p className="item-sub">As sessões A e B usam os transportes originais. Outros circuitos são independentes.</p>}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                {north ? 'A rota BGP fica destacada no mapa.' : 'Selecione um circuito para destacar ou manobrar.'}
              </p>
              <button
                type="button"
                className={`btn btn-sm ${showNewCircuit ? '' : 'btn-primary'}`}
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                onClick={() => {
                  setShowNewCircuit((v) => !v);
                  setCircuitFormError(null);
                }}
              >
                {!showNewCircuit && <Plus size={13} />}
                {showNewCircuit ? 'Fechar' : 'Novo Circuito'}
              </button>
            </div>

            {showNewCircuit && (
              <form
                className="form-panel"
                onSubmit={(e) => {
                  e.preventDefault();
                  const err = onAddCircuit({
                    requestedSourcePort: srcPort === '' ? undefined : Number(srcPort),
                    requestedTargetPort: dstPort === '' ? undefined : Number(dstPort),
                    sourceDevice: srcDevice || undefined,
                    targetDevice: dstDevice || undefined,
                    name: newCircuitName,
                    client: newCircuitClient,
                    sourceSiteId: newCircuitSrc,
                    targetSiteId: newCircuitDst,
                    bandwidth: newCircuitBw,
                    vlan: Number(newCircuitVlan),
                    dwdmChannelId: newCircuitCh,
                    protectionType: newCircuitProt,
                  });
                  if (err) {
                    setCircuitFormError(err);
                    return;
                  }
                  setCircuitFormError(null);
                  setSrcPort('');
                  setDstPort('');
                  setNewCircuitName('');
                  setNewCircuitClient('');
                  setNewCircuitVlan(String(Math.min(4094, Number(newCircuitVlan) + 10)));
                  setShowNewCircuit(false);
                }}
              >
                <strong style={{ fontSize: '0.78rem' }}>Provisionar Novo Circuito</strong>
                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="nc-name">Nome</label>
                    <input
                      id="nc-name"
                      className="text-input"
                      placeholder="Ex: Link Empresa X"
                      value={newCircuitName}
                      onChange={(e) => setNewCircuitName(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="nc-client">Cliente</label>
                    <input
                      id="nc-client"
                      className="text-input"
                      placeholder="Ex: Indústria ABC"
                      value={newCircuitClient}
                      onChange={(e) => setNewCircuitClient(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="nc-src">Origem</label>
                    <select
                      id="nc-src"
                      className="text-input"
                      value={newCircuitSrc}
                      onChange={(e) => { setSrcDevice(''); setSrcPort(''); setNewCircuitSrc(e.target.value); }}
                    >
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor="nc-dst">Destino</label>
                    <select
                      id="nc-dst"
                      className="text-input"
                      value={newCircuitDst}
                      onChange={(e) => { setDstDevice(''); setDstPort(''); setNewCircuitDst(e.target.value); }}
                    >
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                  {deviceField(newCircuitSrc, srcDevice, setSrcDevice, 'origem')}
                  {deviceField(newCircuitDst, dstDevice, setDstDevice, 'destino')}
                  <div className="form-field">
                    <label htmlFor="nc-bw">Banda</label>
                    <select
                      id="nc-bw"
                      className="text-input"
                      value={newCircuitBw}
                      onChange={(e) => setNewCircuitBw(e.target.value as '1G' | '10G' | '100G')}
                    >
                      <option value="1G">1G</option>
                      <option value="10G">10G</option>
                      <option value="100G">100G</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor="nc-vlan">VLAN (1–4094)</label>
                    <input
                      id="nc-vlan"
                      type="number"
                      min={1}
                      max={4094}
                      className="text-input mono"
                      value={newCircuitVlan}
                      onChange={(e) => setNewCircuitVlan(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="nc-ch">Canal DWDM (λ)</label>
                    <select
                      id="nc-ch"
                      className="text-input"
                      value={newCircuitCh}
                      onChange={(e) => setNewCircuitCh(e.target.value)}
                    >
                      {channels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          CH {ch.channelNumber} ({ch.rate})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor="nc-prot">Proteção</label>
                    <select
                      id="nc-prot"
                      className="text-input"
                      value={newCircuitProt}
                      onChange={(e) => setNewCircuitProt(e.target.value as '1+1' | 'unprotected')}
                    >
                      <option value="1+1">Proteção 1+1</option>
                      <option value="unprotected">Sem Proteção</option>
                    </select>
                  </div>
                </div>
                {circuitFormError && (
                  <span style={{ fontSize: '0.73rem', color: 'var(--status-crit)' }}>
                    {circuitFormError}
                  </span>
                )}
                <button type="submit" className="btn btn-sm btn-primary">
                  Criar e Provisionar Circuito
                </button>
              </form>
            )}
            {circuits.map((circuit) => {
              const ch = channelMap.get(circuit.dwdmChannelId);
              const isSelected = circuit.id === selectedCircuitId;
              const src = endpoint(siteMap.get(circuit.sourceSiteId), circuit.sourceDevice);
              const dst = endpoint(siteMap.get(circuit.targetSiteId), circuit.targetDevice);
              const bgp = session(circuit, sites);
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
                    : { cls: 'badge-ok', text: north ? 'Transporte UP' : 'Ativo (Principal)' }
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
                  onClick={() => inspectCircuit(circuit)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      inspectCircuit(circuit);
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
                      {circuit.protectionType === '1+1' ? 'Proteção 1+1' : 'Sem 1+1'}
                    </span>
                  </div>

                  <div style={{ marginTop: 8, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                    <strong>Rota atual:</strong>{' '}
                    <span className="mono">
                      {circuit.activePath === 'down'
                        ? 'Sem caminho disponível'
                        : formatRoute(circuit.currentRoute)}
                      {circuit.activePath !== 'down' && <small className="route-codes">
                        {getRouteLinks(circuit.currentRoute, links, circuit.currentLinkIds).map(linkCode).join(' → ')}
                      </small>}
                    </span>
                    {circuit.activePath !== 'down' && (
                      <span className="mono" style={{ marginLeft: 8, color: 'var(--text-muted)' }}>
                        ({circuit.latencyMs} ms)
                      </span>
                    )}
                  </div>

                  {circuit.protectionType === '1+1' && <p className="item-sub">
                    Principal · {getRouteLinks(circuit.workingPath, links, circuit.workingLinkIds).map(linkCode).join(' → ')}
                    <br />Proteção · {getRouteLinks(circuit.protectionPath, links, circuit.protectionLinkIds).map(linkCode).join(' → ')}
                  </p>}
                  {(src || dst) && <p className="item-sub">
                    {src?.label ?? siteMap.get(circuit.sourceSiteId)?.shortCode}{circuit.sourcePort !== undefined && ' / ' + src?.ports[circuit.sourcePort].name} → {dst?.label ?? siteMap.get(circuit.targetSiteId)?.shortCode}{circuit.targetPort !== undefined && ' / ' + dst?.ports[circuit.targetPort].name}
                  </p>}
                  {circuit.serviceIssue && <p className="item-sub" style={{ color: 'var(--status-crit)' }}>Sem entrega · {circuit.serviceIssue}</p>}
                  {bgp && <p className="item-sub">
                    AS {bgp.a.asn} ↔ AS {bgp.b.asn} · <strong>{bgp.type} {bgp.status}</strong>
                  </p>}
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

                  {!north && <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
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
                  </div>}
                </div>
              );
            })}
          </>
        )}

        {activeTab === 'optical' && sites.length >= 2 && (
          <>
            <div className="item-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <h3 className="item-title" style={{ margin: 0 }}>
                  Enlaces • DWDM
                </h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={() => {
                    setShowNewLink((v) => !v);
                    setLinkFormError(null);
                  }}
                >
                  {!showNewLink && <Plus size={12} />}
                  {showNewLink ? 'Fechar' : 'Novo Enlace'}
                </button>
              </div>

              {showNewLink && (
                <form
                  className="form-panel"
                  style={{ marginBottom: 10 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const err = onAddOpgwLink({
                      medium, attenuation: Number(attenuation), from: newLinkFrom,
                      to: newLinkTo,
                      transmissionLine: newLinkLine,
                      distanceKm: Number(newLinkKm),
                    });
                    if (err) {
                      setLinkFormError(err);
                      return;
                    }
                    setLinkFormError(null);
                    setNewLinkLine('');
                    setShowNewLink(false);
                  }}
                >
                  <strong style={{ fontSize: '0.76rem' }}>Criar enlace óptico</strong>
                  <div className="form-field">
                    <label htmlFor="nl-medium">Tipo de instalação</label>
                    <select id="nl-medium" className="text-input" value={medium}
                      onChange={e => setMedium(e.target.value as keyof typeof media)}>
                      {Object.entries(media).map(([id, profile]) => <option value={id} key={id}>{profile.label}</option>)}
                    </select>
                  </div>
                  <p className="item-sub">{media[medium].description}</p>
                  <div className="form-field">
                    <label htmlFor="nl-loss">Atenuação da fibra (dB/km)</label>
                    <input id="nl-loss" className="text-input mono" type="number" min="0.001" step="any"
                      required value={attenuation} onChange={e => setAttenuation(e.target.value)} />
                    <small>Valor didático ajustável conforme a fibra e o comprimento de onda.</small>
                  </div>
                  <p className="item-sub">Para um anel de dois POPs, crie duas rotas físicas independentes entre os mesmos pontos e escolha Proteção 1+1 ao criar o circuito.</p>
                  <div className="form-grid-2">
                    <div className="form-field">
                      <label htmlFor="nl-from">De</label>
                      <select
                        id="nl-from"
                        className="text-input"
                        value={newLinkFrom}
                        onChange={(e) => setNewLinkFrom(e.target.value)}
                      >
                        {sites.map((s) => (
                          <option key={s.id} value={s.id}>{s.shortCode} · {s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor="nl-to">Para</label>
                      <select
                        id="nl-to"
                        className="text-input"
                        value={newLinkTo}
                        onChange={(e) => setNewLinkTo(e.target.value)}
                      >
                        {sites.map((s) => (
                          <option key={s.id} value={s.id}>{s.shortCode} · {s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor="nl-line">Nome da rota</label>
                      <input
                        id="nl-line" placeholder="Ex. Via Norte" maxLength={48}
                        className="text-input"
                        value={newLinkLine}
                        onChange={(e) => setNewLinkLine(e.target.value)}
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="nl-km">Distância (km)</label>
                      <input
                        id="nl-km" required
                        type="number"
                        min={0.1} step={0.1}
                        max={800}
                        className="text-input mono"
                        value={newLinkKm}
                        onChange={(e) => setNewLinkKm(e.target.value)}
                      />
                    </div>
                  </div>
                  {linkFormError && (
                    <span style={{ fontSize: '0.73rem', color: 'var(--status-crit)' }}>
                      {linkFormError}
                    </span>
                  )}
                  <button type="submit" className="btn btn-sm btn-primary">
                    Adicionar enlace
                  </button>
                </form>
              )}

            </div>
            {selectedLink && <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {links.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`btn btn-sm ${l.id === selectedLink.id ? 'btn-primary' : ''}`}
                  onClick={() => onSelectLink(l.id)}
                >
                  {linkCode(l)} · {siteMap.get(l.from)?.shortCode}–{siteMap.get(l.to)?.shortCode}
                </button>
              ))}
            </div>

            <div className="item-box selected">
              <div className="item-box-top">
                <div>
                  <h3 className="item-title">{selectedLink.name}</h3>
                  <p className="item-sub">{media[selectedLink.medium ?? 'opgw'].label} · {selectedLink.transmissionLine}</p>
                </div>
                <span
                  className={`badge ${
                    selectedLink.opticalFailure ? 'badge-crit' : selectedLink.status === 'up'
                      ? 'badge-ok'
                      : selectedLink.status === 'degraded'
                        ? 'badge-warn'
                        : 'badge-crit'
                  }`}
                >
                  {selectedLink.opticalFailure ? 'Falha óptica' : selectedLink.status === 'up'
                    ? 'Fibra íntegra'
                    : selectedLink.status === 'degraded'
                      ? 'Alerta óptico'
                      : 'Rompido (LOS)'}
                </span>
              </div>

              <p className="item-sub">{media[selectedLink.medium ?? 'opgw'].description}</p>
              <div className="meta-row mono">
                <span>Distância: {selectedLink.distanceKm} km</span>
                <span>{selectedLink.baseAttenuationDbPerKm.toLocaleString('pt-BR')} dB/km</span>
                {selectedLink.status !== 'cut' && <>
                  <span>Perda total: {selectedLink.totalAttenuationDb} dB</span>
                  <span>OSNR: {selectedLink.estimatedOsnrDb} dB</span>
                </>}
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
                  disabled={selectedLink.extraAttenuationDb > 0 || selectedLink.status === 'cut'}
                  onClick={() => onSetLinkStatus(selectedLink.id, 'degraded')}
                >
                  <AlertTriangle size={13} />
                  Injetar Atenuação
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-success"
                  disabled={selectedLink.status !== 'cut' && !selectedLink.extraAttenuationDb}
                  onClick={() => onSetLinkStatus(selectedLink.id, 'up')}
                >
                  <Wrench size={13} />
                  Reparar enlace
                </button>
              </div>
            </div>

            <button className="btn btn-sm" onClick={() => {
              const monitor = document.getElementById('link-monitor');
              monitor?.focus({ preventScroll: true });
              monitor?.scrollIntoView({ block: 'center' });
            }}>Ver tráfego, conectividade e sinal</button>
            <OpticalLab link={selectedLink} links={links} circuits={circuits} onChange={onAmplification} />
            <div className="item-box">
              <h3 className="item-title">Canais DWDM &amp; Capacidade</h3>
              <p style={{ margin: '0 0 10px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Cada canal (λ) viaja em uma frequência de luz independente. A barra indica ocupação estimada em relação à taxa do transponder.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {channels.map((ch) => {
                  const circuitsInChannel = circuits.filter(
                    (c) =>
                      c.dwdmChannelId === ch.id &&
                      c.activePath !== 'down' &&
                      routeUsesLink(c.currentRoute, selectedLink.id, links, c.currentLinkIds)
                  );
                  const usedGbps = circuitsInChannel.reduce(
                    (sum, c) => sum + bandwidthToGbps(c.bandwidth),
                    0
                  );
                  const capacityGbps = bandwidthToGbps(ch.rate);
                  const overloaded = usedGbps > capacityGbps;
                  const pct = Math.min(100, Math.round((usedGbps / capacityGbps) * 100));
                  const isActiveHere =
                    selectedLink.status !== 'cut' && circuitsInChannel.length > 0;

                  return (
                    <div
                      key={ch.id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: `1px solid ${overloaded ? 'var(--status-crit-border)' : 'var(--border-subtle)'}`,
                        borderLeft: `4px solid ${ch.color}`,
                        background: isActiveHere ? 'var(--bg-surface)' : 'var(--bg-subtle)',
                        opacity: isActiveHere ? 1 : 0.65,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: '0.8rem' }}>{ch.label}</strong>
                        <span className="mono" style={{ fontSize: '0.71rem', color: overloaded ? 'var(--status-crit)' : 'var(--text-secondary)' }}>
                          {usedGbps}G / {capacityGbps}G ({Math.round((usedGbps / capacityGbps) * 100)}%)
                        </span>
                      </div>
                      <div className="capacity-bar-track">
                        <div
                          className="capacity-bar-fill"
                          style={{
                            width: `${pct}%`,
                            background: overloaded ? 'var(--status-crit)' : ch.color,
                          }}
                        />
                      </div>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                        {selectedLink.status === 'cut' ? (
                          <span style={{ color: 'var(--status-crit)' }}>Sem portadora óptica (LOS)</span>
                        ) : selectedLink.opticalFailure ? 'Fora do orçamento óptico' : circuitsInChannel.length > 0 ? (
                          <span>
                            {north ? 'Banda provisionada em ' : 'Transportando '}
                            <strong>{circuitsInChannel.map((c) => c.name).join(', ')}</strong>
                            {overloaded && (
                              <strong style={{ color: 'var(--status-crit)', marginLeft: 6 }}>
                                (Sobrecarga!)
                              </strong>
                            )}
                          </span>
                        ) : (
                          <span>Canal livre / reserva · {ch.frequencyThz} THz</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </>}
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

            {selectedSite.rack ? <PopRack key={selectedSite.id} site={selectedSite} sites={sites}
              circuits={circuits} openRack={openRack} install={onAddEquipment} change={onRack} /> : <>
            <div className="item-box selected">
              <div className="item-box-top">
                <div>
                  <h3 className="item-title">
                    {selectedSite.name} ({selectedSite.shortCode})
                  </h3>
                  <p className="item-sub">
                    {selectedSite.opticalEquipment}
                  </p>
                </div>
                <span className="badge badge-info">{selectedSite.substationVoltage ?? 'POP'}</span>
              </div>
              <SwitchPanel site={selectedSite} changeModel={onSwitchModel} toggle={onTogglePortStatus} />
              <p className="item-sub">
                Desligue uma porta ou clique em uma VLAN abaixo para simular como erros de configuração L2 derrubam o circuito mesmo com a fibra íntegra.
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
                    {Array.from(new Set([...(north ? [601, 602] : KNOWN_VLANS), ...circuits.map(c => c.vlan), ...port.vlans]))
                      .sort((a, b) => a - b)
                      .map((vlan) => {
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
                  <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                    <input
                      type="number"
                      min={1}
                      max={4094}
                      placeholder="VLAN customizada (ex: 600)"
                      className="text-input mono"
                      style={{ flex: 1 }}
                      value={customVlanByPort[port.id] ?? ''}
                      onChange={(e) =>
                        setCustomVlanByPort((prev) => ({ ...prev, [port.id]: e.target.value }))
                      }
                      aria-label={`Adicionar VLAN customizada na porta ${port.name}`}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        const parsed = Math.round(Number(customVlanByPort[port.id]));
                        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 4094) return;
                        if (!port.vlans.includes(parsed)) {
                          onTogglePortVlan(selectedSite.id, port.id, parsed);
                        }
                        setCustomVlanByPort((prev) => ({ ...prev, [port.id]: '' }));
                      }}
                    >
                      <Plus size={12} />
                      Add VLAN
                    </button>
                  </div>
                </div>
              </div>
            ))}
            </>}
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

            {selectedSite.rack && <PopRack key={selectedSite.id} site={selectedSite} sites={sites}
              circuits={circuits} openRack={openRack} install={onAddEquipment} change={onRack} />}
            {/* OLT Section */}
            {!selectedSite.rack && <div className="item-box">
              <div className="item-box-top">
                <div>
                  <h3 className="item-title">
                    {selectedSite.olt ? selectedSite.olt.model : `OLT não instalada em ${selectedSite.name}`}
                  </h3>
                  <p className="item-sub">
                    {selectedSite.olt
                      ? `Uplink de referência: ${selectedSite.olt.uplinkSpeed} · Acesso GPON / XGS-PON`
                      : 'Sem acesso PON neste POP.'}
                  </p>
                </div>
                {selectedSite.olt && <span className="badge badge-info">OLT Óptica</span>}
              </div>

              {selectedSite.olt && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                  {selectedSite.switchModel === 'DM 4360' && selectedSite.olt.uplinkSpeed !== '1G' && (
                    <span className="item-sub">O perfil de 1G não comporta o uplink de referência de 10G.</span>
                  )}
                  <FiberPanel site={selectedSite} toggle={onToggleOltPortStatus} />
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
            </div>}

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
                        <span className="mono">Custo OSPF{north && selectedSite.id === 'rbr' ? ' de retorno' : ''}: {iface.ospfCost}</span>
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
