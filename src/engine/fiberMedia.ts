export const media = {
  opgw: { label: 'OPGW', code: 'OPGW', description: 'Fibras no cabo para-raios da linha de transmissão.' },
  adss: { label: 'ADSS · Aéreo autossustentado', code: 'ADSS',
    description: 'All-Dielectric Self-Supporting. Cabo dielétrico que se sustenta entre os apoios sem cordoalha externa.' },
  lashed: { label: 'Aéreo espinado', code: 'ESP',
    description: 'Cabo óptico fixado a uma cordoalha de sustentação por um fio de espinamento.' },
  underground: { label: 'Subterrâneo · Dutos', code: 'SUB',
    description: 'Cabo instalado em dutos. Dois cabos no mesmo duto podem ser afetados pela mesma escavação.' },
  aerial: { label: 'Aéreo · Genérico', code: 'AÉR',
    description: 'Use quando o método de sustentação não estiver definido.' },
};
export type FiberMedium = keyof typeof media;
