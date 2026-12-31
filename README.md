# Simulador de Transporte Óptico — OPGW, DWDM, Switches, OLTs & Roteadores

Aplicação web interativa desenvolvida para demonstrar de forma visual e prática — tanto para equipes técnicas quanto para outras áreas — como funcionam redes de transporte óptico, acesso FTTH e roteamento IP/MPLS na realidade.

- **Acesso Online (GitHub Pages):** https://ttomaszx.github.io/simulador-opgw-dwdm/
- **Repositório GitHub:** https://github.com/TtomaSzx/simulador-opgw-dwdm

## Editor de topologias

Use **Nova topologia** para começar com o mapa vazio. Em **Novo equipamento**, escolha entre o mapa atual e um novo mapa, dê nome e sigla ao POP e selecione o switch DATACOM. A OLT FiberHome é opcional.

1. Adicione dois POPs e arraste os pontos para organizá-los. Também é possível usar as setas do teclado. No celular, use **Ampliar mapa** para reposicionar os pontos com mais precisão.
2. Selecione **Criar primeiro enlace**, indique os extremos e a distância de 5 a 800 km. A posição no desenho não altera a distância.
3. Selecione **Criar primeiro circuito** e configure banda, canal e VLAN. Para simular a queda de uma PON, use a VLAN de serviço da OLT. Para proteção 1+1, crie antes uma segunda rota sem enlaces em comum com a principal.
4. Alterne os mapas pelo seletor **Topologia**. Cada mapa mantém o estado dos equipamentos, dos enlaces, dos circuitos e das falhas na memória desta página. Recarregar ou fechar a página descarta os mapas.

O mapa vazio mantém apenas o catálogo de canais DWDM para provisionamento. Os cenários BGP/IX.br e a apresentação permanecem em **Cenários prontos**. Mudar o cenário de demonstração reinicia somente o mapa de demonstração.

## Laboratórios de rede

Em **Cenários Rápidos**, escolha **BGP · SP → Rio Branco** ou **PTT · IX.br + CDN** para abrir o mapa Norte. O cenário **EDFA + Raman · 195 km** abre o orçamento óptico. Clique em um POP para trocar o modelo DATACOM. A aba **OLT & L3** mostra a FiberHome nos POPs de acesso do Sudeste.

O [roteiro de laboratório](docs/laboratorios-noc.md) contém exercícios, resultados esperados, critérios de diagnóstico e referências. Ao escolher outro cenário, a simulação em memória volta às condições iniciais dele.

## Imagens da versão anterior

### Modo Noturno (NOC) — OLTs GPON/XGS-PON & Roteadores L3/BGP
![Simulador em Modo Noturno com OLT e Roteador L3](docs/images/simulador-modo-noturno-olt-l3.png)

### Modo Claro — Topologia OPGW, DWDM & Apresentação Didática
![Simulador em Modo Claro com topologia OPGW e DWDM](docs/images/simulador-modo-claro.png)

---

## Documentação Visual & Figma

Os diagramas vetoriais editáveis (`.svg`) prontos para importação direta no Figma estão disponíveis em [`docs/figma/`](docs/figma/):

- **Link do Figma do projeto:** *(adicione aqui o link público após importar os arquivos de [`docs/figma/`](docs/figma/README.md) no seu Figma)*

### 1. Arquitetura em Camadas (OPGW → DWDM → Switches → OLT → Roteadores L3)
![Arquitetura em Camadas](docs/figma/01-arquitetura-camadas.svg)

### 2. Comutação Automática 1+1 (`< 50 ms`) vs. Circuito Sem Proteção
![Comutação Automática 1+1](docs/figma/02-comutacao-protecao-1plus1.svg)

### 3. Manobra Programada entre Transportes (*Make-Before-Break*)
![Manobra Make-Before-Break](docs/figma/03-manobra-make-before-break.svg)

### 4. Design System (Modo Claro, Modo Noturno & Canais DWDM)
![Design System Claro e Noturno](docs/figma/04-design-system-temas.svg)

