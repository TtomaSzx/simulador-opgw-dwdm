import { rate, demand, type Delivery } from '../engine/contentDelivery';
import { bestNorthRoute, northRoutes } from '../engine/north';
import type { NetworkState } from '../engine/types';

interface Props {
  state: NetworkState;
  flow: Delivery;
  showPolicy: () => void;
  adjust: (id: string, delta: number) => void;
  toggleSession: (id: string) => void;
  fault: (linkId: string, cut: boolean) => void;
}

export function NorthLab({ state, adjust, fault, toggleSession, flow, showPolicy }: Props) {
  const best = bestNorthRoute(state);
  const routes = northRoutes(state);
  const up = routes.filter(r => r.peer.status === 'Established');
  return <section className="card north-lab lab">
    <div className="lab-row">
      <h2 className="card-title">São Paulo → Rio Branco · AC</h2>
      <span className="mono">iBGP · AS 65100 · 203.0.113.0/24</span>
    </div>
    <div className="carrier-grid">
      {routes.map(r => {
        const link = state.links.find(l => l.from === 'sp' && l.to === r.circuit.workingPath[1])!;
        const active = best?.id === r.id;
        return <div key={r.id} className={'item-box lab ' + (active ? 'selected' : '')}>
          <div className="lab-row">
            <strong>{r.circuit.name}</strong>
            <span className={'badge ' + (active ? 'badge-ok' : r.peer.status === 'Down' ? 'badge-crit' : 'badge-neutral')}>
              {active ? 'Rota preferida' : r.peer.status === 'Down' ? 'Indisponível' : 'Alternativo'}
            </span>
          </div>
          <span className="mono">{r.peer.peerIp} · {r.peer.status} · {r.circuit.latencyMs || '—'} ms</span>
          <div className="lab-row">
            <div className="cost">
              <button className="btn btn-sm" aria-label={'Reduzir custo ' + r.id} disabled={r.cost <= 1}
                onClick={() => adjust(r.id, -10)}>−</button>
              <b>Custo {r.cost}</b>
              <button className="btn btn-sm" aria-label={'Aumentar custo ' + r.id} disabled={r.cost >= 1000}
                onClick={() => adjust(r.id, 10)}>+</button>
            </div>
            <button className="btn btn-sm" onClick={() => fault(link.id, link.status !== 'cut')}>
              {link.status === 'cut' ? 'Reparar' : 'Romper'} SP–{link.to.toUpperCase()}
            </button>
          </div>
          <div className="lab-row">
            <span>Fluxo IP · {active ? rate(flow.remote) : '0'} de 10 Gb/s</span>
            <button className="btn btn-sm" onClick={() => toggleSession(r.id)}>
              {r.peer.disabled ? 'Ativar' : 'Desativar'} BGP {r.id}
            </button>
          </div>
          {r.circuit.downReason && <span>{r.circuit.downReason}</span>}
        </div>;
      })}
    </div>
    <strong aria-live="polite">{!best ? 'Sem rota para o prefixo. Nenhuma sessão estabelecida. Confira o cache local.'
      : best.id + ' selecionado. ' + (up.length === 1 ? 'Só uma sessão permanece estabelecida.'
        : up[0].cost === up[1].cost ? 'Custos iguais. O exercício desempata por A.'
        : 'Menor custo OSPF até o próximo salto.')}</strong>
    <div className="lab-row delivery-summary">
      <span>Origem via {flow.upstream ?? 'nenhuma rota'} · Cache {rate(flow.local)} Gb/s ·
        <b className={flow.lost ? 'lab-alert' : ''}> Entrega {rate(flow.delivered)} de {demand} Gb/s</b></span>
      <button className="btn btn-sm" onClick={showPolicy}>IX.br e CDN</button>
    </div>
    <span>São Paulo aprende o mesmo prefixo em duas sessões com próximos saltos distintos. LOCAL_PREF, AS_PATH, origem e MED são iguais.
      Aumente o custo de A acima de B e depois rompa B. Observe em qual rota o tráfego volta a circular após a convergência.
      Desativar apenas o BGP mantém a fibra e o circuito em operação. Distâncias e tempos são ilustrativos.</span>
  </section>;
}
