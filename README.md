# atlas lite.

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

**APK Android:** o mesmo `dist/` empacotado com o Capacitor roda offline no celular. Os passos estão em [`README-apk.md`](./README-apk.md). A pasta `android/` é gerada na sua máquina (`npx cap add android`) e não vai para o repositório.

## O que está pronto

- **Hoje** (v0.4): o card principal é a **sessão do plano**, a de hoje ou a próxima:
  - tarefas com tipo (aula, exemplo, exercício, lista, revisão) e carga nominal;
  - concluir (círculo), abrir (linha) e adiar para a próxima sessão, sempre com "Desfazer";
  - terminar a sessão não traz tarefa nova;
  - **tempo olímpico (PR-P4):** os problemas da sessão abrem ali mesmo, com o link da prova, o registro em 1 toque, "Pausar" (o problema continua na próxima sessão) e "Pedir dica". Os botões "mais fácil", "mais difícil" e "outro" trocam o problema só naquela escolha, e "Só problemas hoje" tira o curso da sessão do dia.

  Os blocos escolares do dia aparecem à parte ("Escola hoje"). Sem sessão possível, o card diz o motivo e oferece "Ajustar a semana". Ao lado: provas, revisões e o anel 3D do módulo.

  **A frase do topo (v0.11)** muda com a situação do dia: véspera de prova (cada matéria tem a sua reclamação de estimação: "Véspera de Português. Crase, por que você existe?"), várias provas amanhã, dia de prova, sessão de matemática, sessão feita, dia só de escola ou dia livre. Ela fica a mesma enquanto o app está aberto e troca na próxima visita. As frases ficam em `src/planner/greeting.ts`, e matéria sem frase própria usa uma genérica com o nome dela.
- **Semana** (alternância "Hoje | Semana"): os 7 dias com a sessão de matemática (obrigatória ou opcional), os blocos "Estudar <matéria>", as provas, o que já foi feito e um interruptor **Livre/Indisponível** por dia, que refaz o plano. Inclui uma prévia da semana seguinte, que supõe feito o que está planejado nesta.
- **Agenda** (v0.2, aberta a partir de Hoje): calendário mensal com pontos nos dias de prova, lista do dia selecionado e lista cronológica das próximas provas. Permite criar, editar, excluir (com "Desfazer") e marcar como realizada. Cada prova tem matéria, data, tipo (trimestral, semestral, simulado, formativa ou outro), dificuldade estimada (leve, normal ou difícil) e observação opcional. Várias provas no mesmo dia ficam separadas.
- **Trilha**: módulos agrupados por área, com busca por código, título ou nome de aula, sem diferenciar acentos. A conclusão só aparece quando há registro real. O botão `+` cria um módulo complementar.
- **Detalhe do módulo**: código e título, origem editável (Curso, complemento proposto ou catálogo do curso), barra de progresso por atividade, filtro por tipo e lista com estado individual. Dá para marcar direto na lista, com opção de desfazer. `Continuar` abre a próxima atividade pendente. Também permite adicionar atividades e excluir módulos criados por você.
- **Sessão de estudo**: abre o curso pelo link mais específico disponível (veja "Links do curso"). Tem os botões `Concluí`, `Ainda não` e `Voltar`, além de uma nota opcional salva automaticamente. Depois de concluir, aparecem `Comparei minha solução com a do professor` e `Revisar daqui a alguns dias`, e o botão `Próxima`.
- **Progresso** (botão no topo do Hoje, só leitura): o que você registrou nos desafios. Mostra o total de tentativas e a semana diante da anterior, os problemas inéditos resolvidos sozinho, os dias de treino, as tentativas por dia (calendário de 12 semanas) e por semana (pelo resultado), o tempo por faixa, as conquistas por faixa com a data e a evolução de cada habilidade (as cinco faixas e as tentativas por semana). O tempo é **estimado** pela classificação do problema, porque o Atlas ainda não cronometra. As contas ficam em `src/curriculum/progress.ts`, puras, sobre as tentativas e a evidência por faixa que já existem.
- **Revisão**: fila enxuta, um card por vez, com `Refiz sozinho`, `Precisei de ajuda` e `Ver solução`. Mostra também as revisões que estão na fila e as próximas. Revisões atrasadas aparecem como "hoje", sem acumular pendências.
- Layout mobile-first a partir de 360 px, com barra inferior no celular e barra lateral estreita a partir de 768 px. Inclui foco visível, alvos de toque de 44 px ou mais, `prefers-reduced-motion`, avisos curtos com "Desfazer" (sem `alert()`) e sincronização entre abas.

