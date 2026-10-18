# atlas.

Protótipo navegável do Atlas, um planejador acadêmico pessoal especializado em matemática, com as aulas como centro. Ele segue a [`ATLAS_SPEC.md`](./ATLAS_SPEC.md). A v0.2 acrescenta a **agenda de provas escolares** de todas as matérias.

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

Testes:

```bash
npm test           # Vitest, uma vez
npm run test:watch # Vitest em modo contínuo
```

O `dist/` funciona em qualquer hospedagem estática (usa hash router e caminhos relativos). Ele precisa ser servido por um servidor, porque abrir o `index.html` direto do disco não funciona.

## O que está pronto

- **Hoje**: a ação principal vem primeiro — a próxima atividade da trilha com `Começar`/`Continuar` e, logo abaixo, a seguinte ("Depois"). Não é um plano do dia: é a sequência da trilha, a partir do módulo em foco. Em seguida, as duas próximas provas com quantos dias faltam, as revisões e, como apoio visual, o anel 3D com o progresso do módulo. No desktop, a coluna da direita reúne provas, revisões e módulo.
- **Agenda** (v0.2, aberta a partir de Hoje): calendário mensal com pontos nos dias de prova, lista do dia selecionado e lista cronológica das próximas provas. Permite criar, editar, excluir (com "Desfazer") e marcar como realizada. Cada prova tem matéria, data, tipo (trimestral, semestral, simulado, formativa ou outro), dificuldade estimada (leve, normal ou difícil) e observação opcional. Várias provas no mesmo dia ficam separadas.
- **Trilha**: módulos agrupados por área, com busca por código, título ou nome de aula, sem diferenciar acentos. A conclusão só aparece quando há registro real. O botão `+` cria um módulo complementar.
- **Detalhe do módulo**: código e título, origem editável (Curso, complemento proposto ou catálogo do curso), barra de progresso por atividade, filtro por tipo e lista com estado individual. Dá para marcar direto na lista, com opção de desfazer. `Continuar` abre a próxima atividade pendente. Também permite adicionar atividades e excluir módulos criados por você.
- **Sessão de estudo**: abre o curso pelo link mais específico disponível (veja "Links do curso"). Tem os botões `Concluí`, `Ainda não` e `Voltar`, além de uma nota opcional salva automaticamente. Depois de concluir, aparecem `Comparei minha solução com a do professor` e `Revisar daqui a alguns dias`, e o botão `Próxima`.
- **Revisão**: fila enxuta, um card por vez, com `Refiz sozinho`, `Precisei de ajuda` e `Ver solução`. Mostra também as revisões que estão na fila e as próximas. Revisões atrasadas aparecem como "hoje", sem acumular pendências.
- Layout mobile-first a partir de 360 px, com barra inferior no celular e barra lateral estreita a partir de 768 px. Inclui foco visível, alvos de toque de 44 px ou mais, `prefers-reduced-motion`, avisos curtos com "Desfazer" (sem `alert()`) e sincronização entre abas.

## O que é demonstração

- O catálogo tem só os 18 módulos que a especificação lista como visíveis no curso. É uma **lista parcial**.
- As atividades são uma **amostra de exemplo, sem conferência**, de alguns módulos. Os outros módulos aparecem sem atividades.
- Nenhum progresso vem pronto. O botão `Demo` (em Hoje) explica isso e permite apagar o progresso de matemática. As provas da agenda não são apagadas.
- A agenda **não tem dados de demonstração**: o `schoolCalendar2026.json` vem vazio até ser preenchido com o calendário oficial da escola.
- `Carregar exemplos`, na Revisão, cria 3 revisões marcadas como `demo`. Os intervalos são fixos (2 e 7 dias).


## Calendário escolar (JSON)

As provas oficiais ficam em [`src/data/schoolCalendar2026.json`](./src/data/schoolCalendar2026.json). A conversão do PDF da escola para JSON é feita fora do app, à mão ou com um assistente. Depois de editar o arquivo, rode `npm run build` (ou deixe o `npm run dev` aberto).

```json
{
  "version": 1,
  "exams": [
    { "id": "2026-t3-fisica", "subject": "Física", "date": "2026-11-10", "type": "trimestral" },
    { "id": "2026-t3-quimica", "subject": "Química", "date": "2026-11-10", "type": "trimestral", "difficulty": "dificil", "notes": "cap. 5 e 6" }
  ]
}
```

(Exemplo de formato, não são provas reais.)

| Campo | Obrigatório | Valores |
| --- | --- | --- |
| `id` | sim | texto único e **fixo**. Não mude o id de uma prova que já existe, e não use o prefixo `local-` |
| `subject` | sim | nome da matéria |
| `date` | sim | `AAAA-MM-DD` |
| `type` | sim | `trimestral`, `semestral`, `simulado`, `formativa` ou `outro` |
| `difficulty` | não | `leve`, `normal` (padrão) ou `dificil` |
| `notes` | não | observação |

Itens inválidos são ignorados, nunca corrigidos no chute. A Agenda mostra quantos foram ignorados e por quê.

**Como o JSON se combina com o que é seu:**

- O JSON nunca é copiado para o `localStorage`. Ele é lido a cada abertura, então atualizá-lo não cria duplicatas.
- Localmente (`atlas.exams.v1`) ficam só as provas criadas no app e as suas alterações sobre provas do JSON, pelo `id`: campos editados, "realizada" e "excluída".
- Campo que você não editou segue o JSON atualizado. Campo que você editou mantém o seu valor.
- Prova que você excluiu não volta. Prova que sai do JSON some, a não ser que você a tenha alterado ou marcado: nesse caso continua visível.
- Uma prova criada à mão que depois aparece no JSON com a mesma data, matéria e tipo vira uma só, levando "realizada", dificuldade e observação.
- O progresso de matemática (`atlas.state.v1`) não é tocado pela agenda.

## O que falta

- Extrair e conferir todas as páginas do curso para montar o catálogo completo. Basta substituir os dados em `src/data/demo.ts`, mantendo os tipos de `src/data/types.ts`.
- Ordem de estudo própria, pré-requisitos e metas semanais (o modelo de dados já tem os campos).
- Agendamento adaptável de revisões.
- PWA instalável (manifest e service worker).
- Distribuição automática de estudos considerando as provas (planejada para a v0.4).
- Interface para importar o JSON do calendário (por enquanto, basta atualizar o arquivo no código).

## Estrutura

```
src/
  data/        tipos, dados de demonstração e calendário escolar (JSON)
  state/       stores (useSyncExternalStore + localStorage), seletores e lógica da agenda (+ testes)
  components/  shell de navegação, anel, folhas, toasts, primitivas
  pages/       Hoje, Trilha, Módulo, Sessão, Revisão, Agenda
```
