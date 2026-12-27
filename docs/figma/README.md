# Pacote Figma — Documentação Visual Vetorial

Esta pasta reúne os **frames vetoriais editáveis (`.svg`)** do Simulador de Transporte Óptico (`OPGW`, `DWDM`, `Switches`, `OLTs` e `Roteadores L3/BGP`), prontos para importação direta no Figma.

## Arquivos incluídos

| Frame | Arquivo | Conteúdo |
| --- | --- | --- |
| 01 | `01-arquitetura-camadas.svg` | Arquitetura completa em 5 camadas (`OPGW` → `DWDM` → `Switches/VLANs` → `OLTs` → `Roteadores PE L3/BGP`) |
| 02 | `02-comutacao-protecao-1plus1.svg` | Comparativo visual de corte de fibra (`LOS`), comutação automática `1+1` (`18 ms`) vs. circuito sem proteção |
| 03 | `03-manobra-make-before-break.svg` | Fluxo operacional da manobra programada em 4 etapas (*Make-Before-Break*) |
| 04 | `04-design-system-temas.svg` | Tokens de cores do Modo Claro e Modo Noturno, badges de status e grid DWDM |

As capturas de tela reais do simulador ficam em `../images/`:
- `simulador-modo-claro.png`
- `simulador-modo-noturno-olt-l3.png`

## Como importar no Figma e publicar o link no repositório

1. Abra um novo arquivo **Figma Design** na sua conta em https://www.figma.com.
2. Arraste os 4 arquivos `.svg` desta pasta para o canvas do Figma (cada bloco, linha, camada e texto é importado como vetor editável).
3. Arraste também as capturas de tela de `docs/images/` para o mesmo arquivo, se quiser incluir o preview da aplicação.
4. Clique em **Share** → configure o acesso desejado → **Copy link**.
5. Cole o link do seu arquivo na seção **Documentação Visual & Figma** do [README.md](../../README.md) e faça o commit.
