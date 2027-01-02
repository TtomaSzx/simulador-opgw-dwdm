# Simulador de Transporte Óptico — OPGW, DWDM, Switches, OLTs & Roteadores

Aplicação web interativa desenvolvida para demonstrar de forma visual e prática — tanto para equipes técnicas quanto para outras áreas — como funcionam redes de transporte óptico, acesso FTTH e roteamento IP/MPLS na realidade.

- **Acesso Online (GitHub Pages):** https://ttomaszx.github.io/simulador-opgw-dwdm/
- **Repositório GitHub:** https://github.com/TtomaSzx/simulador-opgw-dwdm

## OSPF, MPLS e LDP

Abra **Cenários Rápidos → OSPF · MPLS · LDP** para testar dois caminhos entre PE1 e PE2. Altere o custo de PE1–P1 para 30 e pressione Enter. O caminho via P3 passa a ter o menor custo. Compare os rótulos, as cores do mapa e o monitor.

Em uma topologia própria, use **Ativar protocolos** após criar um circuito entre dois roteadores ou switches de racks diferentes. Conecte os mesmos equipamentos em circuitos sucessivos para formar uma rota com vários saltos. Escolha a origem, o destino, a demanda e o encaminhamento IP ou MPLS. Desativar o laboratório restaura a carga automática e guarda os ajustes durante a sessão do mapa.

