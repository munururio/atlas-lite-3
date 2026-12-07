# atlas lite.

Planejador de estudos de matemática, com foco em matemática olímpica, e agenda de provas escolares. É um protótipo navegável: não tem backend nem login, e o estado fica no `localStorage` do navegador.

O Atlas Lite vem **vazio de conteúdo**: sem catálogo de aulas e sem banco de problemas. Módulos, atividades e problemas são os que você cadastra no app.

React 19 + TypeScript + Vite + Tailwind CSS 4 + Lucide.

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
npm run typecheck  # TypeScript
npm test           # Vitest, uma vez
npm run test:watch # Vitest em modo contínuo
npm run test:e2e   # Playwright (sobe o build em http://localhost:4173)
npm run test:rules # regras do Firestore no emulador (tests/rules/)
```

O `dist/` funciona em qualquer hospedagem estática, porque usa hash router e caminhos relativos. Ele precisa ser servido por um servidor: abrir o `index.html` direto do disco não funciona.

**APK Android:** o mesmo `dist/` empacotado com o Capacitor roda offline no celular. Os passos estão em [`README-apk.md`](./README-apk.md). A pasta `android/` é gerada na sua máquina (`npx cap add android`) e não vai para o repositório.

## Telas

- **Hoje:** a sessão de estudo do dia (ou a próxima), com tarefas inteiras que você conclui, abre ou adia, sempre com "Desfazer". Os problemas da sessão abrem ali mesmo, com registro em um toque, "Pausar" e "Pedir dica". Ao lado ficam os blocos escolares do dia, as provas próximas e as revisões. A frase do topo muda com a situação do dia (véspera de prova, dia de prova, sessão feita, dia livre) e fica em `src/planner/greeting.ts`.
- **Semana:** os 7 dias com a sessão de matemática, os blocos "Estudar <matéria>", as provas e um interruptor Livre/Indisponível por dia, que refaz o plano. Inclui uma prévia da semana seguinte.
- **Agenda:** calendário mensal de provas escolares de todas as matérias, com criação, edição, exclusão (com "Desfazer") e marcação de prova realizada.
- **Trilha:** módulos por área, com busca sem diferenciar acentos, o caminho de habilidades, o ponto de partida e o banco de problemas. O botão `+` cria um módulo.
- **Módulo e sessão de estudo:** progresso por atividade, estado individual, nota opcional e link para o material, quando você cadastrou um.
- **Progresso** (só leitura): tentativas, dias de treino, tempo estimado por faixa e evolução de cada habilidade. As contas ficam em `src/curriculum/progress.ts`.
- **Revisão:** fila enxuta, um card por vez, com `Refiz sozinho`, `Precisei de ajuda` e `Ver solução`.

O layout é mobile-first a partir de 360 px, com barra inferior no celular e barra lateral a partir de 768 px. Tem foco visível, alvos de toque de 44 px ou mais, `prefers-reduced-motion` e sincronização entre abas.

## Dados

- Nenhum progresso vem pronto. Em Configurações → Seus dados, "Sobre os dados" explica a origem dos dados, e dá para apagar o progresso de matemática sem tocar na agenda de provas.
- O backup baixa o estado num arquivo JSON e o restaura depois de conferido, com uma cópia no aparelho para desfazer.
- Um link geral de material de estudo é opcional: copie `.env.example` para `.env.local` e preencha `VITE_COURSE_HOME_URL` com uma URL https. Ele só aparece quando a atividade e o módulo não têm link próprio.

## Habilidades e caminho

`src/curriculum/` tem 44 habilidades em 6 áreas. Cada uma tem objetivos, pré-requisitos com o motivo e um peso olímpico (1 = complementar). Os testes garantem que todo pré-requisito existe e que não há ciclo.

- **Ponto de partida:** uma resposta por área ("Não estudei", "Sei a teoria", "Sei usar", "Domino"), com refinamento opcional por habilidade.
- **Estágio** de cada habilidade: Aprender → Fixação → Embasamento → Desafios → Dominada. Ele parte da sua declaração e só sobe com evidência posterior. Sem declaração nem evidência, a habilidade fica "Não avaliada".
- **Caminho** (`src/curriculum/roadmap.ts`): puro e determinístico. Mostra o que estudar agora, no próximo mês e depois, com o motivo de cada escolha, e é recalculado a cada declaração ou evidência nova.

## Banco de problemas

Cada problema é uma referência que você cadastra: fonte, link https, as habilidades que treina e as que exige, e a dificuldade de 1 a 5. A validação recusa item inválido com o motivo. O seletor (`src/curriculum/select.ts`) escolhe os problemas da sessão pela faixa de trabalho de cada habilidade.

Cada tentativa vira **evidência por faixa** (`src/curriculum/evidence.ts`): uma faixa é conquistada com 3 problemas diferentes resolvidos sozinho, de 2 tipos ou fontes, em dias separados. "Com dica" e solução lida não contam. Nada é rebaixado: falhas seguidas ou muito tempo sem tentativa deixam a faixa "a revalidar".

## Conferência de resposta por item

Cada item (a, b, c…) de um problema com resposta tem o próprio campo e a própria conferência (`src/curriculum/answerItems.ts`). A comparação é local, sem IA nem serviço externo, e tem três resultados: **Bateu**, **Não bateu** (só quando a resposta foi lida com segurança) e **Conferência manual** (quando o Atlas não sabe comparar, como texto livre ou unidade faltando). Conjuntos são sem ordem, tuplas mantêm a ordem, e percentual só vale em itens de razão ou probabilidade.

## Motor de planejamento

`src/planner/` monta a semana de estudos. Ele é **puro e determinístico**: recebe a data, o caminho, o progresso, as revisões, as provas, os dias indisponíveis e as atividades adiadas, e devolve sempre o mesmo plano para a mesma entrada.

- **Padrão:** 2 sessões de matemática por semana, mais 1 opcional, de até 90 min nominais.
- **Sessão:** revisões vencidas, o problema em andamento, problemas da frente e, só com motivo concreto, a teoria que falta. Nunca completa o tempo com aulas: sem atividade adequada, a sessão fica menor e o plano diz por quê.
- **Escola primeiro** (`src/planner/school.ts`): na véspera e no dia de prova não entra matemática nova. A véspera recebe preparação para cada prova, e dias comuns recebem preparação para a próxima prova dentro da janela. Escola e matemática dividem o tempo de estudo do dia (2h30 por padrão), ajustável na Agenda.
- **Honestidade:** sem o que planejar, o plano volta vazio com o motivo, nunca com uma agenda falsa.

## Calendário escolar (JSON)

As provas oficiais da escola podem ficar em [`src/data/schoolCalendar2026.json`](./src/data/schoolCalendar2026.json), que vem vazio. Depois de editar o arquivo, rode `npm run build` (ou deixe o `npm run dev` aberto).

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

Itens inválidos são ignorados, nunca corrigidos no chute, e a Agenda mostra quantos foram ignorados e por quê. O JSON nunca é copiado para o `localStorage`: localmente (`atlas.exams.v1`) ficam só as provas criadas no app e as suas alterações sobre as do JSON, pelo `id`.

## Estrutura

```
src/
  data/        tipos, áreas e calendário escolar (JSON)
  state/       stores (useSyncExternalStore + localStorage), migrações, backup e sincronização (+ testes)
  curriculum/  habilidades, caminho, seletor, evidência e conferência de respostas (+ testes)
  planner/     motor de planejamento semanal, puro (+ testes)
  components/  shell de navegação, anel, folhas, toasts, primitivas
  pages/       Hoje, Semana, Trilha, Habilidade, Ponto de partida, Módulo, Sessão, Progresso, Revisão, Agenda
scripts/       ícones do PWA e recursos do APK
tests/e2e/     testes de ponta a ponta (Playwright)
tests/rules/   testes das regras do Firestore (emulador)
```
