# Simulador de Transporte Óptico — OPGW, DWDM, Switches & Manobras

Aplicação web interativa desenvolvida para demonstrar de forma visual e prática — tanto para equipes técnicas quanto para outras áreas — como funcionam redes de transporte óptico e de dados na realidade.

## O que o simulador demonstra

- **Camada Física (OPGW)**: Enlaces de fibra óptica em cabos para-raios de linhas de transmissão (230 kV / 500 kV), distância em km, atenuação (dB) e cálculo de OSNR com amplificação óptica.
- **Camada Óptica (DWDM)**: Multiplexação de múltiplos comprimentos de onda ($\lambda_1$ a $\lambda_4$, canais ITU-T 21/23/25/27) trafegando simultaneamente na mesma fibra OPGW.
- **Camada Lógica (Switches L2/L3 & VLANs)**: Configuração de portas `Access` e `Trunk`, associação de VLANs (`102`, `205`, `301`, `410`) e vínculo com transponders DWDM.
- **Comutação Automática (Proteção 1+1)**: Simulação de rompimento de fibra (`LOS`) com comutação automática em `< 50 ms` para rota de proteção vs. interrupção de circuitos sem proteção.
- **Manobras entre Transportes (Make-Before-Break)**: Fluxo guiado em 4 etapas (Validação → Pré-provisionamento → Cutover → Liberação do trecho antigo) para migrar tráfego sem queda do cliente.
- **Modo Apresentação (Didático)**: Roteiro em 5 capítulos para apresentar a rede de transporte a áreas não técnicas.

## Como executar localmente

```bash
npm install
npm run dev
```

## Testes e Build

```bash
# Testes unitários do motor de simulação
npm test -- --run

# Verificação de tipos e build de produção
npx tsc --noEmit && npm run build
```
