import { ampNames, opticalBudget, sensitivity } from '../engine/optics';
import { routeUsesLink } from '../engine/networkSimulation';
import type { Amplification, Circuit, OpgwLink } from '../engine/types';

interface Props {
  link: OpgwLink;
  links: OpgwLink[];
  circuits: Circuit[];
  onChange: (linkId: string, mode: Amplification) => void;
}

export function OpticalLab({ link, links, circuits, onChange }: Props) {
  const b = opticalBudget(link);
  const cut = link.status === 'cut';
  const impacted = circuits.filter(c =>
    routeUsesLink(c.workingPath, link.id, links, c.workingLinkIds) ||
    (c.maneuveredPath && routeUsesLink(c.maneuveredPath, link.id, links, c.maneuveredLinkIds)) ||
    (c.protectionType === '1+1' && routeUsesLink(c.protectionPath, link.id, links, c.protectionLinkIds)));
  return <>
    <section className="item-box lab">
      <div className="lab-row">
        <strong>Orçamento por seção</strong>
        <span className="mono">{b.sections} × {Number(b.km.toFixed(1))} km</span>
      </div>
      <div className="amp-options" role="group" aria-label="Amplificação óptica">
        {(Object.keys(ampNames) as Amplification[]).map(mode =>
          <button key={mode} disabled={cut} aria-pressed={mode === b.mode}
            className={'btn btn-sm ' + (mode === b.mode ? 'btn-primary' : '')}
            onClick={() => onChange(link.id, mode)}>{ampNames[mode]}</button>)}
      </div>
      <span>{b.km.toFixed(1)} km × {link.baseAttenuationDbPerKm} dB/km + 2 dB passivos
        + {link.extraAttenuationDb} dB extras = <b>{b.loss.toFixed(1)} dB</b> de perda.</span>
      {cut ? <strong className="lab-alert">LOS · Sem luz recebida. O ganho não recompõe a continuidade da fibra.</strong> :
        <>
          <div className="lab-metrics">
            <div>Ganho total<b>+{(b.edfa + b.raman).toFixed(1)} dB</b></div>
            <div>RX de referência<b>{b.rx.toFixed(1)} dBm</b></div>
            <div>Margem<b className={b.margin < 0 ? 'lab-alert' : ''}>{b.margin.toFixed(1)} dB</b></div>
          </div>
          <span>EDFA +{b.edfa.toFixed(1)} dB · Raman +{b.raman.toFixed(1)} dB</span>
          <span>TX de 0 dBm − perda + ganho = RX. Abaixo de {sensitivity} dBm ou de 12 dB de OSNR, o transporte falha neste exercício.</span>
          {link.opticalFailure && <strong className="lab-alert">Sem tráfego óptico útil. A fibra continua conectada.</strong>}
        </>}
      <details>
        <summary>Como comparar EDFA e Raman</summary>
        <p>O EDFA concentra o ganho no amplificador e adiciona ruído de emissão espontânea.
          O Raman distribui ganho na fibra por bombeamento óptico. O híbrido combina os dois.</p>
        <p>Compare os quatro modos. Usamos até 18 dB de EDFA e 10 dB de Raman por seção, limitados à perda nominal.
          Trechos longos têm regeneração entre seções. A perda extra ocorre em uma seção.
          O OSNR é ilustrativo e não pode ser deduzido só da potência.</p>
      </details>
    </section>
    <section className="item-box lab">
      <strong>Do enlace ao serviço · {impacted.length} circuitos associados</strong>
      {impacted.map(c => <div className="lab-row" key={c.id}>
        <span>{c.name}</span>
        <span className={'badge ' + (c.activePath === 'down' ? 'badge-crit' :
          c.activePath === 'protection' ? 'badge-warn' : 'badge-ok')}>
          {c.activePath === 'down' ? 'Interrompido' : c.activePath === 'protection' && routeUsesLink(c.currentRoute, link.id, links, c.currentLinkIds) ? 'Proteção 1+1'
            : routeUsesLink(c.currentRoute, link.id, links, c.currentLinkIds) ? 'Neste enlace' : 'Outra rota'}
        </span>
      </div>)}
      <span>{cut ? 'O corte afeta os canais do trecho. O receptor 1+1 pode selecionar a outra cópia se ela chegar íntegra. Um circuito sem proteção perde o caminho. Confira também a rota IP.'
        : 'Com a fibra contínua, perda adicional pode gerar erros antes de derrubar o sinal. Verifique a margem e os alarmes nos dois sentidos.'}</span>
      <details>
        <summary>Diagnóstico NOC · atenuação e rompimento</summary>
        <ol>
          <li><b>Delimite.</b> Compare horário, TX/RX por canal e por sentido com o histórico. LOS é ausência de sinal. Confira alimentação e TX remoto antes de concluir que houve corte.</li>
          <li><b>Isole.</b> Se todas as lambdas caem juntas, confira o trecho comum, emendas, curvaturas e entrada/saída dos amplificadores. Uma só lambda sugere transponder, patch cord ou filtro do ROADM. Compare o espectro no OSA, OSNR e BER pré/pós-FEC.</li>
          <li><b>Proteja o tráfego.</b> Valide diversidade física, banda livre, erros e sessões na alternativa. Verifique contadores e perda de pacotes após a mudança. Dois circuitos no mesmo cabo podem cair juntos.</li>
          <li><b>Acione a equipe autorizada.</b> OPGW exige coordenação com a concessionária. Nunca olhe para a fibra, desconecte Raman ativo ou ignore intertravamentos. Não eleve o ganho para mascarar a perda.</li>
          <li><b>Localize e corrija.</b> Após isolamento e liberação de segurança, compare OTDR bidirecional com a referência e confirme a perda com fonte e medidor. Conforme o evento, inspecione e limpe conectores, corrija a curva ou refaça a emenda.</li>
          <li><b>Valide.</b> Repita as medidas, confira estabilidade do RX, OSNR, erros, rotas, tráfego e proteção. Registre o antes e o depois.</li>
        </ol>
      </details>
    </section>
  </>;
}
