# Versionamento e release Windows pelo GitHub Actions

O workflow [Windows release](../.github/workflows/release-windows.yml) roda
quando o versionamento cria uma release ou quando alguém envia uma tag como
`v0.1.0`. Ele valida a versão, executa os testes frontend e
Rust, verifica a formatação e compila um instalador NSIS `*-setup.exe` de produção
para Windows x64 em `windows-latest`. O build do Tauri também compila o frontend.

Depois que o build termina, outro job publica o instalador na release dessa tag.
Se a release não existir, ela é criada como rascunho, recebe o instalador e é
publicada automaticamente, com notas geradas pelo GitHub. Se já existir, seu
texto e outros anexos (por exemplo, o DMG) são preservados. Uma release existente
em rascunho também será publicada. Reexecutar o workflow substitui somente o
anexo com o mesmo nome. Tags como `v0.2.0-beta.1` criam uma pré-release.

## Versionamento automático

O workflow [Versionamento](../.github/workflows/versioning.yml) usa Release Please
para ler os commits que entraram em `master` desde a última release.

| Commit | Aumento | Exemplo a partir de 0.1.0 |
| --- | --- | --- |
| `fix: corrigir abertura` | Patch | 0.1.1 |
| `feat: adicionar recurso` | Minor | 0.2.0 |
| `feat!: alterar contrato` | Major | 1.0.0 |

O maior aumento prevalece quando há vários commits. Um rodapé
`BREAKING CHANGE:` também indica aumento major. Ao usar squash merge, preserve o
prefixo no título do commit resultante.

O Release Please abre ou atualiza um PR com o changelog e as versões sincronizadas
do npm, Tauri, Cargo e seus lockfiles. Ao mesclar esse PR, o workflow cria a tag e
a release em rascunho e chama o build Windows. A release fica pública depois que
o instalador é anexado. Se o build falhar, use **Re-run failed jobs** na execução
de **Versionamento**.

O fluxo usa o `GITHUB_TOKEN` do repositório. Habilite **Allow GitHub Actions to
create and approve pull requests** em **Settings → Actions → General** para que
o Release Please possa criar o PR. Se o GitHub pedir aprovação para executar os
checks no PR automatizado, autorize a execução pela página do PR.

Se a execução falhar com `GitHub Actions is not permitted to create or approve
pull requests`, um administrador deve ativar essa opção e salvar. Depois,
execute **Versionamento** novamente em `master`. O Release Please reaproveita a
branch de release que já tiver sido preparada. As permissões do YAML são
aplicadas dentro dessa política do repositório.

## Publicar por tag manualmente

Antes de criar a tag, confirme que o commit inclui o workflow e todos os ajustes
que deverão entrar no instalador. As versões de `package.json`, `package-lock.json`
(raiz e pacote raiz), `src-tauri/Cargo.toml` e `src-tauri/tauri.conf.json` devem
coincidir com a tag sem o prefixo `v`. Mantenha também o `Cargo.lock` atualizado.

Para a versão 0.1.0, após fazer commit das alterações:

```sh
git push origin HEAD
git tag -a v0.1.0 -m "Release 0.1.0"
git push origin v0.1.0
```

Use esse exemplo somente se a tag ainda não existir. Para outra versão, atualize
os arquivos de versão antes do commit e use uma nova tag. Enviar uma tag existente
sem alterações não dispara um novo build. Para repetir um build, abra
**Actions → Windows release → execução → Re-run all jobs**.

No GitHub, acompanhe **Actions → Windows release**. Após a conclusão, baixe o
`*-setup.exe` em **Releases → versão → Assets**. O instalador também fica como
artifact `windows-x64-installer` da execução por 14 dias, para diagnóstico.

Não é necessário criar um token pessoal: a publicação usa o `GITHUB_TOKEN`
automático, com `contents: write` somente no job de publicação. O repositório deve
permitir GitHub Actions e essa permissão; políticas da organização podem limitá-la.
O workflow **Windows release** valida e empacota o commit da tag indicada.

## Limitações

O instalador não tem assinatura Authenticode configurada e pode exibir avisos do
SmartScreen/editor desconhecido. Nenhum certificado ou segredo adicional é exigido
para este build. Um build bem-sucedido não substitui testar instalação, abertura,
cofre, SSH e transferência no Windows. ARM64 e MSI não são gerados neste workflow.

O cofre aplica ACLs usando Windows PowerShell 5.1. O subprocesso remove o
`PSModulePath` herdado para que um terminal PowerShell 7 (incluindo o runner)
não faça o 5.1 carregar módulos incompatíveis. As restrições de acesso continuam
ativas. Um teste Windows cobre esse caso com um caminho de módulos inválidos
injetado somente no processo filho. A causa e a solução estão documentadas pela
[Microsoft](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_psmodulepath?view=powershell-5.1).

Referências: [pipeline do Tauri](https://v2.tauri.app/distribute/pipelines/github/)
e [instaladores Windows](https://v2.tauri.app/distribute/windows-installer/).