> Para editar esses frames no Figma e compartilhar um link interativo, siga o passo a passo em [`docs/figma/README.md`](docs/figma/README.md).

---

## O que o simulador demonstra

> **Nota de escopo didático:** Este é um simulador estático em memória para demonstração visual e treinamento entre áreas. Métricas como OSNR, tempos de comutação (`~18 ms`, ref. `< 50 ms`), cutover (*make-before-break*), custo OSPF e sessões BGP são **aproximações educativas**, não representando cálculo óptico completo nem conexão com equipamentos reais.

- **Camada Física (OPGW)**: 6 enlaces no Sudeste e 4 corredores no cenário Norte, com fibra óptica em cabos para-raios de linhas de transmissão (230 kV / 500 kV), distância em km, atenuação (dB) e OSNR estimado.
- **Camada Óptica (DWDM)**: Multiplexação de múltiplos comprimentos de onda ($\lambda_1$ a $\lambda_4$, canais ITU-T 21/23/25/27) trafegando simultaneamente na mesma fibra OPGW.
- **Equipamentos e transporte** — Seis perfis DATACOM, etapas de amplificação EDFA/Raman e comparação entre corte, perda extra, margem insuficiente e restauração.
- **Entrega de conteúdo** — Dois transportes iBGP até Rio Branco, peering no IX.br SP, trânsito IP e cache CDN com percentual de bytes ajustável.
- **Camada Lógica (Switches L2/L3 & VLANs)**: Configuração de portas `Access` e `Trunk`, associação dinâmica de VLANs (`102`, `205`, `301`, `410`, `510`) e vínculo com transponders DWDM.
- **OLTs GPON / XGS-PON**: Portas PON (`UP`/`DOWN`) em OLTs FiberHome AN6000-7 em SP-Centro, Campinas e Rio de Janeiro, com ajuste de splitter (`1:16`, `1:32`, `1:64`), cálculo estimado de RX médio das ONUs e contagem de ONUs online.
- **Roteadores L3 / OSPF / BGP**: Roteadores PE/Agregação com `ASN`, `Loopback IP`, subinterfaces L3 (`UP`/`DOWN`), ajuste de custo OSPF com **recálculo dinâmico de rota** (Dijkstra estimado) e sessões BGP (`Established` / `Down`) inferidas a partir das interfaces e circuitos ativos.
- **Capacidade de Canais DWDM (λ)**: Barra de ocupação por enlace (`Gbps usados / taxa do transponder`) e alerta visual quando um canal é sobrecarregado.
- **Criação Customizada**: Formulários para criar **novos circuitos** (com provisionamento automático de VLAN nos switches), **novos enlaces OPGW** e **VLANs customizadas** (`1–4094`) por porta.
- **Cenários Rápidos de Falha e Manutenção**: Botões prontos para demonstrar *Tempestade (Duplo Corte)*, *Erro Humano de VLAN*, *Queda em OLT GPON*, *Atenuação Óptica Alta* e *Manutenção Programada*.
- **Comutação Automática (Proteção 1+1)**: Simulação de rompimento de fibra (`LOS`) com comutação simulada (`~18 ms`, referência `< 50 ms`) vs. interrupção de circuitos sem proteção.
- **Manobras entre Transportes (Make-Before-Break)**: Fluxo guiado em 4 etapas (Validação → Pré-provisionamento → Cutover simulado com revalidação → Liberação do trecho antigo).
- **Modo Noturno (NOC) & Modo Claro**: Tema escuro e claro de alto contraste com persistência em `localStorage`, acessibilidade por teclado e suporte a `prefers-reduced-motion`.
- **Modo Apresentação (Didático)**: Roteiro em 10 capítulos para apresentar toda a rede a áreas não técnicas.

## Como executar localmente

```bash
npm install
npm run dev
```

## Testes e Build

```bash
# Testes unitários do motor de simulação (16 testes)
npm test -- --run

# Verificação de tipos, lint e build de produção
npx tsc --noEmit && npm run lint && npm run build
```
