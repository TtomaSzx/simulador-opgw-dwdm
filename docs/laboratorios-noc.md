# Laboratório NOC · do OPGW à entrega de conteúdo

As rotas, políticas, taxas de cache, IPs e distâncias são exemplos. Não representam medições de uma rede ou de participantes específicos do IX.br. Selecionar um cenário reinicia suas condições. Use **Resetar** para voltar ao Sudeste.

## Datacenter, cabeamento e firewall

Abra **Cenários Rápidos → Rack · Servidores e firewall**. O rack DC contém 11 U ocupadas de 12 U. O rack do POP remoto tem 6 U. Três serviços de 10G compartilham o enlace ADSS. No monitor, confira a quantidade de fluxos ativos. As taxas variam a cada amostra.

1. **Rastreie a aplicação.** Selecione a NIC 1 de Aplicação. Role o painel de detalhes até **Rota no rack**. O cabo APP-05 chega à parte traseira da posição 5 do patch panel. Na frente, LAN-05 segue até a porta 1 do firewall. A porta 2 sai para a porta 5 do Core 01 por fibra OM4. Exporte o CSV e compare os identificadores.
2. **Bloqueie apenas HTTPS.** Selecione a porta 1 do firewall. Em **Política do firewall**, bloqueie HTTPS. A aplicação perde a entrega, enquanto SQL e backup continuam ativos. Feche o rack e confira dois fluxos no monitor. O enlace permanece íntegro. Volte ao rack e permita HTTPS.
3. **Simule uma falha de alimentação.** Desligue o firewall. Aplicação e banco de dados dependem dele. O backup continua pela porta 48 do Core 01. Religue o firewall e confirme a recuperação dos três serviços.
4. **Isole uma porta.** Desligue apenas a porta 48 no Core 01. A falha afeta o backup. Religue a porta e pare o serviço no próprio NAS. Compare os eventos no log do NOC e a disponibilidade do circuito.
5. **Expanda o rack.** Tente reduzir o rack DC para 6 U e confira a posição em conflito. Aumente para 42 U, marque **Ocultar vazios** e confirme que as rotas continuam iguais.

No laboratório, o patch panel é passivo. A posição frontal se liga à traseira de mesmo número. O firewall encaminha entre os pares 1–2, 3–4, 5–6 e 7–8. As regras se aplicam por tipo de serviço e a categoria Outros abrange circuitos sem servidor. O percurso local fica dentro de um POP. As ligações entre POPs continuam no mapa de fibras.

## OSPF, MPLS e LDP

Abra **Cenários Rápidos → OSPF · MPLS · LDP**. PE1 e PE2 são equipamentos de borda. P1, P2 e P3 formam o núcleo. Cada circuito ponto a ponto equivale a uma interface lógica em cada ponta. Um ROADM que só transporta o sinal não é um salto OSPF.

1. **Observe a rota inicial**. PE1 → P1 → P2 → PE2 soma 10 + 10 + 10. Via P3, o custo é 20 + 20. O OSPF usa o caminho de custo 30, mesmo com mais saltos. No monitor, 80 Gb/s ocupam 36,36% dos 220 Gb/s do catálogo óptico.
2. **Siga os rótulos**. PE1 insere 16002 (PUSH). P1 troca 16002 por 16003 (SWAP). P2 remove o rótulo (POP) antes da entrega IP em PE2. Essa retirada no penúltimo salto é chamada PHP. Com dois equipamentos diretamente ligados, o exercício mostra IP no único salto.
3. **Altere o custo** de PE1–P1 para 30 e pressione Enter. A rota via P3 vence por 40 contra 50. Volte o custo para 10.
4. **Desligue LDP em P1–P2**. Ainda há adjacência OSPF Full e sinal óptico. O serviço que exige um caminho MPLS completo perde a entrega. Selecione **IP via OSPF** e confirme a retomada. Volte para **MPLS via LDP**.
5. **Marque Sincronizar LDP e OSPF**. A métrica anunciada do trecho passa a 65535 enquanto faltar LDP. O tráfego segue por P3. Se a alternativa também cair, o custo máximo pode continuar sendo o único caminho IP. Verifique a entrega MPLS separadamente.
6. **Religue LDP**. Selecione PE1–P1 e simule o rompimento no painel de enlaces. Agora o circuito cai, a adjacência sai de Full e o OSPF recalcula a rota. Compare com **Backbone ADSS · 1+1** usando **Ativar protocolos**. Nesse cenário, após um corte a proteção pode preservar o circuito e a vizinhança.

### Limites do exercício

