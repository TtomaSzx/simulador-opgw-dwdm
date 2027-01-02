import { Network } from 'lucide-react';
import { startProtocols, type ProtocolConfig, type ProtocolFlow } from '../engine/protocols';
import type { NetworkState } from '../engine/types';
import '../styles/protocols.css';

interface Props {
  state: NetworkState;
  flow?: ProtocolFlow;
  change: (config: ProtocolConfig | undefined, action: string) => void;
  inspect: (id: string) => void;
}

export function ProtocolLab({ state, flow, change, inspect }: Props) {
  const title = <h2 className="card-title"><Network size={16} /> Protocolos · OSPF e MPLS</h2>;
  if (!flow) {
    const initial = startProtocols(state);
    return <section className="card lab north-lab">
      <div className="lab-row">{title}
        <button className="btn btn-sm btn-primary" disabled={!initial}
          onClick={() => change(initial, 'Laboratório de protocolos ativado')}>Ativar protocolos</button>
      </div>
      <span>{initial ? 'Simule um fluxo sobre os circuitos entre roteadores ou switches. O monitor passa a mostrar a carga desse fluxo nos circuitos participantes.'
        : 'Crie um circuito entre dois roteadores ou switches de POPs diferentes. Para simular um desvio, conecte os mesmos equipamentos por outro caminho.'}</span>
    </section>;
  }

  const { config, route, hops, cost, problem, operations, delivered, capacity, edges, nodes, byId } = flow;
  function update(patch: Partial<ProtocolConfig>, message: string) {
    change({ ...config, ...patch }, message);
  }
  const source = byId.get(config.source)!;
  const target = byId.get(config.target)!;
  return <section aria-label="Laboratório de protocolos" className="card lab north-lab protocol-lab">
    <div className="lab-row">
      {title}
      <div className="lab-row">
        <span className="badge badge-neutral">Área 0</span>
        <button className="btn btn-sm" onClick={() => change(undefined, 'Protocolos desativados · carga original restaurada')}>
          Desativar protocolos
        </button>
      </div>
    </div>
    <div className="protocol-controls">
      {(['source', 'target'] as const).map(key => {
        const other = key === 'source' ? 'target' : 'source';
        const label = key === 'source' ? 'Origem IP' : 'Destino IP';
        return <label key={key}>{label}
          <select className="text-input" value={config[key]} title={byId.get(config[key])?.model}
            onChange={e => {
              const value = e.target.value;
              update({ [key]: value, [other]: config[other] === value ? config[key] : config[other] }, label + ' · ' + byId.get(value)!.name);
            }}>
            {nodes.map(n => <option value={n.id} key={n.id}>{n.name}</option>)}
          </select>
        </label>;
      })}
      <label>Encaminhamento
        <select className="text-input" value={config.mpls ? 'mpls' : 'ip'} onChange={e =>
          update({ mpls: e.target.value === 'mpls' }, 'Encaminhamento alterado')}>
          <option value="mpls">MPLS via LDP</option>
          <option value="ip">IP via OSPF</option>
        </select>
      </label>
      <label>Demanda (Gb/s)
        <select className="text-input" value={config.demand} onChange={e =>
          update({ demand: Number(e.target.value) }, 'Demanda de ' + e.target.value + ' Gb/s')}>
          {[0.5, 1, 5, 10, 20, 40, 80, 100].map(n => <option key={n} value={n}>{n.toLocaleString('pt-BR')}</option>)}
        </select>
      </label>
    </div>
    <div className="protocol-result" aria-live="polite">
      <div className="lab-row">
        <strong>{route || source.code + ' ⇥ ' + target.code} {cost !== undefined && ' · custo ' + cost}</strong>
        <span className={'badge ' + (problem ? 'badge-crit' : 'badge-ok')}>
          {problem ? 'Sem entrega' : config.mpls ? 'LSP ativo' : 'IP ativo'} · {delivered.toLocaleString('pt-BR')} Gb/s
        </span>
      </div>
      {problem ? <b className="lab-alert">{problem}</b> : <>
        <div className="hop-list">
          {hops.map(({ from, edge }, i) => <span key={edge.circuit.id}>
            <b>{byId.get(from)!.code}</b> {operations[i]}
          </span>)}
          <span><b>{target.code}</b> Entrega IP</span>
        </div>
        {capacity < config.demand && <span className="lab-alert">O menor circuito limita a entrega a {capacity} Gb/s.</span>}
      </>}
      {state.links.some(l => l.monitor?.test) && <span>O teste de carga local substitui a leitura nas fibras em teste.</span>}
    </div>
    <div className="lab-row">
      <strong>Vizinhanças por circuito</strong>
      <label title="Anunciar custo 65535 enquanto o LDP estiver indisponível">
        <input type="checkbox" checked={config.sync} onChange={e =>
          update({ sync: e.target.checked }, 'Sincronização LDP–OSPF ' + (e.target.checked ? 'ativa' : 'inativa'))} /> Sincronizar LDP e OSPF
      </label>
    </div>
    <div className="protocol-edges">
      {edges.map(({ circuit: c, cost, metric, ospf, ldp, full, operational, a, b }) => {
        const active = hops.some(h => h.edge.circuit.id === c.id);
        const link = c.currentLinkIds?.[0] ?? c.workingLinkIds?.[0];
        const patch = (values: Partial<ProtocolConfig['interfaces'][string]>, action: string) =>
          update({ interfaces: { ...config.interfaces, [c.id]: { cost, ospf, ldp, ...values } } }, c.name + ' · ' + action);
        const ends = byId.get(a)!.name + ' ↔ ' + byId.get(b)!.name;
        return <div key={c.id} className={'protocol-edge' + (active ? ' preferred' : '')}>
          <button className="protocol-inspect" onClick={() => link && inspect(link)} disabled={!link}
            title={ends + ' · Inspecionar primeira fibra'}>{c.name} · {c.bandwidth}
            {c.name !== byId.get(a)!.code + '–' + byId.get(b)!.code &&
              <small>{byId.get(a)!.code} ↔ {byId.get(b)!.code}</small>}
          </button>
          <div className="cost">
            <span>Custo</span>
            <input type="number" className="text-input" aria-label={'Custo ' + c.name} min="1" max="65535" required title="Custo de 1 a 65535. Pressione Enter para aplicar."
              key={cost} defaultValue={cost} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              onBlur={e => {
                const value = e.target.valueAsNumber;
                if (!e.target.validity.valid || !Number.isInteger(value)) e.target.value = String(cost);
                else if (value !== cost) patch({ cost: value }, 'Custo OSPF ' + value);
              }} />
            {metric !== cost && full && <b>→ {metric}</b>}
          </div>
          <button className={'btn btn-sm ' + (full ? 'badge-ok' : 'badge-crit')} aria-pressed={ospf}
            aria-label={'OSPF ' + c.name} onClick={() => patch({ ospf: !ospf }, ospf ? 'OSPF desligado' : 'OSPF ligado')}>
            OSPF · {!ospf ? 'Off' : full ? 'Full' : 'Down'}
          </button>
          <button className={'btn btn-sm ' + (operational ? 'badge-ok' : 'badge-crit')} aria-pressed={ldp}
            aria-label={'LDP ' + c.name} onClick={() => patch({ ldp: !ldp }, ldp ? 'LDP desligado' : 'LDP ligado')}>
            LDP · {!ldp ? 'Off' : operational ? 'Up' : 'Down'}
          </button>
          {c.activePath === 'down' && <span className="lab-alert">{c.downReason || 'Circuito indisponível'}</span>}
        </div>;
      })}
    </div>
    <details>
      <summary>Como testar o desvio e interpretar os rótulos</summary>
      <ol>
        <li>Os roteadores de borda (PE) e os switches do núcleo (P) usam o mesmo domínio OSPF. Em um mapa próprio, cada salto precisa de um circuito entre equipamentos. Um MUX de passagem não cria um salto IP.</li>
        <li>O OSPF soma os custos dos circuitos em Full. Informe um custo de 1 a 65535 e pressione Enter. O fundo azul marca a rota IP de menor custo. Clique no nome do circuito para inspecionar sua fibra.</li>
        <li>O LDP distribui rótulos. Em MPLS, desligue LDP na rota ativa. Compare com IP via OSPF. A fibra pode continuar disponível enquanto o serviço MPLS está interrompido.</li>
        <li>Ative a sincronização. Um trecho sem LDP anuncia custo 65535. Sem alternativa, a rota IP pode permanecer sem entrega MPLS.</li>
        <li>PUSH insere o rótulo, SWAP troca e POP remove no penúltimo salto (PHP). Em um único salto, o pacote segue em IP. Os rótulos são fictícios.</li>
      </ol>
      <p>Um fluxo entre a origem e o destino, com custo simétrico e convergência imediata. Empates usam a primeira rota encontrada. A sessão BGP entre roteadores é independente. O monitor mostra a carga entregue sobre a capacidade óptica total.</p>
    </details>
  </section>;
}
