# Atlas no Android (APK)

O APK empacota o build local (`dist/`) dentro do app com o [Capacitor](https://capacitorjs.com/). Ele roda **offline** no celular, sem a Vercel e sem login. O código do app é o mesmo da versão web: o Capacitor só entra no build do APK e não vai para o bundle (`dist/`).

A pasta `android/` **não fica no repositório** (está no `.gitignore`). Ela é gerada na sua máquina na primeira vez (passo 3) e fica lá.

## 1. Instalar (uma vez, no Windows)

- **Node.js 22 ou mais novo** (LTS): <https://nodejs.org/>
- **Git**: <https://git-scm.com/download/win>
- **Android Studio** (a versão estável mais recente): <https://developer.android.com/studio>. Na primeira abertura, siga o assistente com as opções padrão: ele instala o Android SDK. O Android Studio já traz o JDK de que o Gradle precisa, então não é preciso instalar Java à parte.

> Sem Android Studio: dá para usar o JDK 21 com o Android SDK pelo `cmdline-tools` (`sdkmanager "platforms;android-36" "build-tools;36.0.0" "platform-tools"`) e gerar o APK no PowerShell, a partir da raiz do repositório, com `.\android\gradlew.bat -p android assembleDebug`. O `-p android` é necessário: o Gradle procura o projeto na pasta atual, e o projeto Android fica em `android/`. O caminho pelo Android Studio é mais simples.

## 2. Preparar o projeto

No PowerShell, dentro da pasta do repositório:

```bash
git pull
```

```bash
npm install
```

```bash
npm run build
```

## 3. Criar a pasta android/ (só na primeira vez)

```bash
npx cap add android
```

Se um dia você apagar a pasta `android/`, rode este comando de novo.

## 4. Copiar o app para o projeto Android (sempre que o Atlas mudar)

```bash
npm run apk:sync
```

Isso é o mesmo que `npm run build`, depois `npx cap sync android` e por fim `npm run apk:assets` (o ícone e o splash, abaixo).

### Ícone e splash (o mascote)

O `npm run apk:assets` desenha o ícone do launcher e o splash de abertura com o mascote da home (o planeta laranja com rostinho e anel lilás, de `scripts/pwa/mascote.mjs`) e grava em `android/app/src/main/res/`:

- **Ícone:** o adaptive (mascote na frente, noite índigo atrás), o temático do Android 13+ (silhueta do planeta com o anel, de uma cor só, que segue as cores do tema) e os legados quadrado e redondo, em todas as densidades (`mipmap-mdpi` até `mipmap-xxxhdpi`).
- **Splash:** a tela inteira na noite índigo (`#17142a`) com o mascote no centro, igual em todas as versões, do Android 7 ao 16. O tema de abertura em `values/styles.xml` passa a apontar para a cor e para o ícone `splash_icon` (288 dp, com o desenho dentro do círculo central de 192 dp, que é o que o Android mostra).
  - No **Android 12+**, quem desenha é o próprio sistema.
  - No **Android 7 a 11**, quem desenha é a biblioteca de compatibilidade do AndroidX (`core-splashscreen`), com a mesma cor, o mesmo ícone e o mesmo recorte de 192 dp. O mascote sai no mesmo tamanho e no mesmo lugar. Para isso, o `apk:assets` tira do tema de abertura o `android:background` que o template do Capacitor traz. Esse item poria a imagem `splash.png` esticada por cima, no lugar do mascote centrado.
  - **Diferença que sobra:** no Android 7 a 11, o recorte de 192 dp não é um recorte de verdade. É um anel pintado na cor do fundo por cima das bordas do ícone. Como o desenho fica todo dentro do círculo (até 90 dp do centro, contra 96 dp) e o anel tem a mesma cor do fundo, o resultado na tela é igual. Em qualquer versão, quem decide quando mostrar a tela de abertura é o sistema. Por exemplo, ela não aparece quando você volta para o app que ficou aberto em segundo plano.
  - Também é gravada uma imagem cheia `splash.png` (retrato e paisagem, com o mascote no mesmo tamanho), no lugar da do template, que tem o logo do Capacitor. O plugin `@capacitor/splash-screen` só a usa num caminho de reserva, se a API de splash do AndroidX falhar. Na abertura normal ela não aparece.

Como o `apk:sync` já roda no fim, você normalmente não precisa chamá-lo à parte. Rode sozinho se recriar a pasta `android/` ou se só quiser atualizar o ícone:

```bash
npm run apk:assets
```

Ele pode rodar quantas vezes quiser: sobrescreve os mesmos arquivos e não repete o ajuste do `styles.xml`. Se a pasta `android/` ainda não existir, ele avisa e para: rode o passo 3 antes.

Ao abrir o app, o splash fica 0,4 s na tela e some num fade de 0,25 s, sem spinner. Isso é configurado em `capacitor.config.ts` (`plugins.SplashScreen`), pelo plugin `@capacitor/splash-screen`, que o `npx cap sync` instala no projeto Android sozinho. O `androidScaleType` de lá só vale para a imagem de reserva `splash.png`.

> Depois de instalar por cima, o launcher pode continuar mostrando o ícone antigo por um tempo (cache do launcher). Reiniciar o celular resolve.

## 5. Abrir no Android Studio

```bash
npm run apk:open
```

Se o comando não achar o Android Studio, abra-o e use **File > Open** na pasta `android` do repositório. Outra opção é definir a variável `CAPACITOR_ANDROID_STUDIO_PATH` com o caminho do `studio64.exe`. Na primeira vez, espere o **Gradle Sync** terminar (barra de progresso no rodapé). Se ele pedir para instalar um SDK ou um componente que falta, aceite.

## 6. Gerar o APK

**APK de teste (rápido):** use **Build > Build App Bundle(s) / APK(s) > Build APK(s)**. Em versões mais novas, o caminho é **Build > Generate App Bundles or APKs > Generate APKs**. O arquivo sai em `android\app\build\outputs\apk\debug\app-debug.apk`.

**APK para usar no dia a dia (assinado com a sua chave):** use **Build > Generate Signed App Bundle or APK > APK**.

- Na primeira vez, clique em **Create new...** para criar a keystore:
  - Salve o arquivo **fora do repositório**, por exemplo em `C:\Users\<você>\keystores\atlas.jks`. O `.gitignore` também ignora `*.jks` e `*.keystore`, como segunda proteção.
  - A senha é **sua**. Guarde-a num gerenciador de senhas. Ela **nunca** vai para o repositório nem para o chat.
  - Faça **backup** do `.jks`. Sem ele, você não consegue atualizar o app instalado. Seria preciso desinstalar, e desinstalar **apaga os dados do Atlas no celular**.
- Escolha a variante **release**. O APK sai em `android\app\release\app-release.apk`.

> O APK de teste é assinado com uma chave de depuração daquela máquina. Para trocar dele pelo APK assinado (ou vice-versa), é preciso desinstalar, o que apaga os dados. Se for usar no dia a dia, comece direto pelo APK assinado.

## 7. Instalar no celular

- **Pelo arquivo:** passe o `.apk` para o celular (cabo USB, Drive etc.) e toque nele. O Android pede para permitir "instalar apps desconhecidos" para o app que abriu o arquivo (Arquivos, Drive…). Permita só para esse app.
- **Pelo cabo, direto do Android Studio:** ative as *Opções do desenvolvedor* e a *Depuração USB* no celular, conecte o cabo e clique em ▶ (Run).

## Atualizar o app depois

1. `git pull`, `npm install` e `npm run apk:sync`.
2. Gere o APK assinado de novo, **com a mesma keystore**.
3. Instale por cima. Os dados ficam.

Opcional: aumente `versionCode` e `versionName` em `android\app\build.gradle` para o Android mostrar a versão nova.

## O Atlas pelo navegador (PWA)

A versão web também pode ser instalada como app, sem APK. No Chrome ou no Edge, abra o Atlas e use **Instalar app** (no celular, menu ⋮ > **Adicionar à tela inicial** ou **Instalar app**). Para atualizar, não é preciso fazer nada: o app instalado abre sempre a versão publicada do site.

### Transição para quem já instalou

A partir desta versão, o `manifest.webmanifest` não tem mais o campo `"id"`. Cada endereço onde o Atlas é publicado (`/`, `/a/`, `/b/`…) passa a ser um app próprio, com o id tirado do seu `start_url`. Antes, todos tinham o id `/atlas`.

Por isso, o navegador trata o app instalado antes desta versão (id `/atlas`) como um app **diferente** do atual. Se você instalar de novo, ficam **duas entradas** do Atlas no celular ou no computador. Quem já tinha instalado o Atlas pelo navegador deve:

1. **Desinstalar o app antigo** do Atlas. Tem que ser **Desinstalar**, que é o caminho garantido.
   - **No celular:** segure o ícone e escolha **Desinstalar**. Em alguns launchers, **Remover** tira só o ícone da tela inicial, e o app antigo continua instalado. Se o launcher só oferecer **Remover**, vá em **Configurações > Apps > Mostrar todos os apps > Atlas > Desinstalar**.
   - **No computador:** abra o app e use o menu ⋮ > **Desinstalar**.
   - Se aparecer a opção de apagar também os dados do site, **deixe desmarcada**. O progresso fica guardado no site (armazenamento local, IndexedDB e cookies), não no app instalado, e assim é preservado.
2. **Instalar de novo**, como acima.

Isso só precisa ser feito uma vez. O APK não é afetado: ele não usa o manifest do PWA.

## Bom saber

- Os dados do Atlas no APK ficam no armazenamento do próprio app, separados da versão web. **Não há sincronização** entre os dois.
- Desinstalar o app apaga os dados dele.
- Os scripts `apk:*` e o `capacitor.config.ts` são as únicas peças do Capacitor no repositório, junto com o plugin `@capacitor/splash-screen`.
- O desenho do ícone fica em `scripts/pwa/mascote.mjs`: são as formas do mascote da home (`src/assets/mascote.svg`) sem braços, lápis e brilhinhos, com o anel um pouco mais justo para o planeta ficar grande no ícone. O `npm run pwa:icons` gera, sem dependências, os ícones do PWA (`public/icons/`), o `public/favicon.svg` e as artes-mestre em `assets/` (`icon-only`, `icon-foreground`, `icon-background` e `splash`, no formato do `@capacitor/assets`). Rode de novo só se o desenho ou as cores mudarem, e depois o `npm run apk:assets` para levar ao Android.

## O que falta pra ficar nativo de verdade (próximos PRs)

O APK abre, funciona offline e já tem o ícone e o splash com o mascote. Ainda faltam:

- **Barras do sistema:** falta a cor da barra de status e da barra de navegação. O Android 15+ força o modo de borda a borda, então é preciso conferir no aparelho as margens seguras (`safe-area`).
- **Transições nativas:** falta animar a troca de telas (View Transitions na WebView) e dar resposta tátil (`@capacitor/haptics`) nas ações principais.
- **Botão voltar do Android:** hoje ele segue o histórico da WebView e fecha o app na raiz. Falta tratá-lo com o `@capacitor/app` (fechar painéis e folhas antes de voltar de tela).
- **Links externos** (Curso, provas): por padrão abrem no navegador do sistema. Falta conferir no aparelho e decidir se vale abrir numa aba interna (`@capacitor/browser`).
- **Teclado:** falta conferir o comportamento do `interactive-widget=resizes-visual` na WebView do Android.
- **Backup dos dados:** falta exportar e importar o progresso, já que desinstalar apaga tudo.
- ~~**Service worker**~~: feito (veja "Offline na versão web" abaixo).

## Offline na versão web (service worker)

A versão web (Vercel) abre sem rede depois da primeira visita. Quem faz isso é um service worker escrito à mão, sem dependências: o molde fica em `scripts/pwa/sw.template.js` e o plugin `scripts/pwa/sw-plugin.ts` gera o `dist/sw.js` no `npm run build`. O registro fica em `src/lib/serviceWorker.ts`.

**No APK nada muda:** o app detecta o Capacitor (`window.Capacitor.isNativePlatform()`) e não registra service worker nem consulta a API. Lá os arquivos já estão dentro do app, e um `index.html` servido de cache atrapalharia o script que o Capacitor injeta nele.

### O que fica offline

- **App shell inteiro, baixado na primeira visita:** `index.html`, todo o JS (inclusive as telas carregadas sob demanda e os bancos de questões), o CSS, as fontes `woff2` (Sora e KaTeX), os ícones, o `favicon.svg` e o `manifest.webmanifest`. São ~2 MB, num cache com o nome da pasta e da versão: `atlas-shell:<pasta>:<hash>` (por exemplo, `atlas-shell:/:3f2a…`).
- **Figuras do banco** (`figuras/`, ~10 MB): ficam fora do pré-cache. Cada figura é guardada quando aparece na tela e depois abre sem rede.
- **Dados:** continuam no `localStorage`, como antes. O service worker não toca em dados. Pedidos para outros domínios (Firestore, links do curso, provas) e qualquer pedido que não seja GET passam direto pela rede, sem cache.

### Estratégia

- **Documento** (abrir ou recarregar o app): primeiro a rede, com prazo de 3 s. Online, você sempre recebe o `index.html` publicado mais recente, e o login da Vercel continua valendo. Sem rede (ou com rede travada), o service worker serve o `index.html` do cache. Depois de cada abertura online, o service worker confere o pré-cache e baixa de novo o que faltar (por exemplo, se o cache foi apagado à mão).
- **Arquivos de `assets/`:** cache primeiro. O nome deles tem hash e o conteúdo nunca muda, então qualquer versão guardada desta pasta serve.
- **Ícones, manifest e `index.html`:** cache primeiro, só do cache da versão ativa, com atualização em segundo plano. O `index.html` só é gravado se tiver a marca da versão ativa: um pedido comum que traga o documento de um deploy novo não entra no cache da versão atual.
- **Figuras:** cache primeiro, com atualização em segundo plano. Se a versão ativa ainda não tem a figura, vale a da versão retida mais nova que a tenha. Assim, uma figura vista online abre offline mesmo depois de uma atualização. Quando ela é servida offline a partir de uma versão anterior, a cópia passa para o cache da versão ativa e sobrevive à próxima limpeza. Essa cópia só é gravada se o cache ativo ainda não tiver a figura: uma resposta da rede gravada por outra requisição sempre vence.
- **Só o que é do tipo certo vai para o cache:** JS tem que chegar como JavaScript, CSS como CSS, e assim por diante. O tipo é comparado exatamente, sem parâmetros: `text/javascript+html` não conta como JS. Uma resposta com dois cabeçalhos `Content-Type` só é aceita se os dois tiverem o mesmo tipo, porque o navegador usa o último, que pode ser HTML. Uma vírgula entre aspas num parâmetro (`text/javascript; note="a,b"`) faz parte de um cabeçalho só e não conta como cabeçalho repetido. Se o servidor responder com o HTML da SPA no lugar de um arquivo, mesmo com 200, nada é gravado. Na instalação, isso derruba a versão nova inteira, que é tentada de novo depois, e a versão atual continua funcionando. O pré-cache sempre revalida com o servidor (`cache: 'no-cache'`), então uma resposta recusada que ficou no cache HTTP não bloqueia a próxima tentativa.
- **Instalação recusada não apaga cache em uso:** se a reinstalação de uma versão falhar (por exemplo, num rollback), ela só apaga o cache que ela mesma criou. O cache que uma aba antiga ainda usa fica.
- **Gravar no cache nunca atrasa nem derruba a resposta:** a página recebe o que o servidor mandou, e a gravação acontece em segundo plano. Se o navegador recusar a gravação (por exemplo, com `Vary: *`), o pedido funciona do mesmo jeito.
- **Cada pasta é independente:** cópias do Atlas em pastas diferentes da mesma origem (por exemplo, `/atlas/` e `/preview/`) têm caches e registros separados, e uma não apaga nada da outra. Um cache só pertence à pasta se o nome dele for exatamente `atlas-shell:<pasta>:<hash de 12 dígitos>`, então `/atlas/` não toca no de `/atlas/:lab/`.
- **Versão:** o hash do build (`BUILD_ID`) é calculado a partir do conteúdo de todos os arquivos do pré-cache e do molde. Qualquer mudança no app muda o `sw.js`, e o navegador percebe a versão nova. O build marca o `index.html` com `<meta name="atlas-build" content="<hash>">`, e é assim que o app sabe de que versão é o documento aberto.

### Como a atualização funciona

1. Você publica (deploy na Vercel). Na próxima abertura do app, o navegador baixa o `sw.js` novo. O service worker novo baixa o app shell novo em segundo plano, num cache novo, e **fica em espera**. Ele não assume sozinho (não há `skipWaiting` automático).
2. **Com o app aberto:** aparece um aviso discreto, *"Versão nova do Atlas pronta."*, com o botão **Atualizar**. Tocar ativa a versão nova (`SKIP_WAITING` + `clients.claim()`) e recarrega a tela. Os dados ficam, porque estão no `localStorage`.
3. **Se você ignorar o aviso:** a versão em espera assume na **próxima abertura** do app, logo no início. Se o documento aberto já é da versão nova (o caso comum, porque online ele vem da rede), a troca é invisível. Se não é (você abriu offline e o documento veio do cache antigo), a tela recarrega uma vez, já na versão nova.
4. **App aberto por muito tempo** (no celular, em segundo plano): ao voltar para ele, o app confere se há versão nova, no máximo a cada 30 minutos.
5. **Outra aba trocou a versão:** a aba antiga não recarrega sozinha. Ela recebe o mesmo aviso e continua funcionando, mesmo offline e mesmo depois de várias versões novas. Cada aba avisa ao service worker de que versão é o documento dela, e o cache dessa versão só é apagado quando nenhuma aba aberta o usa mais. O cache da versão imediatamente anterior também fica, como margem.
6. **Deploy durante a primeira visita:** se o service worker que assume a página for de outra versão que a do documento aberto, aparece o mesmo aviso. Isso vale também quando ele assumiu antes de o app começar a rodar: na abertura, o app compara a própria versão com a do service worker. Se forem diferentes, o aviso aparece na hora quando não há rede. Com rede, o app confere se a versão do documento está para instalar (o caso comum logo depois de um deploy, em que a troca acontece sem aviso). O aviso aparece quando essa conferência termina sem achar a versão do documento, ou depois de 3 s, o que vier antes, então uma conexão travada não segura o aviso.
7. **Versão em espera sem aviso na tela:** o aviso aparece de novo sempre que a versão em espera é encontrada: depois do load (se ela entrou em espera enquanto o app abria) e ao voltar para o app (por exemplo, um PWA que o iOS deixou suspenso).

Resultado: online, abrir ou recarregar já traz a versão publicada. Offline, a versão nova entra assim que tiver sido baixada. Ninguém fica preso numa versão velha.

### Desenvolvimento

`npm run dev` não usa service worker: não existe `sw.js` no servidor de desenvolvimento e o app não registra nada. Se um service worker antigo tiver ficado registrado naquela origem (por exemplo, de um `vite preview` na mesma porta), o app o remove.

Os testes e2e rodam com o service worker bloqueado (`serviceWorkers: 'block'` no `playwright.config.ts`), para o `page.route` dos roteiros continuar valendo. A suíte `tests/e2e/offline-sw.e2e.ts` liga o service worker e testa o modo offline, os dois caminhos da atualização e a guarda do APK. Também testa:

- a instalação recusada quando o servidor manda HTML no lugar de JS (com tipo HTML, com `text/javascript+html` ou com dois `Content-Type`, sempre com `max-age`), e a instalação aceita com uma vírgula entre aspas no `Content-Type`;
- a aba antiga offline depois de duas versões;
- o manifest da versão nova;
- a figura offline depois de uma atualização (a cópia mais nova, a promovida ao cache ativo e a corrida entre a promoção e a resposta da rede);
- o `index.html` de outro deploy fora do cache;
- o rollback recusado;
- pastas separadas na mesma origem, inclusive `/atlas/:lab/`;
- o autorreparo do cache;
- a gravação recusada pelo navegador.

### Testar na mão

```bash
npm run build
```

```bash
npx vite preview --port 4173
```

1. Abra <http://localhost:4173> no Chrome e espere a tela carregar.
2. No DevTools, abra **Application > Service workers**: o `sw.js` aparece como *activated and is running*.
3. Em **Network**, marque **Offline** e recarregue. O app abre inteiro e as telas (Treinar, Progresso, Configurações…) navegam normalmente.

### Depurar e limpar o cache

- **Ver a versão:** no DevTools, **Application > Cache storage** mostra `atlas-shell:<pasta>:<hash>`. O mesmo hash aparece no `<meta name="atlas-build">` do documento e no topo do `sw.js`.
- **Forçar a versão nova:** em **Application > Service workers**, clique em **skipWaiting** no worker em espera, ou toque em **Atualizar** no aviso.
- **Limpar tudo:** em **Application > Storage**, clique em **Clear site data**. **Atenção:** isso também apaga o `localStorage`, ou seja, o progresso do Atlas. Faça um backup antes, em Configurações. Para limpar só o cache do app, apague os caches `atlas-shell:*` e `atlas-meta:*` em **Cache storage** e clique em **Unregister** em **Service workers**.
- **No celular (Chrome Android):** conecte o cabo, abra `chrome://inspect` no computador e use o mesmo painel. Sem computador, use **Configurações do site > Armazenamento > Limpar**, que também apaga os dados.
- **Desligar de vez** (emergência): publique um build sem o `serviceWorkerPlugin()` no `vite.config.ts`. Sem a marca de versão no `index.html`, o app remove o service worker registrado naquela pasta (só nela). Online, isso acontece na primeira abertura, porque o documento vem da rede. Offline, o documento antigo do cache continua até a rede voltar.