## O que é demonstração

- O catálogo de matemática **não é mais demonstração** (v0.3): vem do material do curso. Veja "Catálogo de matemática".
- Nenhum progresso vem pronto. O selo `Dados` (em Hoje) explica a origem dos dados e permite apagar o progresso de matemática. As provas da agenda não são apagadas.
- A agenda **não tem dados de demonstração**: o `schoolCalendar2026.json` vem vazio até ser preenchido com o calendário oficial da escola.
- `Carregar exemplos`, na Revisão, cria 3 revisões marcadas como `demo`. Os intervalos são fixos (2 e 7 dias).

## Conferência de resposta por item

No Banco e em Hoje, cada item (a, b, c…) de uma questão com resposta tem o próprio campo e a própria conferência (`src/curriculum/answerItems.ts`). A comparação é local, sem IA nem serviço externo, e tem três resultados: **Bateu**, **Não bateu** (só quando a resposta foi lida com segurança) e **Conferência manual** (quando o Atlas não sabe comparar, como expressões, texto livre ou unidade faltando). Conjuntos são sem ordem (`8 ou 16` = `16, 8`), tuplas mantêm a ordem, subconjunto e superset não batem. "Minha resposta equivale à oficial" é uma marcação local para falso negativo e não grava nada. Itens de demonstração só mostram a solução. A solução abre como conferência (sem contar como ajuda) quando todos os itens com resposta foram preenchidos com entrada válida, mesmo errada. Percentual só vale em itens de razão ou probabilidade.


## Motor de planejamento (v0.4 → v0.9)

`src/planner/` contém o motor que monta a semana de estudos. Ele é **puro e determinístico**: recebe a data de hoje, a fila pedagógica, o progresso, as revisões, as provas, os dias indisponíveis e as atividades adiadas, e devolve sempre o mesmo plano para a mesma entrada. Não lê relógio, armazenamento nem tela. O adaptador `plannerInputFrom` converte o estado do app, e `compose.ts` transforma o roadmap na fila.

**Configuração inicial** (`DEFAULT_PREFERENCES`, do PLANEJADOR):
- 2 sessões de matemática por semana, mais 1 opcional;
- até 90 min nominais por sessão;
- dias preferidos de quarta a sábado, como preferência, não regra.

**De onde vêm as tarefas:** do caminho de habilidades, não da ordem do curso (v0.9), e, desde o PR-P4, do **seletor de problemas** (`src/curriculum/select.ts`, plano D7 a D10):
- **problemas:** de cada habilidade do caminho com a teoria conhecida, na **faixa de trabalho** dela (a primeira acima da maior conquistada ou declarada). Concluir o curso não é requisito para nenhum problema;
- **Curso, só com motivo concreto:**
  - a teoria que falta (um trecho de até ~45 min e a Fixação desse trecho);
  - Fixação e Embasamento sugeridos enquanto Aquecimento não está conquistado nem declarado;
  - a aula e uma Fixação depois de você marcar "faltou teoria" num problema, antes do próximo problema da habilidade.

  Quem já tem Aquecimento declarado ou conquistado não recebe prática do curso na sessão: ela fica opcional, na página da habilidade.

**Como uma sessão é composta** (só atividades inteiras):
1. Revisões vencidas, até 30 min.
2. O problema em andamento (pausado antes).
3. Problemas da frente, até o **tempo olímpico**: um mínimo de 50 dos 90 min, não um teto. Cada habilidade recebe um problema longo ou dois curtos, em rodízio.
4. O curso que tem motivo, no que resta. Até 2 habilidades, no máximo um bloco de teoria nova.
5. Se ainda sobra tempo, mais problemas. Sem motivo para o curso, ou com "Só problemas hoje", a sessão inteira é de problemas.

