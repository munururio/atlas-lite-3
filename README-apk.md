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

Isso é o mesmo que `npm run build` seguido de `npx cap sync android`.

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

## Bom saber

- Os dados do Atlas no APK ficam no armazenamento do próprio app, separados da versão web. **Não há sincronização** entre os dois.
- Desinstalar o app apaga os dados dele.
- Os scripts `apk:*` e o `capacitor.config.ts` são as únicas peças do Capacitor no repositório. Os ícones do manifest (`public/icons/`) são gerados por `npm run pwa:icons`, sem dependências.

## O que falta pra ficar nativo de verdade (próximos PRs)

Este PR é só a base: o APK abre e funciona offline. Ainda faltam:

- **Ícone adaptive do launcher:** hoje o ícone na tela inicial é o padrão do Capacitor. Falta gerar o ícone adaptive (camadas de frente e fundo, `mipmap-*`) com o desenho do Atlas.
- **Splash:** a tela de abertura ainda é a padrão do Capacitor. Falta trocá-la pela noite índigo com a marca, usando a API de splash do Android 12+ e o `@capacitor/splash-screen` para escondê-la quando o app estiver pronto.
- **Barras do sistema:** falta a cor da barra de status e da barra de navegação. O Android 15+ força o modo de borda a borda, então é preciso conferir no aparelho as margens seguras (`safe-area`).
- **Transições nativas:** falta animar a troca de telas (View Transitions na WebView) e dar resposta tátil (`@capacitor/haptics`) nas ações principais.
- **Botão voltar do Android:** hoje ele segue o histórico da WebView e fecha o app na raiz. Falta tratá-lo com o `@capacitor/app` (fechar painéis e folhas antes de voltar de tela).
- **Links externos** (Curso, provas): por padrão abrem no navegador do sistema. Falta conferir no aparelho e decidir se vale abrir numa aba interna (`@capacitor/browser`).
- **Teclado:** falta conferir o comportamento do `interactive-widget=resizes-visual` na WebView do Android.
- **Backup dos dados:** falta exportar e importar o progresso, já que desinstalar apaga tudo.
- **Service worker:** fica para depois. No APK ele não faz falta, porque os arquivos já estão dentro do app. Na versão web, ele traria o modo offline, mas com o risco de servir cache velho.
