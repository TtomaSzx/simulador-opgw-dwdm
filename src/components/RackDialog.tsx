import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Cable as CableIcon, Copy, Download, Plus, Power, X } from 'lucide-react';
import { cableAt, canCable, circuitAt, circuitPath, jack, media, otherPin, pin, serviceOf, services,
  through, trace, traceCsv, traceRows, type Cable, type Jack } from '../engine/cabling';
import { heightOf, kinds, rackSize, rackSizes, topUnit, usedUnits, type RackDevice } from '../engine/rack';
import type { Circuit, SiteNode } from '../engine/types';
import type { RackAction } from '../engine/topologyEditor';
import '../styles/rackDialog.css';

interface Props {
  site: SiteNode;
  sites: SiteNode[];
  circuits: Circuit[];
  initial: string;
  selectSite: (id: string, key?: string) => void;
  change: (id: string, action: RackAction) => string | undefined;
  install: (unit?: number) => void;
  close: () => void;
}

const accents = { switch: '#65b4ff', router: '#4cddcb', olt: '#aca0ff', optical: '#ffd477',
  firewall: '#ffaa5f', server: '#bc98ff', patch: '#b0c2d7' };
const describe = (j: Jack) => j.device.label + ' · ' + j.port.name;
const isUp = (j: Jack) => j.device.online && j.port.up;

