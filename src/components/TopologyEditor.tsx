import { useEffect, useRef, useState } from 'react';
import { MapPlus, Plus, X } from 'lucide-react';
import { profiles, type SwitchModel } from '../engine/equipment';
import type { EquipmentInput } from '../engine/topologyEditor';

interface Props {
  current: string;
  names: string[];
  onSwitch: (name: string) => void;
  onCreate: (name: string, input?: EquipmentInput) => string | undefined;
  equipment: boolean;
  close: () => void;
}

export function TopologyDialog({ current, names, onCreate, equipment, close }: Omit<Props, 'onSwitch'>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fresh, setFresh] = useState(!equipment);
  const [title, setTitle] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [model, setModel] = useState<SwitchModel>('DM 4380');
  const [olt, setOlt] = useState(false);
  const [vlan, setVlan] = useState('510');
  const [error, setError] = useState('');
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
      const message = onCreate(target, equipment ? {
        name, code, model, oltVlan: olt ? Number(vlan) : undefined,
      } : undefined);
      if (message) setError(message);
      else close();
    }}>
      <div className="lab-row">
        <h2 id="editor-title">{equipment ? 'Adicionar equipamento' : 'Nova topologia'}</h2>
        <button type="button" className="btn btn-sm" aria-label="Cancelar" onClick={close}><X size={16} /></button>
      </div>
      {equipment && <label>Onde instalar?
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
      {equipment ? <>
        <div className="site-fields">
          <label>Nome do POP
            <input className="text-input" required maxLength={48} placeholder="Rio Branco"
              value={name} onChange={e => setName(e.target.value)} />
          </label>
          <label>Sigla
            <input className="text-input mono" required maxLength={6} placeholder="RBR"
              value={code} onChange={e => setCode(e.target.value.toUpperCase())} />
          </label>
        </div>
        <label>Switch DATACOM
          <select className="text-input" value={model} onChange={e => setModel(e.target.value as SwitchModel)}>
            {Object.keys(profiles).map(m => <option key={m}>{m}</option>)}
          </select>
        </label>
        <span>{profiles[model].ports} · MUX DWDM incluído no POP</span>
        <label><input type="checkbox" checked={olt} onChange={e => setOlt(e.target.checked)} /> Incluir OLT FiberHome AN6000-7</label>
        {olt && <label>VLAN de serviço GPON
          <input type="number" min={1} max={4094} required className="text-input"
            value={vlan} onChange={e => setVlan(e.target.value)} />
        </label>}
      </> : <span>Você começa sem equipamentos, enlaces ou circuitos. O mapa atual continua disponível no seletor de topologias.</span>}
      <span>Os mapas ficam em memória até recarregar ou fechar a página.</span>
      {error && <strong role="alert" className="lab-alert">{error}</strong>}
      <button className="btn btn-primary" type="submit">
        {equipment ? (fresh ? 'Criar mapa e adicionar POP' : 'Adicionar ao mapa') : 'Criar mapa vazio'}
      </button>
    </form>
  </dialog>;
}

export function TopologyBar({ current, names, onSwitch, onOpen }: Pick<Props, 'current' | 'names' | 'onSwitch'> & {
  onOpen: (kind: 'equipment' | 'map') => void;
}) {
  return <nav className="topology-bar" aria-label="Editor de topologia">
    <label>Topologia
      <select className="text-input" value={current} onChange={e => onSwitch(e.target.value)}>
        {names.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    <button className="btn" onClick={() => onOpen('map')}><MapPlus size={15} />Nova topologia</button>
    <button className="btn btn-primary" onClick={() => onOpen('equipment')}><Plus size={15} />Novo equipamento</button>
  </nav>;
}
