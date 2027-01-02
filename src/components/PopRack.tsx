import { accessPath, circuitPath, serviceOf } from '../engine/cabling';
import { useState } from 'react';
import { Plus, Power, Trash2, Server, Router, Radio, Cable, Shield, PanelsTopLeft } from 'lucide-react';
import { deviceRate, kinds, session, rackSize, topUnit, usedUnits } from '../engine/rack';
import type { RackAction } from '../engine/topologyEditor';
import type { Circuit, SiteNode } from '../engine/types';

interface Props {
  site: SiteNode;
  sites: SiteNode[];
  circuits: Circuit[];
  openRack: (id: string, index: number) => void;
  install: (unit?: number) => void;
  change: (id: string, action: RackAction) => string | undefined;
}

export function PopRack({ site, sites, circuits, openRack, install, change }: Props) {
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [removing, setRemoving] = useState('');
  const devices = site.rack ?? [];
  const slots = rackSize(devices, site.rackUnits);
  const used = usedUnits(devices);
  const apply = (action: RackAction) => {
    setError(change(site.id, action) ?? '');
    if ('id' in action) setSelected(action.id);
    setRemoving('');
  };
  return <section className="lab pop-rack" aria-label={'Rack de ' + site.name}>
    <div className="lab-row">
      <div><strong>{site.name}</strong><div>{site.shortCode} · {devices.length} no rack</div></div>
      <button className="btn btn-primary btn-sm" onClick={() => install()}><Plus size={14} />Instalar equipamento</button>
    </div>
    <button className="btn btn-primary" onClick={() => openRack(devices[0]?.id ?? '', 0)}>Abrir rack interativo</button>
    <div className="cabinet" aria-label="Vista frontal do rack" role="group">
      <div className="cabinet-title"><b>{site.shortCode} · RACK 01</b><span>{used} / {slots} U</span></div>
      {Array.from({ length: slots }, (_, i) => {
        const device = devices.find(d => d.unit <= slots - i && topUnit(d) >= slots - i);
        if (device && topUnit(device) !== slots - i) return null;
        const unit = String(slots - i).padStart(2, '0');
        if (!device) return <button key={i} className="cabinet-slot vacant" onClick={() => install(slots - i)}
          aria-label={'Instalar na posição U' + unit}><span>{unit}</span><span>+ Livre</span></button>;
        const condition = !device.online ? 'OFF' : device.ports.some(p => !p.up) ? 'ALM' : 'ON';
        return <button key={i} className={'cabinet-slot ' + device.kind}
          aria-label={'Inspecionar ' + device.label} aria-pressed={selected === device.id}
          onClick={() => {
            setSelected(device.id);
            const panel = document.getElementById(device.id);
            panel?.focus({ preventScroll: true });
            panel?.scrollIntoView({ block: 'nearest' });
          }}>
          <span>{unit}{topUnit(device) !== device.unit && <><br />–<br />{device.unit}</>}</span>
          <span className="chassis">
            <span className="face-name"><b>{device.label}</b><small>{device.model}</small></span>
            <span className="face-ports" aria-hidden="true">
              {device.ports.slice(0, 2).map(port => <i key={port.name} className={device.online && port.up ? 'lit' : ''} />)}
            </span>
            <span className={'face-light ' + condition}>{condition}</span>
          </span>
        </button>;
      })}
      <div className="rack-grill" />
    </div>
    <small>Vista compacta · selecione uma unidade livre para instalar. Abra o rack interativo para configurar portas, cabos e serviços.</small>
    {!devices.length && <div className="item-box">
      <strong>Rack vazio</strong>
      <p>Instale um switch, uma OLT, um servidor, um firewall ou outro equipamento. Para ligar a OLT, selecione um switch deste POP.</p>
    </div>}

    {devices.map(d => {
      const Icon = { switch: Server, olt: Radio, router: Router, optical: Cable, server: Server, firewall: Shield, patch: PanelsTopLeft }[d.kind];
      const services = circuits.filter(c => {
        return d.kind === 'optical' ? [c.workingPath, c.protectionPath, c.currentRoute].some(path => path.includes(site.id))
          : circuitPath(site, c).some(j => j.device.id === d.id);
      });
      return <article key={d.id} id={d.id} tabIndex={-1}
        className={'item-box lab' + (selected === d.id ? ' selected' : '')}>
        <div className="lab-row">
          <strong><Icon size={14} /> U{d.unit} · {d.label}</strong>
          {d.kind !== 'patch' && <button className={'btn btn-sm ' + (d.online ? 'btn-success' : 'btn-danger')}
            aria-label={(d.online ? 'Desligar ' : 'Ligar ') + d.label}
            onClick={() => apply({ type: 'power', id: d.id })}><Power size={12} />{d.online ? 'ON' : 'OFF'}</button>}
        </div>
        <div className="rack">
          <strong>{d.model}<small>{kinds[d.kind]}{d.kind !== 'patch' && ' · ' + deviceRate(d) + 'G'}</small></strong>
          {d.ports.length > 2 ? <button className="up" onClick={() => openRack(d.id, 0)}>
            {d.kind === 'patch' ? '24 pares' : d.ports.length + ' portas'}<small>Inspecionar</small>
          </button> : d.ports.map((port, index) => <button key={port.name} disabled={!d.online}
            aria-label={d.label + ' · ' + port.name} aria-pressed={d.online && port.up}
            onClick={() => apply({ type: 'port', id: d.id, index })}
            className={d.online && port.up ? 'up' : 'down'}>{port.name}
            <small>{d.online && port.up ? 'UP' : 'DOWN'}</small></button>)}
        </div>
        {d.kind === 'server' && <span>{serviceOf(d)} · {d.stopped ? 'Parado' : d.online ? 'Ativo' : 'OFF'}</span>}
        {d.kind === 'firewall' && <span>Bloqueios · {d.blocked?.join(', ') || 'Nenhum'}</span>}
        {d.kind === 'router' && <span>AS {d.asn} · A sessão BGP é simulada entre dois roteadores ligados por um circuito.</span>}
        {d.kind === 'olt' && <span>{d.technology} · VLAN {d.vlan} · {accessPath(site, d).at(-1)?.device.kind === 'switch' ? 'Uplink conectado' : 'Aguardando switch'}</span>}
        {(d.kind === 'olt' || d.kind === 'router') && <label>Conexão interna de {d.label}
          <select className="text-input" value={d.uplink ?? (d.wired ? 'wired' : '')}
            onChange={e => apply({ type: 'connect', id: d.id, uplink: e.target.value })}>
            {d.wired && !d.uplink && <option value="wired" disabled>Ver cabeamento no rack</option>}
            <option value="">{d.kind === 'olt' ? 'Sem conexão' : 'Direto à linha'}</option>
            {devices.filter(t => t.kind === 'switch').map(t =>
              <option key={t.id} value={t.id}>{t.label} · {t.model}</option>)}
          </select>
        </label>}
        {services.map(c => {
          const bgp = session(c, sites);
          return <span key={c.id}>{c.name} · VLAN {c.vlan} · {c.activePath === 'down' ? 'DOWN' : c.serviceIssue ?? 'UP'}
            {d.kind === 'router' && bgp && <b> · {bgp.type} {bgp.status}</b>}</span>;
        })}
        {error && selected === d.id && <strong className="lab-alert" role="alert">{error}</strong>}
        <div className="lab-row">
          <span>{services.length} circuito(s)</span>
          {removing === d.id ? <div className="confirm-removal">
            <button className="btn btn-sm" onClick={() => setRemoving('')}>Cancelar</button>
            <button className="btn btn-sm btn-danger" onClick={() => apply({ type: 'remove', id: d.id })}>Confirmar remoção</button>
          </div> : <button className="btn btn-sm" onClick={() => { setError(''); setRemoving(d.id); }}
            aria-label={'Remover ' + d.label}><Trash2 size={13} /></button>}
        </div>
      </article>;
    })}
  </section>;
}
