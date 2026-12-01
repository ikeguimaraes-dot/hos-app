# Integração Pipou

Acesso na tela de login: **Pipou · Funcionário e ponto no tablet**.
A integração usa o backend dedicado do Pipou e mantém o login legado separado.

- Funcionário: e-mail e senha de uma conta Supabase Auth vinculada pelo RH ao cadastro Pipou.
- Tablet: ativação por código do RH guardado no SecureStore; CPF e senha individuais em cada batida.
- Após qualquer tentativa de ponto no tablet, a sessão individual é encerrada. O código do aparelho fica para o próximo funcionário.
- Mensagens, feedback de 1 a 5, recibos individuais e checklist de documentos vêm da API autenticada.
- O token de push é enviado apenas após login individual e autorização do sistema operacional.

## Publicação

A nova dependência nativa `expo-secure-store` requer um novo build do app. Commit/push não instala uma nova versão nos tablets nem publica em App Store/Google Play.
A migração `people_operations` e os endpoints web devem estar em produção antes de liberar este app.
Não distribuir builds com o backend antigo para dados do Pipou.

## Verificações

`npm ci`, `npx tsc --noEmit`, `node scripts/check-pipou.cjs` e `npx expo export --platform all`.
Validar em aparelho físico: ativação/revogação de tablet, CPF inválido, troca de funcionário, sessão expirada, registro de push e abertura de mensagem.

## APK interno e instalação no tablet

Projeto existente: `2025d843-bc23-4383-844b-6c073086d5af`, proprietário `ikeguimaraes`.
Antes do build, confirmar `eas whoami` e `eas project:info`. Não criar ou transferir
o projeto para contornar falta de acesso. Configurar as variáveis públicas do login
legado no ambiente preview; o modo Pipou obtém configuração própria de
`https://pipou-retaguarda.vercel.app/pessoas/api/funcionario/config` e aceita somente
`https://nasvczssqtuasudpvkum.supabase.co`. Não trocar o login legado pelo cliente Pipou.

```sh
eas build --platform android --profile preview --non-interactive --freeze-credentials --no-wait
eas build:view BUILD_ID
```

Aguardar `FINISHED` e obter o APK em `artifacts.buildUrl`. O build deve apontar ao
commit distribuído; um build com erro ou em fila não é uma entrega concluída.

1. Abrir o link do APK no navegador do tablet e baixar.
2. Autorizar a instalação desse arquivo pelo navegador, se o Android solicitar,
   e instalar. Alternativa por USB autorizado: `adb install -r caminho/do/app.apk`.
3. Se aparecer incompatibilidade de assinatura com uma instalação existente,
   conferir a assinatura e o pacote antes de desinstalar: desinstalar apaga dados
   locais, inclusive a ativação. Não substituir o keystore para contornar isso.
4. Abrir HOS, tocar em **Pipou · Funcionário e ponto no tablet** e em **Usar como
   tablet**. Informar o código do RH e entrar com CPF/senha de uma conta de teste.
5. Conferir no backend que a batida pertence ao próprio cadastro. Repetir com
   outra conta de teste, verificando que a sessão anterior e seus dados sumiram,
   enquanto a ativação do aparelho permanece. Testar saída manual e erro no ponto.
6. Em **Usar como celular**, validar com conta de teste o envio de PDF, checklist,
   recibo individual, feedback e comunicados. Para push, usar exclusivamente o
   token de um aparelho/conta de teste: testar toque com app aberto, em segundo
   plano e fechado, incluindo novo toque após trocar de aba. Nunca usar envio
   coletivo ou contas de funcionários reais.

## Acompanhamento em 01/12/2026

### Atualização após autenticação

- EAS CLI autenticado como `ikeguimaraes`; `eas project:info` confirmou o projeto
  `2025d843-bc23-4383-844b-6c073086d5af`.
- Correções de sessão e navegação enviadas no commit `826129f`. Código Android
  elevado de 2 para 7 no commit `697802e`, acima do código 6 já enviado à Play;
  a versão pública continua 1.1.0 e o perfil usa versionamento local explícito.
- Primeiro build remoto `e2eac038-4cf5-4d58-bfad-c64bf78ae767` cancelado ainda na
  fila porque usava código 2. Substituído pelo build 1.1.0 (7):
  https://expo.dev/accounts/ikeguimaraes/projects/hos-kph/builds/fff65a44-291a-42ad-b64d-428b10da166b
- Build local EAS concluído com o mesmo perfil `preview`, projeto e keystore remoto
  existente, usando `--freeze-credentials`. APK:
  `/private/tmp/pipou-1.1.0-7.apk`.
- APK verificado com apksigner: assinatura v2 válida, pacote `com.hos.app`, versão
  `1.1.0`, código 7, SDK mínimo 24 e alvo 36. SecureStore confirmado em classes3.dex.
  SHA-256: `08971f19cff6916230cadfb9700f5ea2f9ba075f9f315ae81f4cb26ce79eb450`.
- Certificado deste APK/EAS:
  `fd3d84f5575fbf174d155d2383e4430251c78ac9ce10bf47d6e5f697445e619b`.
  É diferente do certificado de upload do AAB anterior registrado em
  `play-store/build-verificacao.json` no checkout principal
  (`343dbe41b01dd66463cbbd7f2e777dda3946fa9d02213e34636398298cf6c72e`).
  O certificado de assinatura aplicado pela Play também precisa ser conferido
  antes de prometer atualização de uma instalação da loja. Não trocar keystores,
  resetar chaves ou desinstalar o app para contornar essa diferença.
- O responsável confirmou manter somente APK, sem submissão à Google Play.
- O build remoto permanece em acompanhamento; não confundir o sucesso local com
  conclusão remota. Nenhum tablet físico foi conectado, e as validações
  autenticadas com contas de teste continuam pendentes.

### Verificações iniciais, antes do login autorizado

- Branch sincronizada até `87901cc`, que já está em `origin/main` e em
  `origin/feat/pipou-tablet-e-mensagens`; alterações locais da main preservadas em
  outro checkout. Trabalho de distribuição isolado em
  `/private/tmp/hos-app-pipou-distribution`.
- `npm ci`, TypeScript e exportação das três plataformas passaram. Testes
  sintéticos cobrem troca de funcionário, ponto com sucesso/erro, limpeza de
  credenciais, preservação da ativação, logout local e navegação de comunicados.
- Configuração pública Pipou retornou o backend dedicado; GET de funcionário sem
  sessão retornou 401. Isso não valida operações autenticadas nem as regras de
  vínculo de cadastro no backend.
- `eas whoami`: `grupomeeteat`. `eas project:info` no projeto correto retornou
  `Entity Not Authorized`. O início do build foi bloqueado pela revisão automática
  por falta de acesso. É necessário autenticar uma conta autorizada; nenhum projeto
  novo foi criado ou transferido. Não há ID de build nem link de APK desta execução.
- `adb devices -l`: nenhum aparelho conectado. Validações físicas e operações
  autenticadas de documentos, recibos, feedback e push permanecem pendentes das
  contas de teste e do aparelho. Não foram enviados convites, e-mails ou pushes.
- Nenhuma submissão às lojas e nenhuma publicação OTA realizada. A dependência
  nativa SecureStore exige o binário novo antes da distribuição.
