import { linkCode } from '../engine/networkSimulation';
import { useEffect, useState } from 'react';
import { Activity, ArrowDownToLine, ArrowUpFromLine, CircleCheck, CircleX, Signal, RadioTower, SlidersHorizontal } from 'lucide-react';
import { exampleLoad, measureLink, type MonitorSettings } from '../engine/linkMonitor';
import { ampNames, sensitivity } from '../engine/optics';
import type { NetworkState, OpgwLink } from '../engine/types';
import type { Delivery } from '../engine/contentDelivery';
import '../styles/monitor.css';

interface Props {
  state: NetworkState;
  link: OpgwLink;
  delivery?: Delivery;
  select: (id: string) => void;
  change: (settings: MonitorSettings) => void;
}

const fmt = (n: number, digits = 2) => n.toLocaleString('pt-BR', {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
});

function Metric({ value, unit, name }: { value: string; unit: string; name: string }) {
  return <div><strong>{value}</strong> <span>{unit}</span><small>{name}</small></div>;
}

function Meter({ rx, rate, capacity }: { rx?: boolean; rate: number; capacity: number }) {
  const pct = capacity ? rate / capacity * 100 : 0;
  const Icon = rx ? ArrowDownToLine : ArrowUpFromLine;
  const factor = rate > 0 && rate < 1 ? 1000 : 1;
  return <div className={'monitor-meter ' + (rx ? 'in' : 'out')}>
    <Icon size={18} />
    <div>
      <div className="monitor-line">{rx ? 'Entrada (RX)' : 'Saída (TX)'}<b>{fmt(pct)}%</b></div>
      <strong>{fmt(rate * factor)}</strong> <span>{factor === 1 ? 'Gbps' : 'Mbps'}</span>
      <div className="monitor-track"><div style={{ width: pct + '%' }} /></div>
    </div>
  </div>;
}

function Probe({ name, ok, note }: { name: string; ok: boolean; note: string }) {
  const Icon = ok ? CircleCheck : CircleX;
  return <div className={'monitor-probe ' + (ok ? 'good' : 'bad')}>
    <Icon size={16} /><div><b>{name} {ok ? 'operando' : 'sem resposta'}</b><small>{note}</small></div>
  </div>;
}

