import { demand, rate, type ContentPolicy, type Delivery } from '../engine/contentDelivery';

interface Props {
  policy: ContentPolicy;
  flow: Delivery;
  change: (patch: Partial<ContentPolicy>) => void;
}

export function PeeringLab({ policy, flow, change }: Props) {
  return <section className="item-box lab">
    <div className="lab-row">
      <h3 className="item-title">PTT · IX.br São Paulo</h3>
      <span className="mono">198.51.100.0/24</span>
    </div>
    <span>Rotas eBGP para a origem de conteúdo · LOCAL_PREF</span>
    {([
      ['peering', 'Peering no IX.br', flow.ixPref],
      ['transit', 'Trânsito IP', flow.transitPref],
    ] as const).map(([field, name, pref]) => <div key={field} className="lab-row">
      <b>{name} · {pref}</b>
      <button className={'btn btn-sm ' + (policy[field] ? 'btn-success' : 'btn-danger')}
        aria-pressed={policy[field]} aria-label={name}
        onClick={() => change({ [field]: !policy[field] })}>
        {policy[field] ? 'Established' : 'Down'}
      </button>
    </div>)}
    <label className="lab-row">Política em SP
      <select className="text-input" aria-label="Preferência de saída" value={policy.preferIX ? 'ix' : 'transit'}
        onChange={e => change({ preferIX: e.target.value === 'ix' })}>
        <option value="ix">Preferir IX.br</option>
        <option value="transit">Preferir trânsito</option>
      </select>
    </label>
    <strong>Rota para a origem · {flow.upstream ?? 'Sem anúncio disponível'}</strong>
    <hr />
    <div className="lab-row">
      <h3 className="item-title">CDN · cache de Rio Branco</h3>
      <button className="btn btn-sm" aria-pressed={policy.cache}
        onClick={() => change({ cache: !policy.cache })}>
        {policy.cache ? 'Desativar cache' : 'Ativar cache'}
      </button>
    </div>
    <label>Bytes atendidos pelo cache · {policy.cache ? policy.hitPercent : 0}%
      <input type="range" min="0" max="100" step="5" disabled={!policy.cache}
        value={policy.hitPercent} aria-label="Percentual de bytes em cache"
        onChange={e => change({ hitPercent: Number(e.target.value) })} />
    </label>
    <div className="delivery-bar" aria-hidden="true">
      <span style={{ flex: flow.local, background: 'var(--status-ok)' }} />
      <span style={{ flex: flow.remote, background: 'var(--accent-primary)' }} />
      <span style={{ flex: flow.lost, background: 'var(--status-crit)' }} />
    </div>
    <div className="lab-metrics" aria-live="polite">
      <div>Cache local<b>{rate(flow.local)} Gb/s</b></div>
      <div>Backbone<b>{rate(flow.remote)} Gb/s</b></div>
      <div>Sem entrega<b className={flow.lost ? 'lab-alert' : ''}>{rate(flow.lost)} Gb/s</b></div>
    </div>
    <span>Demanda de {demand} Gb/s. {flow.local === demand ? 'Todo o conteúdo está disponível localmente.'
      : !flow.upstream ? 'Sem rota externa em SP, os pedidos fora do cache falham.'
      : !flow.transport ? 'Sem caminho até o Acre, só o conteúdo local válido fica disponível.'
      : 'Os pedidos fora do cache usam ' + flow.upstream + ' e o transporte ' + flow.transport + '.'}</span>
    <details>
      <summary>Diferença entre PTT, trânsito e CDN</summary>
      <p>O PTT conecta redes. No IX.br, o participante pode anunciar o prefixo por peering. O servidor de rotas distribui anúncios e os dados passam entre os participantes. O trânsito IP é um serviço separado.</p>
      <p>Para o mesmo prefixo, nossa política prefere o maior LOCAL_PREF. Aumentar o custo de A muda o caminho interno, sem mudar o peering. A simulação supõe retorno simétrico. Na Internet, cada rede decide sua saída.</p>
      <p>Um HIT usa uma cópia válida no Acre. Um MISS exige busca remota. Desative o peering e confira o trânsito. Depois desative os dois e verifique quanto o cache ainda atende com a rede local operacional.</p>
    </details>
  </section>;
}
