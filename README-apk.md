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
- **Service worker:** fica para depois. No APK ele não faz falta, porque os arquivos já estão dentro do app. Na versão web, ele traria o modo offline, mas com o risco de servir cache velho.
