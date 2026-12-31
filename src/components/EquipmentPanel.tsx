import { profiles, type SwitchModel } from '../engine/equipment';
import type { SiteNode } from '../engine/types';

interface Props {
  site: SiteNode;
  changeModel: (siteId: string, model: SwitchModel) => void;
  toggle: (siteId: string, portId: string) => void;
}

export function SwitchPanel({ site, changeModel, toggle }: Props) {
  if (!site.switchModel) return null;
  const profile = profiles[site.switchModel];
  return <div className="lab">
    <label className="lab-row">
      <strong>DATACOM · DmOS</strong>
      <select className="text-input" aria-label="Modelo DATACOM" value={site.switchModel}
        onChange={e => changeModel(site.id, e.target.value as SwitchModel)}>
        {Object.keys(profiles).map(model => <option key={model}>{model}</option>)}
      </select>
    </label>
    <div className="rack">
      <strong>{site.switchModel}<small>{profile.sku}</small></strong>
      {site.ports.map(port => <button key={port.id} className={port.status}
        title={port.connectedTo} aria-label={'Porta ' + port.name + ' · ' + port.status}
        aria-pressed={port.status === 'up'} onClick={() => toggle(site.id, port.id)}>
        {port.name.split('/').pop()}<small>{port.speed}</small>
      </button>)}
    </div>
    <span>{profile.ports} · Painel esquemático das portas em uso.</span>
    {site.ports.some(p => p.requestedSpeed && parseInt(p.speed) < parseInt(p.requestedSpeed)) &&
      <strong className="lab-alert">Portas limitadas pelo modelo. Confira a banda dos circuitos.</strong>}
  </div>;
}

export function FiberPanel({ site, toggle }: Pick<Props, 'site' | 'toggle'>) {
  return <div className="rack">
    <strong>FiberHome<small>AN6000-7</small></strong>
    {site.olt?.ports.map(port => <button key={port.id} className={port.status}
      aria-label={port.name + ' · ' + port.status} aria-pressed={port.status === 'up'}
      onClick={() => toggle(site.id, port.id)}>
      {port.name.split(' ')[1]}<small>{port.technology}</small>
    </button>)}
  </div>;
}
