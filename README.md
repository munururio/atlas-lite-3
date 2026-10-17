# atlas.

Protótipo navegável (v0.1) do Atlas, um app de estudos de matemática com as aulas como centro. Ele segue a [`ATLAS_SPEC.md`](./ATLAS_SPEC.md).

React 19 + TypeScript + Vite + Tailwind CSS 4 + Lucide. Não tem backend, login nem integrações. O estado fica no `localStorage` do navegador.

## Rodar

```bash
npm install
npm run dev        # http://localhost:5173  (mostra também o endereço na rede, para abrir no celular)
```

Build de produção:

```bash
npm run build      # checa tipos e gera dist/
npm run preview    # http://localhost:4173
```

O `dist/` funciona em qualquer hospedagem estática (usa hash router e caminhos relativos). Ele precisa ser servido por um servidor, porque abrir o `index.html` direto do disco não funciona.

## O que está pronto

- **Hoje**: mostra a próxima atividade com `Começar`/`Continuar` e um anel segmentado com o progresso real do módulo em foco (cada bloco é uma atividade). Tem também um atalho discreto para as revisões e um estado vazio que leva à escolha de um módulo.
- **Trilha**: módulos agrupados por área, com busca por código, título ou nome de aula, sem diferenciar acentos. A conclusão só aparece quando há registro real. O botão `+` cria um módulo complementar.
- **Detalhe do módulo**: código e título, origem editável (Curso, complemento proposto ou catálogo do curso), barra de progresso por atividade, filtro por tipo e lista com estado individual. Dá para marcar direto na lista, com opção de desfazer. `Continuar` abre a próxima atividade pendente. Também permite adicionar atividades e excluir módulos criados por você.
- **Sessão de estudo**: indica que a atividade é no curso, sem links inventados. Tem os botões `Concluí`, `Ainda não` e `Voltar`, além de uma nota opcional salva automaticamente. Depois de concluir, aparecem `Comparei minha solução com a do professor` e `Revisar daqui a alguns dias`, e o botão `Próxima`.
- **Revisão**: fila enxuta, um card por vez, com `Refiz sozinho`, `Precisei de ajuda` e `Ver solução`. Mostra também as revisões que estão na fila e as próximas. Revisões atrasadas aparecem como "hoje", sem acumular pendências.
- Layout mobile-first a partir de 360 px, com barra inferior no celular e barra lateral estreita a partir de 768 px. Inclui foco visível, alvos de toque de 44 px ou mais, `prefers-reduced-motion`, avisos curtos com "Desfazer" (sem `alert()`) e sincronização entre abas.

## O que é demonstração

- O catálogo tem só os 18 módulos que a especificação lista como visíveis no curso. É uma **lista parcial**.
- As atividades são uma **amostra de exemplo, sem conferência**, de alguns módulos. Os outros módulos aparecem sem atividades.
- Nenhum progresso vem pronto. O botão `Demo` (em Hoje) explica isso e permite apagar todo o progresso local.
- `Carregar exemplos`, na Revisão, cria 3 revisões marcadas como `demo`. Os intervalos são fixos (2 e 7 dias).

## O que falta

- Extrair e conferir todas as páginas do curso para montar o catálogo completo. Basta substituir os dados em `src/data/demo.ts`, mantendo os tipos de `src/data/types.ts`.
- Ordem de estudo própria, pré-requisitos e metas semanais (o modelo de dados já tem os campos).
- Agendamento adaptável de revisões.
- PWA instalável (manifest e service worker).

## Estrutura

```
src/
  data/        tipos e dados de demonstração
  state/       store (useSyncExternalStore + localStorage) e seletores
  components/  shell de navegação, anel, folhas, toasts, primitivas
  pages/       Hoje, Trilha, Módulo, Sessão, Revisão
```