export function LinkMonitor({ state, link, delivery, select, change }: Props) {
  const [tick, setTick] = useState(0);
  const [paused, setPaused] = useState(false);
  const [editing, setEditing] = useState(false);
  const settings = link.monitor ?? {};
  const { test, snmpOff } = settings;
  const automatic = !test && !paused;
  useEffect(() => {
    if (!automatic) return;
    const timer = window.setInterval(() => setTick(t => t + 1), 2000);
    return () => window.clearInterval(timer);
  }, [automatic]);

  const m = measureLink(state, link, delivery, tick);
  const b = m.budget;
  const code = (id: string) => state.sites.find(site => site.id === id)?.shortCode ?? id;
  const status = m.down ? 'Indisponível' : m.loss ? 'Congestionado' : m.crowded ? 'Carga alta' : 'Estável';
  const optical = m.cut ? 'Perda de sinal · LOS' : m.down ? 'Falha óptica' : m.warning ? 'Alerta óptico' : 'Sinal normal';
  return <section id="link-monitor" className="card monitor" aria-label="Monitor do enlace" tabIndex={-1}>
    <div className="card-header">
      <h2 className="card-title"><Activity size={17} />Monitor do enlace</h2>
      <select aria-label="Enlace monitorado" className="text-input" value={link.id} onChange={e => select(e.target.value)}>
        {state.links.map(l => <option key={l.id} value={l.id}>{linkCode(l)} · {code(l.from)} → {code(l.to)} · {l.distanceKm} km</option>)}
      </select>
      <button className={'btn btn-sm ' + (editing || test ? 'btn-primary' : '')}
        aria-expanded={editing} onClick={() => setEditing(!editing)}>
        <SlidersHorizontal size={14} />{test ? 'Teste de carga ativo' : 'Simular carga'}
      </button>
    </div>
    {editing && <div className="monitor-tools">
      <div className="lab-row">
        <button className="btn btn-sm" aria-pressed={!!test}
          onClick={() => change({ ...settings, test: test ? undefined : exampleLoad })}>
          {test ? 'Voltar aos circuitos' : 'Ativar teste de carga'}
        </button>
        <label><input type="checkbox" checked={!!snmpOff}
          onChange={e => change({ ...settings, snmpOff: e.target.checked })} /> Simular falha SNMP</label>
        {!test && <button className="btn btn-sm" onClick={() => setPaused(!paused)}>
          {paused ? 'Retomar variação' : 'Pausar variação'}
        </button>}
      </div>
      {test && <div className="monitor-sliders">
        <label>Capacidade por sentido
          <select className="text-input" value={test.capacity} onChange={e =>
            change({ ...settings, test: { ...test, capacity: Number(e.target.value) } })}>
            {[1, 10, 20, 40, 50, 100, 200].map(n => <option key={n} value={n}>{n} Gbps</option>)}
          </select>
        </label>
        {(['rxPercent', 'txPercent'] as const).map(key => <label key={key}>
          {key === 'rxPercent' ? 'Entrada' : 'Saída'} solicitada · {fmt(test[key])}%
          <input type="range" min="0" max="120" step="0.00001" value={test[key]}
            onChange={e => change({ ...settings, test: { ...test, [key]: Number(e.target.value) } })} />
        </label>)}
      </div>}
      <span>O teste substitui a carga exibida só neste enlace. Acima de 100%, o excedente é descartado. Rotas e contratos permanecem iguais.</span>
    </div>}
    <div className="monitor-grid">
      <article>
        <h3>Tráfego <span>{test ? 'Teste local' : m.count + (m.count === 1 ? " fluxo" : " fluxos")}</span></h3>
        <div className="monitor-pair">
          <Metric value={String(m.capacity)} unit="Gbps" name="Capacidade" />
          <Metric value={fmt(m.usage)} unit="%" name="Em uso" />
        </div>
        <Meter rx rate={m.rx} capacity={m.capacity} />
        <Meter rate={m.tx} capacity={m.capacity} />
      </article>
      <article>
        <h3>Conectividade</h3>
        <div className="monitor-pair">
          <Metric value={m.rtt === null ? '—' : fmt(m.rtt)} unit="ms" name="Latência RTT" />
          <Metric value={fmt(m.loss)} unit="%" name="Perda de ping" />
        </div>
        <div className={'monitor-state ' + (m.down ? 'bad' : m.crowded ? 'warn' : 'good')}><Signal size={16} />{status}</div>
        <Probe name="PING" ok={!m.down} note={m.down ? 'Sem caminho direto' : m.loss ? 'Descarte por excesso de carga' : 'Sem perda de pacotes'} />
        <Probe name="SNMP" ok={m.snmp} note={m.down ? 'Gerência pelo enlace indisponível' : snmpOff ? 'Falha de coleta simulada' : 'Consulta simulada com sucesso'} />
      </article>
      <article>
        <h3>Sinal óptico <span>{b && ampNames[b.mode]}</span></h3>
        <div className="monitor-pair">
          <Metric value="0" unit="dBm" name="TX de referência" />
          <Metric value={b ? fmt(b.rx) : '—'} unit="dBm" name="RX da seção" />
        </div>
        <div className={'monitor-state ' + (m.down ? 'bad' : m.warning ? 'warn' : 'good')}><RadioTower size={16} />{optical}</div>
        {[['Margem de RX', b?.margin], ['Atenuação da seção', b?.loss], ['OSNR estimado', b?.osnr]].map(([label, value]) =>
          <div key={label} className="monitor-line">{label}<strong>{typeof value === 'number' ? fmt(value) + ' dB' : '—'}</strong></div>)}
      </article>
    </div>
    <details>
      <summary>Dados simulados · vista de {code(link.from)} · {test ? 'teste local' : paused ? 'carga fixa' : 'amostras a cada 2 s'}</summary>
      <p>TX sai de {code(link.from)} para {code(link.to)}. RX faz o sentido inverso. O uso considera o sentido mais ocupado. No modo automático, a capacidade soma os canais DWDM do catálogo. Cada fluxo segue a rota ativa e respeita o limite da sua frequência. No Norte, o cache local fica fora do backbone.</p>
      <p>O ping direto inclui ida, volta e fila no canal mais ocupado. A gerência SNMP usa o próprio enlace. Uma falha apenas de coleta mantém o tráfego simulado. A potência é calculada por seção, com sensibilidade de {sensitivity} dBm. Após um corte, o TX de referência permanece configurado e o RX fica sem leitura.</p>
    </details>
  </section>;
}