function Wires({ site, highlight }: { site: SiteNode; highlight: Set<string> }) {
  const svg = useRef<SVGSVGElement>(null);
  const [points, setPoints] = useState(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const box = svg.current!.parentElement!;
    const measure = () => {
      const bounds = box.getBoundingClientRect();
      const next = new Map<string, { x: number; y: number }>();
      box.querySelectorAll<HTMLElement>('[data-pin]').forEach(el => {
        const rect = el.getBoundingClientRect();
        next.set(el.dataset.pin!, { x: rect.left - bounds.left + rect.width / 2,
          y: rect.top - bounds.top + rect.height - 4 });
      });
      setPoints(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [site]);
  return <svg ref={svg} className="ru-wires" aria-hidden="true">
    {(site.cables ?? []).map(c => {
      const a = points.get(c.a), b = points.get(c.b);
      if (!a || !b) return null;
      const active = highlight.has(c.a) || highlight.has(c.b);
      const ok = isUp(jack(site.rack!, c.a)!) && isUp(jack(site.rack!, c.b)!);
      const color = ok ? media[c.medium].color : '#ff6868';
      const dy = Math.sign(b.y - a.y || 1) * Math.max(42, Math.abs(a.y - b.y) * .52);
      const bend = Math.abs(a.x - b.x) < 40 ? (a.x > 170 ? -65 : 65) : 0;
      const d = 'M' + a.x + ' ' + a.y + ' C' + (a.x + bend) + ' ' + (a.y + dy) + ' ' +
        (b.x + bend) + ' ' + (b.y - dy) + ' ' + b.x + ' ' + b.y;
      return <g key={c.a} opacity={active ? 1 : .65} fill={color}>
        <path d={d} fill="none" stroke="#09111d" strokeWidth={active ? 6 : 4} />
        <path d={d} fill="none" stroke={color} strokeWidth={active ? 3 : 2} strokeDasharray={ok ? undefined : '6 4'} />
        <circle cx={a.x} cy={a.y} r="3.5" /><circle cx={b.x} cy={b.y} r="3.5" />
      </g>;
    })}
  </svg>;
}

function Route({ site, start, choose }: { site: SiteNode; start: string; choose: (key: string) => void }) {
  const [status, setStatus] = useState('');
  const rows = traceRows(site, start);
  const steps = trace(site, start);
  const text = rows.map(row => row.filter(Boolean).join(' · ')).join('\n');
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setStatus('Rota copiada.'); }
    catch { setStatus('manual'); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF', traceCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rota-' + site.shortCode + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return <section className="ru-card">
    <div className="ru-flex"><strong>Rota no rack</strong><span>{rows.length} portas</span></div>
    <ol className="ru-route">
      {steps.map(({ jack: j, via }, i) => <li key={j.key}>
        {i > 0 && <small style={{ color: via ? media[via.medium].color : undefined }}>
          {via ? media[via.medium].label + ' · ' + via.label : 'Passagem interna'}
        </small>}
        <button onClick={() => choose(j.key)}><b>{j.device.label}</b> · {j.port.name}
          <small>U{j.device.unit} · {isUp(j) ? 'UP' : 'DOWN'} {j.port.label}</small>
        </button>
      </li>)}
    </ol>
    <div className="ru-flex">
      <button onClick={copy}><Copy size={13} />Copiar texto</button>
      <button onClick={download}><Download size={13} />Exportar CSV</button>
    </div>
    {status === 'manual' ? <textarea readOnly value={text} onFocus={e => e.target.select()} /> : <span role="status">{status}</span>}
  </section>;
}

interface PanelProps {
  site: SiteNode;
  j: Jack;
  circuits: Circuit[];
  choose: (key: string) => void;
  apply: (action: RackAction) => boolean;
  remote: (circuit: Circuit) => void;
}

function PortPanel({ site, j, circuits, choose, apply, remote }: PanelProps) {
  const { device: d, index, port, key } = j;
  const cables = site.cables ?? [];
  const rack = site.rack!;
  const cable = cableAt(cables, key);
  const peer = cable && jack(rack, otherPin(cable, key));
  const cross = through(j);
  const used = d.kind === 'switch' && circuitAt(circuits, d.id, index);
  const [destination, setDestination] = useState('');
  const [target, setTarget] = useState('');
  const [medium, setMedium] = useState<Cable['medium']>(cable?.medium ?? 'cat6');
  const [name, setName] = useState(cable?.label ?? '');
  const [label, setLabel] = useState(port.label ?? '');
  const [editing, setEditing] = useState(false);
  const [remove, setRemove] = useState(false);
  const targets = rack.filter(t => t !== d && t.kind !== 'optical');
  const dest = targets.find(t => t.id === destination);
  const pathServices = circuits.filter(c => circuitPath(site, c).some(p => p.key === key));
  const paired = cross && jack(rack, cross);
  return <>
    <section className="ru-card">
      <div className="ru-flex">
        <strong>{d.label} · {port.name}</strong>
        <button onClick={() => apply({ type: 'port', id: d.id, index })} className={port.up ? 'ru-ok' : 'ru-down'}
          aria-label={port.up ? 'Desligar porta' : 'Ligar porta'}>{port.up ? 'Porta UP' : 'Porta DOWN'}</button>
      </div>
      <small>U{d.unit} · {d.model}{!d.online && ' · Equipamento desligado'}</small>
      {pathServices.map(c => <div key={c.id} className="ru-stack"><span className={c.activePath === 'down' || c.serviceIssue ? 'ru-down' : 'ru-ok'}>
        {c.name} · VLAN {c.vlan} · {c.activePath === 'down' ? c.downReason : c.serviceIssue ?? 'Em operação'}
      </span>
        {c.sourceDevice && c.targetDevice && <button onClick={() => remote(c)}>Ver POP remoto · {c.name}</button>}
      </div>)}
      <form className="ru-flex" onSubmit={e => { e.preventDefault(); apply({ type: 'label', id: d.id, index, text: label }); }}>
        <input aria-label="Identificação da porta" maxLength={48} value={label} placeholder="Identificação da porta"
          onChange={e => setLabel(e.target.value)} />
        <button disabled={label === (port.label ?? '')}>Salvar</button>
      </form>
      {paired && <button onClick={() => choose(paired.key)}>Ver {d.kind === 'patch' ? 'outra face' : 'par'} · {paired.port.name}</button>}
      {used && <span>Porta reservada para o circuito {used.name}.</span>}
      {!canCable(j) && <span>Interface funcional da simulação. Use o painel de enlaces para o transporte óptico.</span>}
      {peer && cable && <>
        <button className="ru-peer" onClick={() => choose(peer.key)}>Ir à outra ponta → {describe(peer)}</button>
        <small style={{ color: media[cable.medium].color }}>{media[cable.medium].label} · {cable.label}</small>
        {!editing && <div className="ru-flex">
          <button onClick={() => { setEditing(true); setRemove(false); }}>Editar cabo</button>
          {remove ? <>
            <button onClick={() => setRemove(false)}>Cancelar</button>
            <button className="ru-down" onClick={() => {
              if (apply({ type: 'uncable', key })) { setRemove(false); setName(''); }
            }}>Confirmar remoção</button>
          </> : <button onClick={() => setRemove(true)}>Remover cabo</button>}
        </div>}
      </>}
      {canCable(j) && !used && !cable && !editing &&
        <button className="ru-primary" onClick={() => setEditing(true)}>Conectar esta porta</button>}
      {editing && <form className="ru-stack" onSubmit={e => {
        e.preventDefault();
        const next = { a: key, b: peer?.key ?? target, medium, label: name };
        if (apply({ type: 'cable', cable: next })) { setEditing(false); setName(name.trim()); setTarget(''); }
      }}>
        {!peer && <>
          <label>Equipamento de destino
            <select required value={destination} onChange={e => { setDestination(e.target.value); setTarget(''); }}>
              <option value="">Selecione no rack</option>
              {targets.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <label>Porta de destino
            <select required value={target} onChange={e => setTarget(e.target.value)}>
              <option value="">Escolha a porta</option>
              {dest?.ports.map((p, i) => {
                const ref = pin(dest.id, i);
                if (!canCable(jack(rack, ref)!)) return null;
                const busy = cableAt(cables, ref) || (dest.kind === 'switch' && circuitAt(circuits, dest.id, i));
                return <option key={i} value={ref} disabled={!!busy}>{p.name} {p.label}{busy ? ' · Ocupada' : ''}</option>;
              })}
            </select>
          </label>
        </>}
        <label>Tipo do cabo
          <select value={medium} onChange={e => setMedium(e.target.value as Cable['medium'])}>
            {Object.entries(media).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
          </select>
        </label>
        <label>Nome do cabo
          <input required maxLength={48} placeholder="Ex. CORE-01" value={name} onChange={e => setName(e.target.value)} />
        </label>
        <div className="ru-flex">
          <button type="button" onClick={() => { setEditing(false); setMedium(cable?.medium ?? 'cat6'); setName(cable?.label ?? ''); }}>Cancelar</button>
          <button className="ru-primary">{peer ? 'Salvar cabo' : 'Conectar cabo'}</button>
        </div>
      </form>}
    </section>
    {d.kind === 'firewall' && <section className="ru-card">
      <strong>Política do firewall</strong>
      <small>Pares transparentes 1–2, 3–4, 5–6 e 7–8. As regras valem para o tráfego que atravessa o equipamento.</small>
      {services.map(service => {
        const deny = d.blocked?.includes(service);
        return <div key={service} className="ru-flex">
          <b>{service}</b>
          <button className={deny ? 'ru-down' : 'ru-ok'} aria-label={(deny ? 'Permitir ' : 'Bloquear ') + service}
            onClick={() => apply({ type: 'policy', id: d.id, service })}>{deny ? 'Bloqueado · permitir' : 'Permitido · bloquear'}</button>
        </div>;
      })}
    </section>}
    {d.kind === 'server' && <section className="ru-card">
      <div className="ru-flex">
        <strong>{serviceOf(d)} · {!d.online ? 'OFF' : d.stopped ? 'Parado' : 'Ativo'}</strong>
        <button disabled={!d.online} onClick={() => apply({ type: 'service', id: d.id })}>
          {d.stopped ? 'Iniciar serviço' : 'Parar serviço'}
        </button>
      </div>
      <small>Conecte uma NIC ao switch diretamente ou por patch panel e firewall. Escolha essa NIC ao criar o circuito.</small>
    </section>}
    {cable && <Route site={site} start={key} choose={choose} />}
  </>;
}

export function RackDialog({ site, sites, circuits, initial, change, selectSite, install, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const side = useRef<HTMLElement>(null);
  const [error, setError] = useState('');
  const [key, setKey] = useState(initial);
  const [show, setShow] = useState(true);
  const [compact, setCompact] = useState(false);
  const rack = site.rack!;
  const slots = rackSize(rack, site.rackUnits);
  const used = usedUnits(rack);
  const cables = site.cables ?? [];
  const selected = jack(rack, key) ?? (rack[0] && jack(rack, pin(rack[0].id, 0)));
  const highlight = new Set(selected ? trace(site, selected.key).map(step => step.jack.key) : []);
  const apply = (action: RackAction) => {
    const message = change(site.id, action);
    setError(message ?? '');
    return !message;
  };
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      dialog.current?.querySelector('[data-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [key, slots, compact]);
  const choose = (ref: string) => {
    setError('');
    setKey(ref);
    side.current?.scrollTo(0, 0);
  };
  function deviceRow(d: RackDevice) {
    const height = heightOf(d);
    const panel = d.kind === 'patch';
    return <div key={d.id} className={'ru-unit ru-' + d.kind} style={{ borderLeftColor: accents[d.kind] }}>
      <span className="ru-position">U{topUnit(d)}{height > 1 && <><br />–<br />U{d.unit}</>}</span>
      <div className="ru-face">
        <div className="ru-heading">
          <b>{d.label}</b><span>{kinds[d.kind]}</span><span>{height}U</span>
          <small>{d.model} {d.kind === 'switch' && ' · ' + d.ports.length + 'p'}</small>
          {!panel && <button className={d.online ? 'ru-ok' : 'ru-down'} aria-label={(d.online ? 'Desligar ' : 'Ligar ') + d.label}
            onClick={() => apply({ type: 'power', id: d.id })}><Power size={12} />{d.online ? 'ON' : 'OFF'}</button>}
        </div>
        {(panel ? [0, 24] : [0]).map(offset => <div key={offset} className="ru-bank">
          {panel && <small>{offset ? 'Trás' : 'Frente'}</small>}
          <div className="ru-ports">
            {d.ports.slice(offset, panel ? offset + 24 : undefined).map((port, n) => {
              const i = offset + n;
              const ref = pin(d.id, i);
              const cable = cableAt(cables, ref);
              const bound = circuitAt(circuits, d.id, i);
              const status = !port.up || !d.online ? 'off' : cable || bound ? 'occupied' : 'free';
              const info = d.label + ' · ' + port.name;
              return <button key={ref} data-pin={ref} data-selected={selected?.key === ref} className={'ru-port ' + status}
                title={[info, port.label, cable?.label, bound?.name].filter(Boolean).join(' · ')} aria-label={info}
                style={cable && status !== 'off' ? { borderColor: media[cable.medium].color } : undefined}
                onClick={() => choose(ref)}><span>{n + 1}</span></button>;
            })}
          </div>
        </div>)}
      </div>
    </div>;
  }
  return <dialog ref={dialog} className="ru-modal" onCancel={close} aria-label="Rack interativo">
    <header>
      <div className="ru-flex">
        <strong><CableIcon size={18} /> Rack interativo</strong>
        <select value={site.id} aria-label="Rack do POP" onChange={e => selectSite(e.target.value)}>
          {sites.filter(s => s.rack).map(s => <option key={s.id} value={s.id}>{s.shortCode} · {s.name}</option>)}
        </select>
      </div>
      <div className="ru-flex">
        <button className="ru-primary" onClick={() => install()}><Plus size={15} />Instalar equipamento</button>
        <button onClick={close}><X size={15} />Fechar</button>
      </div>
    </header>
    <div className="ru-layout">
      <div className="ru-main">
        <div className="ru-options">
          <select aria-label="Tamanho do rack" value={site.rackUnits ?? ''}
            onChange={e => apply({ type: 'resize', units: Number(e.target.value) || undefined })}>
            {rackSizes.map(n => <option key={n} value={n}>{n} U</option>)}
            <option value="">Auto</option>
          </select>
          <b>{used} / {slots} U</b><span className="ru-ok">{slots - used} U {slots - used === 1 ? 'livre' : 'livres'}</span>
          <label><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Cabos ({cables.length})</label>
          <label><input type="checkbox" checked={compact} onChange={e => setCompact(e.target.checked)} /> Ocultar vazios</label>
        </div>
        {error && <p role="alert" className="ru-down">{error}</p>}
        <div className="ru-services" role="group" aria-label="Serviços neste rack">
          {circuits.map(c => {
            const first = circuitPath(site, c)[0];
            if (!first) return null;
            const failure = c.activePath === 'down' ? c.downReason : c.serviceIssue;
            return <button key={c.id} className={failure ? 'ru-down' : 'ru-ok'} title={failure ?? c.name}
              onClick={() => choose(first.key)}>{c.name} · {failure ? 'Sem entrega' : 'UP'}</button>;
          })}
        </div>
        <div className="ru-scroll">
          <div className="ru-body">
            {Array.from({ length: slots }, (_, i) => {
              const u = slots - i;
              const d = rack.find(t => t.unit <= u && topUnit(t) >= u);
              if (d) return topUnit(d) === u ? deviceRow(d) : null;
              return compact ? null : <button className="ru-vacant" key={u} onClick={() => install(u)}>U{u} · + Livre</button>;
            })}
            {show && <Wires key={String(compact)} site={site} highlight={highlight} />}
          </div>
        </div>
        <div className="ru-key">
          {Object.values(media).map(m => <span key={m.label} style={{ color: m.color }}>━ {m.label}</span>)}
          <span>Verde · em uso</span><span className="ru-down">Vermelho · desligado</span>
        </div>
      </div>
      <aside ref={side}>
        {selected ? <PortPanel key={selected.key} site={site} j={selected} choose={choose} apply={apply} circuits={circuits}
          remote={c => {
            const destination = sites.find(s => s.id === (site.id === c.sourceSiteId ? c.targetSiteId : c.sourceSiteId));
            if (destination) selectSite(destination.id, circuitPath(destination, c)[0]?.key);
          }} />
          : <p>Instale o primeiro equipamento ou selecione uma posição livre.</p>}
      </aside>
    </div>
  </dialog>;
}