O que você fez hoje entra na sessão como feito e consome o tempo dela, então terminar rápido não traz tarefa nova. Nenhum problema se repete entre as sessões da semana. A manutenção (plano D6) entra no PR-P5.

Mais regras:
- **Uma habilidade que depende de outra** só entra depois de o bloco dela ser planejado numa sessão anterior.
- **Nunca completa o tempo com aulas.** Sem atividade adequada, a sessão fica menor e o plano diz isso. O curso nunca completa carga horária.
- **A forma da sessão de hoje não muda** porque você concluiu algo hoje. O caminho usa o que estava feito até ontem; o novo estágio vale a partir de amanhã. A página da habilidade já mostra o estágio novo.

**O que falta vira aviso, não substituto:**
- **sem problema na faixa de trabalho:** o plano diz o motivo do seletor (falta problema no banco, pré-requisito ou tudo resolvido) e não põe nada no lugar, nem prática do curso (Cenário F);
- **habilidade sem material do curso:** o treino dela depende do banco olímpico;
- **nada pendente no passo:** revise pela Revisão ou ajuste a avaliação.

**Semanas:**
- sessões já feitas na semana contam para a meta;
- sessão perdida não vira dívida, porque o plano é recalculado do progresso real;
- sem dias livres, ou com menos dias do que a meta, o plano diz isso em `limitations`.

**Escola primeiro (v0.5, `src/planner/school.ts`):**
- **bloqueio, não preferência:** na véspera de qualquer prova e no dia da prova não entra matemática nova. Se você já estudou matemática nesse dia, o que fez fica registrado, e nada novo entra;
- **véspera:** uma preparação para **cada** prova do dia seguinte (leve 30, normal 45, difícil 60 min). Se não couber na disponibilidade do dia, cada uma diminui e o plano avisa;
- **preparação diária:** em dias comuns, 30 min para a próxima avaliação que estiver dentro da janela (7 dias antes, por padrão). Com várias provas perto, vai para a que tem mais preparação faltando por dia que resta. Isso junta urgência, dificuldade (cada uma pede um número de preparações: leve 2, normal 3, difícil 5) e o que você já fez;
- **sem repetição:** a preparação marcada como feita fica no dia, sem outra automática;
- **disponibilidade geral:** escola e matemática cabem no tempo de estudo do dia (2h30 por padrão). Se não couber, a sessão de matemática diminui, ou o dia fica sem ela, e o plano diz isso;
- **semana de provas:** a meta de matemática diminui naquela semana, sem dívida;
- a sessão opcional é suspensa em semanas pesadas;
- os blocos são genéricos ("Estudar Química"), sem conteúdo inventado. Tempo por dia, janela e disponibilidade se ajustam na aba Agenda (chave `atlas.settings.v1`, que "Apagar progresso de matemática" não apaga). As preparações feitas ficam com a agenda (`atlas.exams.v1`).

**Honestidade:** se não houver o que planejar (caminho sem atividade, tudo adiado ou sem dias), o plano volta vazio com o motivo, nunca com uma agenda falsa. Os tempos vêm marcados como estimativa quando não foram conferidos.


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

## Habilidades e ponto de partida (v0.6)

`src/curriculum/` tem o currículo do Atlas: 44 habilidades em 6 áreas. Cada uma tem objetivos, por que importa para problemas olímpicos, pré-requisitos com o motivo e peso olímpico (1 = complementar/escolar). O vínculo com as aulas do curso usa os títulos exatos do curso. Os testes garantem que:
- todo pré-requisito existe e não há ciclo;
- todo título de aula citado existe;
- nenhuma aula do curso fica sem habilidade.