O exercício usa uma área OSPF, custos simétricos por circuito e um fluxo unidirecional. O LDP distribui rótulos de transporte simulados. Os perfis didáticos não atestam suporte a funcionalidades ou licenças em modelos reais. Veja o [exercício de falhas e sincronização](docs/laboratorios-noc.md#ospf-mpls-e-ldp).

## Editor de topologias

Clique em **Nova topologia** na barra acima do mapa. Dê um nome à simulação e escolha **Criar mapa vazio**. Só o catálogo de canais DWDM fica disponível para provisionamento.

1. Use **Novo POP** para criar cada local com nome e sigla. O rack começa vazio. Arraste os POPs ou use as setas do teclado para organizar o desenho.
2. Clique em **Novo equipamento**. Escolha o POP, o tipo e o modelo. Repita para instalar outros equipamentos no mesmo local. Em **POP e rack**, conecte a OLT a um switch local. Roteadores também podem ir direto à linha.
3. Com dois POPs, use **Criar primeiro enlace** e informe a distância de 0,1 a 800 km. A posição no desenho não altera a distância. Configure EDFA e Raman no enlace. Instale MUX ou ROADM nos POPs intermediários.
4. Em **Criar primeiro circuito**, escolha os equipamentos das duas pontas, a banda, o canal e a VLAN. Use a mesma VLAN da OLT quando ela for a ponta de acesso. Para proteção 1+1, crie uma segunda rota sem enlaces em comum com a principal.
5. Use **Simulação** para alternar entre mapas ou voltar a **Cenários prontos**, onde ficam os exemplos de custos BGP, IX.br e CDN. **Recarregar ou fechar a página descarta as simulações criadas.**

Também é possível começar em **Novo equipamento** e selecionar **Nova topologia do zero** para criar o mapa e o primeiro POP junto com o equipamento.

## Rack e redundância entre dois POPs

Em **POP e rack**, toque numa posição livre para instalar um equipamento nela. Toque no painel frontal do equipamento para inspecionar as portas, desligá-lo ou removê-lo. Equipamentos com cabos, circuitos ou uplinks vinculados ficam protegidos contra remoção.

### Rack interativo

Em **Cenários Rápidos → Rack · Servidores e firewall**, abra o datacenter de exemplo. Em mapas próprios, abra **Rack interativo** na barra do editor após criar o primeiro POP.

- Escolha o tamanho do rack no cadastro do POP ou no painel do rack. Há opções de 6, 9, 12, 16, 18, 24, 32, 36, 42 e 48 U, além de expansão automática em blocos de 6 U. Reduzir o tamanho preserva as posições. Se algum equipamento ficar de fora, a alteração é recusada.
- Cada servidor de aplicação, DNS ou banco ocupa 2 U e o NAS ocupa 4 U. Os demais equipamentos ocupam 1 U. As posições são contíguas a partir da unidade escolhida.
- Em **Novo equipamento**, selecione um switch DATACOM e 8, 16, 24, 32 ou 48 portas. Essa escolha altera o painel didático, sem afirmar a quantidade de portas físicas de um modelo comercial.
- Clique em uma porta para identificá-la, desligá-la ou conectá-la a outra no mesmo rack. Nomeie o cabo e escolha Cat6 UTP, fibra OM4, fibra OS2 ou DAC. As cores identificam o meio. O modelo local não calcula perdas ou compatibilidade de conectores.
- Use **Ir à outra ponta** ou siga a **Rota no rack**. O percurso local atravessa patch panels e pares do firewall e termina no primeiro equipamento ativo de destino. É possível copiar ou exportar o percurso em CSV. Entre POPs, use circuitos e **Ver POP remoto**.
- Para testar um servidor, ligue uma NIC ao switch, diretamente ou através do firewall. Provisione um circuito escolhendo a NIC como terminal. A porta de switch com cabo já está ocupada. Para um circuito entregue diretamente em um switch, escolha uma porta livre.
- O firewall transparente tem quatro pares de portas. O bloqueio por serviço afeta os fluxos que passam por ele e mantém o estado do transporte. O simulador não implementa inspeção de pacotes ou regras de um fabricante específico.

### Fibras redundantes

Em **Enlaces → Novo Enlace**, escolha **OPGW**, **ADSS**, **Aéreo espinado**, **Subterrâneo · Dutos** ou **Aéreo · Genérico**. Para criar um anel de dois POPs, cadastre duas rotas físicas distintas entre os mesmos locais. Depois crie um circuito com **Proteção 1+1**. A rota mais curta começa como principal. Os códigos AÉR, ADSS, ESP, SUB e OPGW distinguem as fibras no desenho, no monitor, nos circuitos e nas manobras.

## Como ampliar o mapa

- **Área** aumenta o espaço onde é possível colocar os POPs. A área também cresce automaticamente se o desenho ficar sem espaço. O seletor impede reduções que deixariam POPs de fora.
- **Altura** ajusta a janela do mapa entre 250 e 900 px. **Tela cheia** ocupa a janela do navegador. Use Esc ou **Sair da tela cheia** para voltar.
- Use **+** e **−** para mudar o zoom, clique no percentual para voltar a 100% ou selecione **Ajustar tudo** para enquadrar a rede. Arraste o fundo para navegar e os POPs para reposicioná-los. A distância cadastrada e o sinal permanecem iguais.
- Cada mapa mantém suas escolhas de área, altura e zoom durante a sessão.

## Isolamento e cores no mapa

Um POP com enlaces cadastrados fica vermelho e recebe o aviso **ISOLADO** ao perder a última fibra operacional. O NOC registra a perda e a recuperação. O contorno âmbar sinaliza falha parcial ou porta desligada. Um POP novo sem fibras permanece neutro.

Em **Isolamento**, use **Enlaces locais** para verificar as fibras de cada POP. Selecione **Até** e a sigla de um POP central para localizar também grupos sem caminho óptico até ele. O critério vale para o mapa atual. O isolamento é físico e independe de circuitos, sessões BGP e respostas SNMP.

A cor compara o maior entre RX e TX com a capacidade por sentido. Cinza indica zero, verde indica uso positivo abaixo de 30%, amarelo vai de 30% a menos de 80% e laranja começa em 80%. Vermelho tracejado com × tem prioridade em cortes e falhas ópticas. Um alerta com sinal utilizável aparece com **!**. O mapa e o monitor compartilham as amostras simuladas e a pausa da variação automática.

## Monitor do enlace

Selecione um trecho no mapa ou no seletor do **Monitor do enlace**, logo abaixo do mapa. Também é possível abrir o monitor em **Enlaces → Ver tráfego, conectividade e sinal**.

- **Tráfego** mostra RX e TX a partir do primeiro POP da seta. A ocupação usa o maior dos dois sentidos. A capacidade automática soma os canais do catálogo (220 Gbps). O painel de canais continua mostrando a banda provisionada.
- **Conectividade** estima o RTT do trecho e a perda de ping. Use **Simular carga → Simular falha SNMP** para isolar uma falha de gerência.
- **Sinal óptico** compara o TX de referência com o RX da seção simulada e mostra margem, perda e OSNR. Em LOS, os valores de recepção ficam sem leitura.

Em **Simular carga → Ativar teste de carga**, ajuste a capacidade e a demanda por sentido. O teste é local. Selecione **Voltar aos circuitos** para acompanhar as rotas novamente. Todas as amostras são fictícias e não há consultas externas de monitoramento.

## Laboratórios de rede

Em **Cenários Rápidos**, abra **Backbone ADSS · 1+1** para testar o corte de uma rota ADSS e a comutação para dutos e cabo espinado. Escolha **BGP · SP → Rio Branco** ou **PTT · IX.br + CDN** para abrir o mapa Norte. O cenário **EDFA + Raman · 195 km** abre o orçamento óptico. Clique em um POP para trocar o modelo DATACOM. A aba **OLT & L3** mostra a FiberHome nos POPs de acesso do Sudeste.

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
- **Criação Customizada**: Formulários para criar **novos circuitos** (com provisionamento automático de VLAN nos switches), **enlaces OPGW ou terrestres** e **VLANs customizadas** (`1–4094`) por porta.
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
# Testes unitários do motor de simulação
npm test -- --run

# Verificação de tipos, lint e build de produção
npx tsc --noEmit && npm run lint && npm run build
```
