import React from 'react';
import { BookOpen, X } from 'lucide-react';

export interface DidacticChapter {
  id: number;
  title: string;
  summary: string;
  highlightActionLabel?: string;
}

const DIDACTIC_CHAPTERS: DidacticChapter[] = [
  {
    id: 1,
    title: '1. O que é OPGW?',
    summary:
      'O cabo OPGW (Optical Ground Wire) fica no topo das torres de transmissão elétrica. Ele protege a linha contra raios e abriga fibras ópticas no núcleo, formando as rodovias físicas por onde o tráfego viaja entre subestações e cidades.',
    highlightActionLabel: 'Ver Camada Física (OPGW)',
  },
  {
    id: 2,
    title: '2. Como o DWDM multiplica a fibra',
    summary:
      'Em vez de usar uma fibra para cada serviço, o DWDM (Dense Wavelength Division Multiplexing) envia várias "cores" de luz (lambdas λ1, λ2, λ3...) simultaneamente na mesma fibra OPGW, multiplicando a capacidade para dezenas de Terabits.',
    highlightActionLabel: 'Ver Canais DWDM',
  },
  {
    id: 3,
    title: '3. Switches, VLANs e Circuitos',
    summary:
      'Na ponta da rede, o Switch recebe os dados do cliente (ex: VLAN 102 do Banco) e entrega em uma porta Trunk para o transponder DWDM. Se alguém remover a VLAN ou desligar a porta do switch, o circuito cai mesmo com a fibra íntegra.',
    highlightActionLabel: 'Abrir Switches & VLANs',
  },
  {
    id: 4,
    title: '4. Corte de Fibra e Comutação 1+1',
    summary:
      'Quando o OPGW rompe, os canais daquele trecho perdem sinal. Na proteção 1+1, o receptor seleciona a cópia da rota íntegra. Compare um corte em SP–Campinas com o duplo corte. Se as duas rotas falharem, o serviço para. Os 18 ms são ilustrativos.',
    highlightActionLabel: 'Simular Corte em SP ↔ CPS',
  },
  {
    id: 5,
    title: '5. Manobra entre Transportes',
    summary:
      'Para fazer manutenção preventiva sem derrubar clientes, a operação executa uma manobra programada (Make-Before-Break): valida a rota alternativa, pré-provisiona o canal, comuta o tráfego sem perda e só então libera o trecho antigo.',
    highlightActionLabel: 'Preparar Manobra Exemplo',
  },
  {
    id: 6,
    title: '6. OLTs (GPON) e Roteadores L3/BGP',
    summary:
      'Na borda de acesso, OLTs FiberHome atendem dezenas de clientes via splitters ópticos (GPON/XGS-PON), entregam o tráfego nos switches DATACOM e sobem para Roteadores PE (OSPF/BGP) que fecham sessões IP sobre o transporte DWDM.',
    highlightActionLabel: 'Inspecionar OLT & Roteador',
  },
  {
    id: 7,
    title: '7. EDFA e Raman',
    summary: 'Em 195 km, compare a perda com o ganho. Desative a amplificação, observe a proteção e restaure o modo híbrido. Uma margem positiva de potência ainda exige qualidade óptica suficiente.',
    highlightActionLabel: 'Comparar em 195 km',
  },
  {
    id: 8,
    title: '8. BGP até o Norte',
    summary: 'O mesmo prefixo chega a São Paulo por dois transportes. Com os atributos BGP empatados, mude o custo OSPF e observe a preferência. Rompa o transporte ativo e confira qual sessão sobrevive.',
    highlightActionLabel: 'Abrir SP → Rio Branco',
  },
  {
    id: 9,
    title: '9. Diagnóstico DWDM',
    summary: 'Compare a perda extra de 12 dB com o cenário nominal de 140 km. Confira RX, OSNR e circuitos associados. Abra o diagnóstico NOC no inspetor para decidir como investigar, corrigir e validar.',
    highlightActionLabel: 'Investigar atenuação',
  },
  {
    id: 10,
    title: '10. PTT e CDN',
    summary: 'O IX.br permite trocar tráfego com outras redes. No exemplo, 60% dos bytes já estão em cache no Acre. Desative o peering, depois o trânsito, e compare o tráfego no backbone e a entrega local.',
    highlightActionLabel: 'Explorar IX.br e CDN',
  },
  {
    id: 11,
    title: '11. OSPF e MPLS',
    summary: 'O OSPF encontra o caminho de menor custo. O LDP distribui os rótulos para o MPLS. Desligue o LDP em P1–P2, compare a entrega em IP e MPLS e ative a sincronização para testar o desvio.',
    highlightActionLabel: 'Simular o backbone MPLS',
  },
];

interface GuidedTourBannerProps {
  activeChapterId: number;
  onSelectChapter: (chapterId: number) => void;
  onRunChapterDemo: (chapterId: number) => void;
  onClose: () => void;
}

export const GuidedTourBanner: React.FC<GuidedTourBannerProps> = ({
  activeChapterId,
  onSelectChapter,
  onRunChapterDemo,
  onClose,
}) => {
  const chapter =
    DIDACTIC_CHAPTERS.find((c) => c.id === activeChapterId) ?? DIDACTIC_CHAPTERS[0];

  return (
    <div className="didactic-banner" role="region" aria-label="Modo Apresentação Didática">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BookOpen size={17} color="var(--accent-primary)" />
          <strong style={{ fontSize: '0.9rem' }}>
            Modo Apresentação — Explicando Transporte &amp; Dados para Outras Áreas
          </strong>
        </div>
        <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Fechar modo apresentação">
          <X size={14} />
          Fechar
        </button>
      </div>

      <div className="didactic-chapters">
        {DIDACTIC_CHAPTERS.map((ch) => (
          <button
            key={ch.id}
            type="button"
            className={`chapter-btn ${ch.id === chapter.id ? 'active' : ''}`}
            onClick={() => onSelectChapter(ch.id)}
          >
            {ch.title}
          </button>
        ))}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
          paddingTop: 4,
        }}
      >
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-primary)', flex: 1, minWidth: 260 }}>
          {chapter.summary}
        </p>
        {chapter.highlightActionLabel && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onRunChapterDemo(chapter.id)}
          >
            {chapter.highlightActionLabel}
          </button>
        )}
      </div>
    </div>
  );
};