- A área 0 usa custos de 1 a 65535 nos dois sentidos. O cálculo SPF escolhe um único caminho, com desempate pela primeira rota encontrada. A convergência é imediata, sem temporizadores nem ECMP.
- O estado LDP é simplificado por circuito. Os rótulos são fictícios e têm significado local. A simulação de serviço exige LDP em todo o caminho quando MPLS está selecionado. O laboratório não emula pacotes de controle nem configura equipamentos reais.
- O fluxo selecionado substitui a carga automática nos circuitos entre roteadores e switches dos racks. A taxa é limitada pela menor banda contratada no caminho. O monitor aplica os limites do canal e testes manuais locais separadamente. BGP e os circuitos de acesso da OLT continuam independentes.

Referências técnicas para estudo

- [OSPFv2 e o cálculo SPF · RFC 2328, seção 16.1](https://www.rfc-editor.org/rfc/rfc2328#section-16.1)
- [Arquitetura MPLS e PHP · RFC 3031, seção 3.16](https://www.rfc-editor.org/rfc/rfc3031#section-3.16)
- [Distribuição de rótulos · RFC 5036](https://www.rfc-editor.org/rfc/rfc5036)
- [Sincronização LDP e IGP · RFC 5443](https://www.rfc-editor.org/rfc/rfc5443)

## Monte uma rede do zero antes de simular falhas

Em **Nova topologia**, crie um mapa vazio chamado **Lab Norte**. Use **Novo POP** para criar dois locais fictícios, A e B. Instale os equipamentos com **Novo equipamento** na ordem da tabela.

| POP | Identificação | Modelo | Configuração |
| --- | --- | --- | --- |
| A | SW01 | DATACOM DM 4380 | Mantenha as duas portas ativas |
| A | OLT01 | FiberHome AN6000-15 | GPON, VLAN 510, conexão interna com SW01 |
| A | PE01 | Huawei NE40E | AS 65100, conexão interna com SW01 |
| B | PE02 | Nokia 7750 SR | AS 65200, direto à linha |

Ligue A e B com um enlace de 140 km. Crie dois circuitos de 10G sem proteção. Para **IP**, escolha PE01 e PE02, VLAN 205 e canal 21. Para **Acesso**, escolha OLT01 e PE02, VLAN 510 e canal 23.

1. No rack A, desligue a GPON de OLT01. Só **Acesso** deve cair. A porta da OLT não faz parte do circuito entre os roteadores. Religue a GPON.
2. Desligue SW01. Os dois circuitos dependem dele e caem juntos. Confira que o OPGW continua íntegro. Religue SW01.
3. Rompa o enlace. Compare a perda de sinal com o caso anterior. Os dois circuitos caem e a sessão eBGP aparece como **Down**. Repare o enlace e confira **Established**.
4. Acrescente um POP C com ROADM e enlaces A–C e C–B. Crie um novo circuito de 1G com proteção 1+1 em outro canal. Repita o corte A–B. Confira a rota via C e desligue o ROADM para observar a perda da proteção.

O rack reserva portas individuais no switch e permite um sistema óptico compartilhado por POP quando instalado. O simulador infere a sessão pelo estado do circuito entre roteadores e compara os ASNs para distinguir iBGP de eBGP. As taxas e portas são simplificações para o exercício. Para comparar custos de transporte, peering e cache, volte a **Simulação → Cenários prontos**.

## Compare ADSS, dutos e aéreo espinado

Abra **Cenários Rápidos → Backbone ADSS · 1+1**. O circuito de 10 Gbps liga os POPs A e B e tem dois caminhos fictícios.

| Enlace | Instalação | Papel |
| --- | --- | --- |
| ADSS-01 | Aéreo dielétrico autossustentado | A → B, 140 km, com EDFA |
| SUB-02 | Subterrâneo em dutos | A → C, 75 km |
| ESP-03 | Aéreo espinado em cordoalha | C → B, 90 km |

1. Selecione ADSS-01. Com 0,21 dB/km, 2 dB de perdas passivas, TX de 0 dBm e ganho de 18 dB, o RX de referência é −13,4 dBm.
2. Simule um rompimento. Observe a rota pelo ROADM do POP C e compare o monitor nos três enlaces. O tráfego sai de ADSS-01 e percorre SUB-02 e ESP-03 em sequência.
3. Rompa ESP-03. O duto permanece íntegro, mas falta um trecho para chegar a B. Repare ADSS-01 e confira o retorno do circuito.
4. Em um novo mapa, escolha **Enlaces → Novo Enlace → Tipo de instalação**. Compare cabos de mesma distância variando a atenuação por quilômetro. O coeficiente inicial é didático e pode ser alterado no cadastro. A instalação identifica a infraestrutura. Não se atribui uma penalidade de sinal apenas por usar duto, espinamento ou ADSS.

Referências de instalação · [Cabo ADSS](https://fibratech.net.br/wp-content/uploads/2022/07/Cabo-ADSS-3.pdf) e [espinamento e dutos](https://www.caism.unicamp.br/download/ti/cabeamento_estruturado/07-Praticas%20de%20Instalacao.pdf#page=54).

## Teste duas fibras entre os mesmos POPs

1. Crie um mapa vazio, dois POPs e um roteador em cada um. Selecione a posição U2 no rack A. Escolha o mesmo ASN para os dois roteadores.
2. Em **Enlaces**, ligue os POPs por uma fibra terrestre aérea de 25 km chamada Rodovia. Clique em **Novo Enlace** e adicione uma fibra terrestre subterrânea de 40 km chamada Centro entre os mesmos POPs.
3. Crie um circuito entre os roteadores com **Proteção 1+1**. Observe o código AÉR-01 na rota ativa e SUB-02 na reserva. Em caso de distâncias iguais, o primeiro enlace cadastrado tem preferência.
4. Rompa AÉR-01 e compare os dois monitores. A sonda direta da fibra rompida perde resposta. A rota do circuito migra para SUB-02 e o iBGP permanece estabelecido. O monitor contabiliza somente a cópia selecionada.
5. Rompa também SUB-02. O circuito e a sessão caem. Repare AÉR-01 e confira a recuperação. Um circuito sem proteção depende apenas da rota em que foi provisionado.

O exercício trata cada enlace como um caminho físico independente. Dois cabos que compartilham postes, dutos ou uma caixa podem falhar juntos. Simule essa situação com dois cortes. A escolha do meio identifica a infraestrutura e todas as opções usam o mesmo modelo óptico didático.

## Diferencie perda de proteção e isolamento

1. No cenário **Backbone ADSS · 1+1**, rompa ADSS-01. A e B ainda se comunicam por C. Observe os percentuais migrarem para as duas fibras da proteção.
2. Rompa também ESP-03. B fica vermelho com o texto **ISOLADO** e aparece no log do NOC. SUB-02 permanece disponível e cinza, pois o circuito ficou sem caminho até B.
3. Repare ESP-03. B volta a ter conectividade, embora ADSS-01 continue rompido. Repare o ADSS e confira o retorno à rota principal.
4. Em uma topologia própria A–B–C–D, escolha **Até A** em **Isolamento** e rompa B–C. C e D ainda têm uma ligação entre si, mas perderam o acesso até A. Compare com **Enlaces locais** e depois adicione uma fibra A–D para restabelecer o caminho.

## Compare tráfego, conectividade e sinal

1. Selecione SP–Campinas no mapa. No monitor abaixo dele, clique em **Simular carga → Ativar teste de carga**. Com 50 Gbps por sentido, a entrada de 488,99 Mbps representa cerca de 0,98% e a saída de 40,23 Gbps representa 80,46%. Em full duplex, o maior percentual indica a ocupação.
2. Suba a saída para 120%. A demanda é de 60 Gbps e passam 50 Gbps. Neste exercício, o ping acompanha o descarte no sentido mais carregado, ou seja, 10 de 60 Gbps (16,67%). A potência óptica permanece igual. Reduza a carga para 50%.
3. Marque **Simular falha SNMP**. A gerência perde a resposta, mas o ping funciona e o gerador continua enviando dados. Os valores vêm do simulador. Desmarque a opção e clique em **Voltar aos circuitos**.
4. Abra **EDFA · 140 km**. Injete atenuação e observe o RX cair 12 dB. Compare o alerta com o corte físico. No corte, a latência fica sem leitura e o ping perde 100%. Observe a carga migrar para a rota de proteção dos serviços que dispõem dela.
5. Em **PTT · IX.br + CDN**, confira 2,4 Gbps de saída de SP pelo transporte preferido. Derrube a sessão A e selecione SP–BSB. O conteúdo remoto passa por B. O enlace físico de A ainda pode responder ao ping.

A cada dois segundos, a demanda comum varia de 43% a 69% da banda contratada na ida e de 6% a 14% na volta. Os transportes do Norte usam a demanda remota do cenário e um retorno ilustrativo de 3%. Cada canal limita os dois sentidos separadamente. O RTT direto acrescenta 0,4 ms à propagação de ida e volta e simula fila acima de 80% no canal mais ocupado. O teste local substitui os contadores daquele trecho sem alterar a capacidade provisionada ou o cálculo de rotas. Os indicadores de gerência supõem uma sonda em cada ponta do trecho, inclusive sem circuitos de cliente.

## 1. Identifique a camada da falha

No mapa Sudeste, abra **SPC → Switches**. Troque o DM 4770 pelo DM 4170. O circuito de 100G fica sem portas compatíveis, enquanto o de 10G continua. Com o DM 4360, o serviço de 10G também para. Retorne ao DM 4770. Em **OLT & L3**, desative a GPON 1/1/1 e observe a VLAN 510. Os enlaces físicos permanecem íntegros.

Os painéis representam as portas usadas no exercício. O perfil limita a taxa de cada porta e mantém as VLANs e o estado administrativo. O simulador abstrai transceptores, agregação, capacidade simultânea do chassi e configuração de licenças. O uplink da OLT é uma referência da instalação original. Os canais em passagem óptica pelo ROADM não atravessam o switch local. No cenário Norte há trânsito Ethernet intermediário e as duas portas precisam estar disponíveis.

| Perfil DATACOM | Variante ou interfaces de referência |
| --- | --- |
| [DM 4170](https://datacom.com.br/pt/produtos/switches/dm4170) | 24GX+12XS |
| [DM 4270](https://datacom.com.br/pt/produtos/switches/dm4270) | 48XS+6CX |
| [DM 4360](https://datacom.com.br/pt/produtos/switches/dm4360) | 4 SFP GE e 4 RJ45 GE |
| [DM 4370](https://datacom.com.br/pt/produtos/switches/dm4370) | 8 GE e 4 SFP+ 10GE |
| [DM 4380](https://datacom.com.br/pt/produtos/switches/dm4380) | 12 SFP+ 10GE e 3 QSFP28 |
| [DM 4770](https://datacom.com.br/pt/produtos/switches/dm4770) | 32CX |

A [FiberHome AN6000-7](https://en.fiberhome.com/AN6000Series/20240118/46016.html) representa o acesso PON. A nomenclatura das portas é ilustrativa. O transporte de longa distância termina nos equipamentos DWDM.

## 2. Compare um corte, dois cortes e uma falha lógica

1. Em **Corte com proteção**, verifique a perda de sinal entre SP e Campinas. A proteção 1+1 seleciona a cópia recebida via Santos. O mapa destaca o caminho selecionado, e os indicadores de capacidade contabilizam essa rota. O tempo de 18 ms é ilustrativo.
2. Rompa também SP–Santos. A proteção precisa de diversidade física. Agora os dois caminhos de São Paulo estão indisponíveis. Repare um e observe os circuitos que voltam. Repare o segundo e confira o retorno à rota principal.
3. Após **Resetar**, rompa Campinas–Santos. O link do Porto não tem proteção 1+1. Mesmo existindo outro caminho no mapa, ele não é ativado automaticamente para esse serviço.
4. Compare com **Erro Humano de VLAN**. Perda de serviço com potência normal pede verificação de porta, VLAN, interface e roteamento. Um alarme LOS sozinho não identifica a causa física.

## 3. Calcule o orçamento óptico

Escolha **EDFA · 140 km**. A seção tem 29,4 dB na fibra e 2 dB passivos. Com TX de referência de 0 dBm e EDFA de 18 dB, o RX é −13,4 dBm. Injete 12 dB e observe −25,4 dBm. Retire o ganho e veja o que acontece com a proteção. Repare a perda e compare novamente.

Em **EDFA + Raman · 195 km**, a perda nominal é 44,9 dB.

| Amplificação | Ganho | RX | Margem sobre −32 dBm |
| --- | ---: | ---: | ---: |
| Desligada | 0 dB | −44,9 dBm | −12,9 dB |
| Raman | 10 dB | −34,9 dBm | −2,9 dB |
| EDFA | 18 dB | −26,9 dBm | 5,1 dB |
| Híbrida | 28 dB | −16,9 dBm | 15,1 dB |

A potência é expressa em dBm. Perdas, ganhos e margens são diferenças em dB. Abaixo de −32 dBm ou 12 dB de OSNR, o exercício considera o sinal inutilizável. Esses limites são fictícios. O OSNR é um indicador heurístico. O modelo não calcula propagação não linear, saturação, ruído ASE acumulado nem equalização por lambda. Corredores acima de 200 km são divididos em seções iguais com regeneração ideal entre elas. A perda extra incide em uma seção. A soma de perdas passivas do corredor não é subtraída do TX de um único receptor.

### Diagnóstico de atenuação DWDM

| Evidência | Hipótese a verificar | Próxima comparação |
| --- | --- | --- |
| TX estável e queda simultânea do RX em todas as lambdas | Perda no trecho comum, emenda, dobra ou amplificador | Entrada e saída de cada estágio, ambos os sentidos e histórico |
| Um canal degradado | Transponder, patch cord ou filtro do ROADM | Espectro com OSA, potência por lambda, frequência, alarmes e vizinhas |
| Potência normal e erros crescentes | Qualidade insuficiente, ruído ou filtragem | OSNR, BER pré/pós-FEC, contadores e referência do fabricante |
| LOS abrupto | Interrupção, TX remoto desligado, falha de energia ou conexão | Alarmes nas duas pontas, supervisão, alimentação e abrangência |

Registre horários, proteja o tráfego e comprove capacidade da alternativa antes de uma intervenção. Coordene OPGW com a concessionária e equipes habilitadas. Nunca olhe na fibra, abra conexões com bombeamento ativo ou contorne proteções de laser. Após isolamento e liberação, a equipe autorizada pode comparar traços OTDR nos dois sentidos com a referência e medir perda de inserção com fonte e medidor. Corrija a causa comprovada e valide potência, erros, tráfego e redundância antes de encerrar. Evite compensar uma anomalia elevando o ganho.

## 4. Separe a seleção BGP da proteção 1+1

Abra **BGP · SP → Rio Branco**. Dois circuitos de 10G independentes chegam ao Acre. A passa por Cuiabá e B por Brasília. Cada sessão iBGP usa um próximo salto distinto, com alcance vinculado ao respectivo transporte. A decisão exibida é a de São Paulo para 203.0.113.0/24.

- Os atributos anteriores ao custo interno estão empatados. A vence por 10 contra 30. Suba A até 40. B recebe o fluxo mesmo com distância maior. Em empate o laboratório escolhe A.
- Desative BGP B. O transporte permanece disponível e A volta a encaminhar. Reative BGP B e rompa SP–Brasília. Agora há também uma falha física. Rompa o outro transporte e veja a retirada da última rota.
- Repare os dois. Desative uma porta de trânsito em Cuiabá e verifique a sessão correspondente. A convergência é instantânea no exercício, sem emulação de temporizadores BGP ou BFD.

## 5. Compare PTT, trânsito e CDN

Abra **PTT · IX.br + CDN**. A origem de conteúdo usa 198.51.100.0/24. A política do ISP em SP atribui LOCAL_PREF 200 ao peering e 100 ao trânsito. Preferir trânsito baixa o peering para 80. São valores do exercício. Os servidores de rotas distribuem anúncios e não transportam os dados. O retorno foi assumido simétrico para visualizar o fluxo.

| Experimento com demanda de 6 Gb/s | Cache em Rio Branco | Backbone | Sem entrega |
| --- | ---: | ---: | ---: |
| 60% dos bytes em cache válido | 3,6 | 2,4 | 0 |
| Peering desligado, trânsito disponível | 3,6 | 2,4 | 0 |
| Duas saídas externas ou dois transportes indisponíveis | 3,6 | 0 | 2,4 |
| Mesmo isolamento, cache desligado | 0 | 0 | 6 |

O cache é genérico e atende somente objetos válidos e independentes da origem, com acesso local operacional. O controle usa proporção de bytes, não quantidade de requisições. O painel separa o fluxo efetivo da capacidade de 10G provisionada por circuito.

## Referências técnicas

- [RFC 4271, seção 9.1.2.2](https://www.rfc-editor.org/rfc/rfc4271.html#section-9.1.2.2) e [RFC 9107](https://www.rfc-editor.org/rfc/rfc9107.html) sobre preferência e custo interno.
- [Serviço de route servers do IX.br](https://docs.ix.br/route-server-and-commmunities) e [participantes em São Paulo](https://ix.br/particip/sp).
- [Cloudflare, comportamento de cache](https://developers.cloudflare.com/cache/concepts/cache-behavior/).
- [ITU-T G.Sup42](https://www.itu.int/rec/T-REC-G.Sup42/en), [Cisco, segurança óptica Raman](https://www.cisco.com/c/en/us/td/docs/optical/15000r10_0/dwdm/network_config/guide/b_ons_network_configuration/m_454d98_networkref.pdf) e [FOA, testes de fibra](https://www.thefoa.org/tech/FAQS/FAQ-TEST.HTM).