**Ponto de partida** (aba Trilha → Habilidades, ou o atalho em Hoje):
- uma resposta por área ("Não estudei", "Sei a teoria", "Sei usar", "Domino") e refinamento opcional por habilidade;
- "tenho dificuldade" e "quero aprofundar" por área ou habilidade;
- módulos do curso já feitos, marcados de uma vez;
- a preferência de continuar com os exercícios do curso mesmo sabendo a teoria.

**Estágio** de cada habilidade: Aprender → Fixação (nível 1) → Embasamento (nível 2) → Desafios (nível 3) → Dominada.
- Ele parte da sua declaração e só sobe com evidência posterior a ela: aulas assistidas, Fixação ou Embasamento concluídos.
- Sem declaração nem evidência, a habilidade fica "Não avaliada": o Atlas não supõe.
- A tela de cada habilidade mostra separados o conhecimento declarado, as aulas assistidas, a prática feita e o domínio demonstrado.

## Banco olímpico (v0.8 → v0.10)

Desafios de olimpíada (nível 3), independentes do curso (`src/curriculum/olympic.ts`, aba Trilha → Banco olímpico, ou a página de cada habilidade).

**Cada problema é uma referência:** prova, ano, nível, fase, questão e o link https da prova oficial. O enunciado não é copiado. Cada problema tem também:
- as habilidades que treina e as que exige além delas (os pré-requisitos reais);
- a dificuldade de 1 a 5 dentro do nível olímpico, que dá a progressão;
- técnicas, quando conhecidas.

