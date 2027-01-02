import { useEffect, useRef, useState } from 'react';
import { MapPlus, Plus, Server, X } from 'lucide-react';
import { catalog, deviceRate, kinds, freeUnits, heightOf, portCounts, rackSizes, type DeviceSpec, type Kind } from '../engine/rack';
import type { SiteNode } from '../engine/types';

export type EditorMode = 'map' | 'pop' | 'equipment';
export interface EditorRequest {
  map: string;
  pop?: { name: string; code: string; rackUnits?: number };
  siteId?: string;
  device?: DeviceSpec;
}
interface Props {
  current: string;
  names: string[];
  mode: EditorMode;
  sites: SiteNode[];
  selected: string;
  initialUnit?: number;
  onCreate: (request: EditorRequest) => string | undefined;
  close: () => void;
}

export function TopologyDialog({ current, names, mode, sites, selected, initialUnit, onCreate, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fresh, setFresh] = useState(mode === 'map');
  const [title, setTitle] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const editable = sites.filter(s => s.rack);
  const [siteId, setSiteId] = useState(editable.find(s => s.id === selected)?.id ?? editable[0]?.id ?? '');
  const [rackUnits, setRackUnits] = useState<number | undefined>(12);
  const [count, setCount] = useState(24);
  const [unit, setUnit] = useState(initialUnit);
  const [kind, setKind] = useState<Kind>('switch');
  const [model, setModel] = useState(catalog.switch[0]);
  const [label, setLabel] = useState('');
  const [vlan, setVlan] = useState('510');
  const [technology, setTechnology] = useState<'GPON' | 'XGS-PON'>('GPON');
  const [asn, setAsn] = useState('65100');
  const [uplink, setUplink] = useState('');
  const install = mode === 'equipment';
  const newPop = mode === 'pop' || (install && (fresh || !siteId));
  const rack = newPop ? [] : editable.find(s => s.id === siteId)?.rack ?? [];
  const switches = rack.filter(d => d.kind === 'switch');
  const fixed = newPop ? rackUnits : editable.find(s => s.id === siteId)?.rackUnits;
  const height = heightOf({ kind, model, label });
  const available = freeUnits(rack, fixed, height);
  const spec: DeviceSpec = {
    kind, model, label, portCount: kind === 'switch' ? count : undefined, unit: unit && available.includes(unit) ? unit : available[0],
    vlan: kind === 'olt' ? Number(vlan) : undefined,
    technology: kind === 'olt' ? technology : undefined,
    asn: kind === 'router' ? Number(asn) : undefined,
    uplink: (kind === 'olt' || kind === 'router') && switches.some(d => d.id === uplink) ? uplink : undefined,
  };
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  return <dialog className="topology-dialog" ref={dialog} onCancel={close} aria-labelledby="editor-title">
    <form className="lab" onSubmit={e => {
      e.preventDefault();
      const target = fresh ? title.trim() : current;
      if (!target) return setError('Informe o nome da topologia.');
      if (fresh && names.some(n => n.toLocaleLowerCase() === target.toLocaleLowerCase())) {
        return setError('Já existe um mapa com esse nome.');
      }
      const message = onCreate({ map: target, pop: newPop ? { name, code, rackUnits } : undefined,
        siteId: newPop ? undefined : siteId, device: install ? spec : undefined });
      if (message) setError(message);
      else close();
    }}>
      <div className="lab-row">
        <h2 id="editor-title">{install ? 'Instalar equipamento' : newPop ? 'Novo POP' : 'Nova topologia'}</h2>
        <button type="button" className="btn btn-sm" aria-label="Cancelar" onClick={close}><X size={16} /></button>
      </div>
      {mode !== 'map' && <label>Onde instalar?
        <select className="text-input" value={fresh ? 'new' : 'current'}
          onChange={e => setFresh(e.target.value === 'new')}>
          <option value="current">Mapa atual · {current}</option>
          <option value="new">Nova topologia do zero</option>
        </select>
      </label>}
      {fresh && <label>Nome da topologia
        <input className="text-input" required maxLength={48} value={title}
          placeholder="Ex. Anel do Acre" onChange={e => setTitle(e.target.value)} />
      </label>}
      {install && !fresh && <label>POP de instalação
        <select className="text-input" value={siteId} onChange={e => { setSiteId(e.target.value); setUplink(''); setUnit(undefined); }}>
          {editable.map(s => <option key={s.id} value={s.id}>{s.shortCode} · {s.name}</option>)}
          <option value="">Criar novo POP</option>
        </select>
      </label>}
      {newPop && <div className="site-fields">
        <label>Nome do POP
          <input className="text-input" required maxLength={48} placeholder="Rio Branco"
            value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label>Sigla
          <input className="text-input mono" required maxLength={6} placeholder="RBR"
            value={code} onChange={e => setCode(e.target.value.toUpperCase())} />
        </label>
      </div>}
      {newPop && <label>Tamanho do rack
        <select className="text-input" value={rackUnits ?? ''} onChange={e => setRackUnits(Number(e.target.value) || undefined)}>
          {rackSizes.map(n => <option value={n} key={n}>{n} U</option>)}
          <option value="">Automático · cresce de 6 em 6 U</option>
        </select>
      </label>}
      {install ? <>
        <label>Posição no rack · {height} U
          <select className="text-input" value={spec.unit} onChange={e => setUnit(Number(e.target.value))}>
            {!available.length && <option>Sem espaço contínuo</option>}
            {available.map(n => <option key={n} value={n}>U{n}{height > 1 && '–' + (n + height - 1)} · Livre</option>)}
          </select>
        </label>
        <label>Tipo de equipamento
          <select className="text-input" value={kind} onChange={e => {
            const next = e.target.value as Kind;
            setKind(next);
            setModel(catalog[next][0]);
            setUplink(next === 'olt' ? switches[0]?.id ?? '' : '');
          }}>
            {Object.entries(kinds).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
          </select>
        </label>
        <label>Fabricante e modelo
          <select className="text-input" value={model} onChange={e => setModel(e.target.value)}>
            {catalog[kind].map(m => <option key={m}>{m}</option>)}
          </select>
        </label>
        {kind === 'switch' && <label>Portas no painel simulado
          <select className="text-input" value={count} onChange={e => setCount(Number(e.target.value))}>
            {portCounts.map(n => <option key={n} value={n}>{n} portas</option>)}
          </select>
        </label>}
        {kind === 'server' && <span>Conecte uma NIC a um switch no rack interativo. O cabo pode passar por um patch panel e um firewall.</span>}
        {kind === 'firewall' && <span>Firewall transparente. Conecte cada par de portas entre um servidor e o switch.</span>}
        <label>Identificação no rack
          <input className="text-input" maxLength={32} placeholder="Automática se ficar em branco"
            value={label} onChange={e => setLabel(e.target.value)} />
        </label>
        {kind === 'olt' && <div className="form-grid-2">
          <label>Tecnologia PON
            <select className="text-input" value={technology}
              onChange={e => setTechnology(e.target.value as 'GPON' | 'XGS-PON')}>
              <option>GPON</option><option>XGS-PON</option>
            </select>
          </label>
          <label>VLAN de serviço
            <input type="number" min={1} max={4094} required className="text-input"
              value={vlan} onChange={e => setVlan(e.target.value)} />
          </label>
        </div>}
        {kind === 'router' && <label>ASN privado do laboratório
          <input className="text-input" type="number" min={64512} max={65534} required
            value={asn} onChange={e => setAsn(e.target.value)} />
        </label>}
        {(kind === 'olt' || kind === 'router') && <label>Conexão interna
          <select className="text-input" value={spec.uplink ?? ''} onChange={e => setUplink(e.target.value)}>
            <option value="">{kind === 'router' ? 'Direto à linha' : 'Conectar depois'}</option>
            {switches.map(d => <option key={d.id} value={d.id}>{d.label} · {d.model}</option>)}
          </select>
        </label>}
        <span>{kind === 'patch' ? 'Passagem passiva entre a frente e o verso de cada posição.' : 'Perfil didático de até ' + deviceRate(spec) + 'G por serviço.'}
          {kind === 'optical' && ' O sistema de linha atende ao POP inteiro. Configure EDFA e Raman por enlace.'}</span>
      </> : newPop ? <span>O rack começa vazio. Instale os equipamentos individualmente após criar o POP.</span>
        : <span>Comece sem POPs, equipamentos, enlaces ou circuitos. Use o seletor de topologias para voltar ao mapa atual.</span>}
      <span>Os mapas ficam em memória até recarregar ou fechar a página.</span>
      {error && <strong role="alert" className="lab-alert">{error}</strong>}
      <button className="btn btn-primary" type="submit">
        {install ? 'Instalar no POP' : newPop ? 'Criar POP vazio' : 'Criar mapa vazio'}
      </button>
    </form>
  </dialog>;
}

export function TopologyBar({ current, names, onSwitch, onOpen, openRack }: Pick<Props, 'current' | 'names'> & {
  onSwitch: (name: string) => void;
  onOpen: (kind: EditorMode) => void;
  openRack?: () => void;
}) {
  return <nav className="topology-bar" aria-label="Editor de topologia">
    <button className="btn btn-primary start-map" onClick={() => onOpen('map')}><MapPlus size={16} />Nova topologia</button>
    <label>Simulação
      <select className="text-input" value={current} onChange={e => onSwitch(e.target.value)}>
        {names.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    <button className="btn" onClick={() => onOpen('pop')}><Server size={15} />Novo POP</button>
    <button className="btn" onClick={() => onOpen('equipment')}><Plus size={15} />Novo equipamento</button>
    {openRack && <button className="btn btn-primary" onClick={openRack}><Server size={15} />Rack interativo</button>}
  </nav>;
}
