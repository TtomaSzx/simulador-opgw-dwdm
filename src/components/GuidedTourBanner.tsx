import React from 'react';
import { BookOpen, X } from 'lucide-react';

export interface DidacticChapter {
  id: number;
  title: string;
  summary: string;
  highlightActionLabel?: string;
}

export const DIDACTIC_CHAPTERS: DidacticChapter[] = [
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
      'Quando uma torre ou cabo OPGW sofre rompimento (LOS), circuitos com proteção 1+1 comutam automaticamente em menos de 50 ms para a rota alternativa. Já circuitos sem proteção ficam fora do ar até o reparo físico.',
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
      'Na borda de acesso, OLTs atendem dezenas de clientes via splitters ópticos (GPON/XGS-PON), entregam o tráfego nos Switches e sobem para Roteadores PE (OSPF/BGP) que fecham sessões IP sobre o transporte DWDM.',
    highlightActionLabel: 'Inspecionar OLT & Roteador',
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