**Duas origens:**
- **seleção do Atlas** (`src/data/olympicBank.json`): só entra problema com o link conferido (`verifiedAt`). Item inválido é recusado com o motivo. **Desde a v0.10: 45 questões de olimpíadas** (2019, 2022 e 2023; Nível 3, e alguns do Nível 2 como porta de entrada). Os links são os que o site oficial publica em [site oficial](https://example.org/prova), conferidos em 18/10/2026, e cada questão foi classificada pela solução oficial. O arquivo guarda só a referência e os links; na tela, a seleção vem agrupada por habilidade, com a combinatória primeiro;
- **os seus:** você cadastra fonte, link e habilidades; a validação é a mesma.

**Recomendação:**
- **na sessão (Hoje e Semana):** quem escolhe é o seletor, pela faixa de trabalho, com variedade de tipo e fonte. Problema que você cadastrou não tem faixa, então não entra na sessão: fica no Banco e na página da habilidade, para tentar quando quiser;
- **na página da habilidade** (regra antiga, até o roadmap do PR-P6): um desafio só aparece quando todas as habilidades que ele usa estão em Desafios ou Dominada; o mais fácil não resolvido vem primeiro, e o que você resolveu sozinho sai da frente;
- sem desafio adequado, a habilidade diz por quê: nenhum cadastrado, pré-requisito faltando ou todos resolvidos (Cenário F). Ela não completa com aulas.

**Tentativas:** cada resultado fica no histórico e vira **evidência por faixa** (`src/curriculum/evidence.ts`, plano D1, D3, D4 e D6):
- uma faixa é **conquistada** com 3 problemas diferentes e inéditos resolvidos sozinho, de 2 tipos ou fontes, em dias separados por 7 ou mais, com pelo menos 2/3 das últimas 6 tentativas em "sozinho" ou "achei o caminho". Uma falha não bloqueia;
- "com dica", solução lida e revanche nunca contam para conquistar; só a **habilidade principal** do problema conquista (as auxiliares recebem evidência de uso);
- a autoavaliação marca faixas como **declaradas**, não conquistadas: "Sei usar" começa em Sólido e "Domino" começa em Forte;
- nada é rebaixado: 2 falhas seguidas, ou mais de 120 dias sem tentativa, deixam a faixa mais alta **a revalidar**, até 2 sucessos sem ajuda;
- as regras antigas "2 resolvidos → Dominada" e "2 sem resolver → Embasamento" acabaram. Quem tinha sido dominada por elas fica com o selo "Dominada (regra antiga), a revalidar";
- depois de uma tentativa, aparece o link da **solução oficial**, para conferir (antes, não).

## Classificação pedagógica (v0.8)

Cada atividade tem campos separados (`src/curriculum/activities.ts`):
- **tipo:** aula, exemplo, fixação, embasamento, resumo ou desafio;
- **origem:** Curso, banco do Atlas ou criada por você;
- **nível de prática:** 1 Fixação (fácil), 2 Embasamento (médio), 3 desafio olímpico;
- **dificuldade:** dentro do nível, quando conhecida;
- **habilidades treinadas.**

Os níveis são a classificação padrão, não uma afirmação de que todas as questões têm a mesma dificuldade. O que você cria não recebe nível padrão.

**"Como foi?"** Ao concluir uma Fixação ou um Embasamento, você conta como foi (Fui bem / Em parte / Difícil). O resultado entra como evidência, em ordem cronológica e só depois da última declaração:
- duas Fixações indo bem levam ao Embasamento;
- Fixação difícil volta à teoria;
- Embasamento bem leva aos desafios;
- Embasamento difícil volta à Fixação;
- "em parte" não muda nada.

**Praticar no curso:** cada habilidade lista os exercícios do curso ainda não feitos, mesmo quando você já domina o assunto. Quem já sabe a teoria vê o Embasamento primeiro. As listas continuam sendo feitas na plataforma: o Atlas guarda só a referência e o seu resultado.

## Caminho (roadmap, v0.7)

`src/curriculum/roadmap.ts` monta o caminho de habilidades, puro e determinístico. A aba Trilha → **Caminho** mostra:
- **Agora**: até 3 habilidades, cada uma com o passo, o porquê e os objetivos, e o que ela libera;
- **No próximo mês** e **Depois**: as etapas seguintes, com semanas estimadas;
- **Prontas para desafios**.

Como o caminho é montado:
- **Caminho olímpico:** habilidades de peso 2 e 3, mais as complementares em que você marcou "quero aprofundar".
- **Quando uma habilidade entra:** quando os pré-requisitos dela já são conhecidos, de verdade ou nas etapas anteriores.
- **Ordem, com o motivo visível:** o que você já começou, dificuldade marcada, vontade de aprofundar, prioridade em combinatória, quantas habilidades ela libera, relevância olímpica e quão perto está dos desafios.
- **Variedade:** no máximo 2 habilidades da mesma área por etapa, quando há alternativa.
- **Semanas:** estimadas pelos tempos nominais do material do curso, a partir do estágio atual. Nunca são as datas antigas do curso.
- O caminho é recalculado a cada declaração ou evidência nova.

## Direção pedagógica

O Atlas é um treinador de matemática olímpica, e o curso é uma fonte de aulas e exercícios. A arquitetura que organiza o estudo por habilidades, e não pela ordem do curso, está em arquitetura pedagógica. Lá também estão a análise dos PRs, o plano de entregas e os cenários de aceitação.

## O que falta

- Conferir durações reais e listas além do Embasamento, quando disponíveis (o curso não traz).
- Ordem de estudo própria, pré-requisitos e metas semanais (o modelo de dados já tem os campos).
- Agendamento adaptável de revisões.
- PWA instalável (manifest e service worker).
- Ajustar o motor pelo desempenho e pelo tempo real (fase 4 do PLANEJADOR).
- Interface para importar o JSON do calendário (por enquanto, basta atualizar o arquivo no código).

## Estrutura

```
scripts/       extração do material do curso
src/
  data/        tipos, catálogo do curso (catalogo.json + courseCatalog.ts) e calendário escolar (JSON)
  state/       stores (useSyncExternalStore + localStorage), seletores, migrações e lógica da agenda (+ testes)
  curriculum/  habilidades do Atlas, material do curso por habilidade e estágio de cada uma (+ testes)
  planner/     motor de planejamento semanal, puro (+ testes)
  components/  shell de navegação, anel, folhas, toasts, primitivas
  pages/       Hoje, Semana, Trilha, Habilidade, Ponto de partida, Módulo, Sessão, Progresso, Revisão, Agenda
roteiros e2e antigos  roteiros e2e antigos (Playwright), a portar para o CI
```
