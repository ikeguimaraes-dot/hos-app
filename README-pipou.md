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

`npx tsc --noEmit` e `npx expo export --platform web`.
Validar em aparelho físico: ativação/revogação de tablet, CPF inválido, troca de funcionário, sessão expirada, registro de push e abertura de mensagem.
