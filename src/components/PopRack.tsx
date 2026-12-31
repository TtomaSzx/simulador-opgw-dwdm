import { useState } from 'react';
import { Plus, Power, Trash2, Server, Router, Radio, Cable } from 'lucide-react';
import { deviceRate, kinds, session } from '../engine/rack';
import type { RackAction } from '../engine/topologyEditor';
import type { Circuit, SiteNode } from '../engine/types';

interface Props {
  site: SiteNode;
  sites: SiteNode[];
  circuits: Circuit[];
  install: () => void;
  change: (id: string, action: RackAction) => string | undefined;
}

export function PopRack({ site, sites, circuits, install, change }: Props) {
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState('');
  const devices = site.rack ?? [];
  const apply = (action: RackAction) => {
    setError(change(site.id, action) ?? '');
    setRemoving('');
  };
  return <section className="lab pop-rack" aria-label={'Rack de ' + site.name}>
    <div className="lab-row">
      <div><strong>{site.name}</strong><div>{site.shortCode} · {devices.length} no rack</div></div>
      <button className="btn btn-primary btn-sm" onClick={install}><Plus size={14} />Instalar equipamento</button>
    </div>
    {!devices.length && <div className="item-box">
      <strong>Rack vazio</strong>
      <p>Escolha um switch, uma OLT, um roteador ou um sistema óptico. Para ligar a OLT, selecione um switch deste POP.</p>
    </div>}
    {error && <strong className="lab-alert" role="alert">{error}</strong>}
    {devices.map(d => {
      const Icon = { switch: Server, olt: Radio, router: Router, optical: Cable }[d.kind];
      const services = circuits.filter(c => {
        const terminal = devices.find(t => t.id === c.sourceDevice || t.id === c.targetDevice);
        return d.kind === 'optical' ? [c.workingPath, c.protectionPath, c.currentRoute].some(path => path.includes(site.id))
          : terminal === d || terminal?.uplink === d.id;
      });
      return <article key={d.id} className="item-box lab">
        <div className="lab-row">
          <strong><Icon size={14} /> {d.label}</strong>
          <button className={'btn btn-sm ' + (d.online ? 'btn-success' : 'btn-danger')}
            aria-label={(d.online ? 'Desligar ' : 'Ligar ') + d.label}
            onClick={() => apply({ type: 'power', id: d.id })}><Power size={12} />{d.online ? 'ON' : 'OFF'}</button>
        </div>
        <div className="rack">
          <strong>{d.model}<small>{kinds[d.kind]} · {deviceRate(d)}G</small></strong>
          {d.ports.map((port, index) => <button key={port.name} disabled={!d.online}
            aria-label={d.label + ' · ' + port.name} aria-pressed={d.online && port.up}
            onClick={() => apply({ type: 'port', id: d.id, index })}
            className={d.online && port.up ? 'up' : 'down'}>{port.name}
            <small>{d.online && port.up ? 'UP' : 'DOWN'}</small></button>)}
        </div>
        {d.kind === 'router' && <span>AS {d.asn} · A sessão BGP é simulada entre dois roteadores ligados por um circuito.</span>}
        {d.kind === 'olt' && <span>{d.technology} · VLAN {d.vlan} · {d.uplink ? 'Uplink conectado' : 'Aguardando switch'}</span>}
        {(d.kind === 'olt' || d.kind === 'router') && <label>Conexão interna de {d.label}
          <select className="text-input" value={d.uplink ?? ''}
            onChange={e => apply({ type: 'connect', id: d.id, uplink: e.target.value })}>
            <option value="">{d.kind === 'olt' ? 'Sem conexão' : 'Direto à linha'}</option>
            {devices.filter(t => t.kind === 'switch').map(t =>
              <option key={t.id} value={t.id}>{t.label} · {t.model}</option>)}
          </select>
        </label>}
        {services.map(c => {
          const bgp = session(c, sites);
          return <span key={c.id}>{c.name} · VLAN {c.vlan} · {c.activePath === 'down' ? 'DOWN' : 'UP'}
            {d.kind === 'router' && bgp && <b> · {bgp.type} {bgp.status}</b>}</span>;
        })}
        <div className="lab-row">
          <span>{services.length} circuito(s)</span>
          {removing === d.id ? <div className="cost">
            <button className="btn btn-sm" onClick={() => setRemoving('')}>Cancelar</button>
            <button className="btn btn-sm btn-danger" onClick={() => apply({ type: 'remove', id: d.id })}>Confirmar remoção</button>
          </div> : <button className="btn btn-sm" onClick={() => setRemoving(d.id)}
            aria-label={'Remover ' + d.label}><Trash2 size={13} /></button>}
        </div>
      </article>;
    })}
  </section>;
}
