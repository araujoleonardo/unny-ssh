# Análise de usabilidade

Revisão realizada em 19/12/2026 com base na inspeção do frontend
(`src/app`, `src/features`, `src/ui`, `src/styles.css`, `src/ui/controls.css`),
dos contratos IPC (`src/ipc`) e da integração desktop
(`src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`).

## Pontos fortes atuais

- **Prevenção de erros destrutivos:** confirmações contextuais (exclusão de
  perfil, remoção de volume/down do Compose, chave de host alterada, conflitos
  de revisão SFTP) e proteção automática de rascunhos ao bloquear ou sair.
- **Fundação de acessibilidade:** divisores redimensionáveis por teclado
  (`Arrow`, `Home`/`End`), popups com `Escape`/setas, retorno de foco ao fechar
  diálogos e uso de `<dialog>` nativo.
- **Consistência de controles:** escala visual padronizada em
  [`src/ui/controls.css`](../src/ui/controls.css) (28/32/36 px).

## Melhorias prioritárias

### 1. Crítico / Alto impacto (atritos diretos no uso diário)

#### 1.1 Bloqueio instantâneo ao ocultar ou minimizar a janela

- **Referência:** [`src/app/index.ts`](../src/app/index.ts) (listener de `visibilitychange`)
- **Problema:** Quando `document.hidden` passa a `true`, o aplicativo chama
  `lock()` imediatamente, encerrando todas as sessões SSH, matando terminais
  ativos, cancelando transferências e interrompendo logs/operações Docker. Em
  fluxos reais de SSH/DevOps, alternar ou ocultar janelas (ex.: `Cmd+H` no
  macOS ou trocar de espaço de trabalho) é frequente.
- **Recomendação:** Tornar o bloqueio ao ocultar a janela configurável (ou
  aplicar um período de carência), mantendo o bloqueio imediato no atalho
  `Cmd/Ctrl+Shift+L` e na suspensão do sistema.

#### 1.2 Navegação por teclado, foco e estado na árvore de arquivos

- **Referência:** [`src/features/files/browser.ts`](../src/features/files/browser.ts)
- **Problemas:**
  - A árvore declara `role="tree"` e `role="treeitem"`, mas o teclado trata
    apenas `Enter`, `ContextMenu` e `Shift+F10` — não há suporte a `ArrowUp`,
    `ArrowDown`, `ArrowLeft` e `ArrowRight` para navegar, expandir e recolher
    pastas.
  - `draw()` executa `surface.replaceChildren()` a cada atualização/clique,
    destruindo o elemento focado e devolvendo o foco ao `body`.
  - `refresh()` (chamado após criar arquivo, renomear, excluir ou concluir
    upload) reconstrói a árvore a partir da raiz, recolhendo todas as pastas
    expandidas pelo usuário e resetando a seleção.
- **Recomendação:** Implementar o padrão WAI-ARIA TreeView completo com
  preservação de foco na virtualização e atualizar apenas o diretório alterado
  (ou preservar os nós expandidos) ao recarregar.

#### 1.3 Streaming de logs Docker recria o DOM a cada chunk

- **Referência:** [`src/features/docker/view.ts`](../src/features/docker/view.ts) (`drawJobs` e `channel`)
- **Problema:** A cada evento de `stdout`/`stderr`, `drawJobs()` chama
  `list.replaceChildren()` e recria todos os blocos `<details open>`. Isso
  reseta a posição de rolagem (`scrollTop`), desfaz seleções de texto em
  andamento e reabre blocos que o usuário recolheu. Também não há botão para
  limpar operações finalizadas.
- **Recomendação:** Atualizar o `<pre>` de cada operação incrementalmente (com
  auto-scroll apenas se o usuário estiver no final), preservar o estado
  aberto/fechado dos `<details>` e adicionar ação para limpar jobs concluídos.

#### 1.4 Feedback de erros e avisos truncado no rodapé

- **Referência:** [`src/app/workspace.ts`](../src/app/workspace.ts) (`report` / `#notice`),
  [`src/styles.css`](../src/styles.css), [`src/ipc/client.ts`](../src/ipc/client.ts) (`safeError`)
- **Problema:** Quase todos os erros e confirmações vão para um único
  `<span id="notice">` de `10–11px` na barra de status, com
  `text-overflow: ellipsis` e sem tooltip (`title`). Como `safeError()` anexa
  `(${e.code} · ${e.correlationId})`, mensagens importantes (como falhas de
  permissão ou resíduos remotos) são cortadas sem opção de leitura integral ou
  cópia.
- **Recomendação:** Adotar notificações/toasts discretos com distinção
  semântica (sucesso, aviso, erro), mensagem completa legível e botão para
  copiar detalhes técnicos (`code` e `correlationId`).

#### 1.5 Inconsistências de estado no editor e na visão geral de sessão

- **Referência:** [`src/app/workspace.ts`](../src/app/workspace.ts) (`drawContext`, `view`),
  [`src/features/editor/live.ts`](../src/features/editor/live.ts) (`close`, `draw`)
- **Problemas:**
  - Fechar a última aba de documento mantém `currentView = "documents"`,
    exibindo um editor Monaco vazio (`model = null`) sem instrução para o
    usuário.
  - Alternar para **Docker** ou **Início** com um arquivo aberto mantém
    `.tab-active` na aba do documento simultaneamente com a aba da ferramenta
    selecionada.
  - Em sessões nos estados `disconnected` ou `error`, o botão principal da
    visão geral (`#connect-selected`) usa o perfil selecionado na lista lateral
    (`profile()`) em vez de `session.profile`, podendo oferecer conexão ao
    servidor errado e deixando a sessão caída aberta na lista.
- **Recomendação:** Sincronizar o estado ativo entre `#document-tabs` e
  `.workspace-tools`, voltar à visão geral (ou exibir estado vazio guiado) ao
  fechar o último documento e oferecer botões explícitos de **Reconectar**
  (usando `session.profile`) e **Fechar sessão** na visão geral.

---

### 2. Médio impacto (eficiência, clareza visual e ergonomia)

#### 2.1 Docker e Compose: densidade de ações e estado visual

- **Referência:** [`src/features/docker/view.ts`](../src/features/docker/view.ts),
  [`src/features/docker/dialogs.ts`](../src/features/docker/dialogs.ts),
  [`src/styles.css`](../src/styles.css)
- **Problemas:**
  - `.resource-state` aplica sempre a mesma cor verde independentemente de o
    container estar `running`, `paused`, `exited` ou `dead`.
  - Cada card de container renderiza 9 botões simultâneos (incluindo ações
    incompatíveis desabilitadas), criando ruído visual.
  - O diálogo de inspeção JSON não possui botão **Copiar JSON** nem filtro.
  - Registrar um projeto Compose exige digitar manualmente o caminho absoluto,
    sem integração com o menu de contexto do explorador de arquivos.
- **Recomendação:** Diferenciar cores/rótulos por estado, exibir apenas ações
  aplicáveis (ou agrupar secundárias), adicionar cópia na inspeção e incluir
  **Registrar no Compose** no menu de contexto de pastas.

#### 2.2 Explorador SFTP e Transferências

- **Referência:** [`src/features/files/browser.ts`](../src/features/files/browser.ts),
  [`src/features/transfers/view.ts`](../src/features/transfers/view.ts),
  [`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs)
- **Problemas:**
  - A barra de ferramentas do explorador inclui **Novo arquivo**, mas não
    **Nova pasta** (acessível apenas via menu de contexto).
  - O botão **Pasta pai** usa um chevron apontando para a esquerda e permanece
    habilitado mesmo na raiz (`/`), sem feedback ao clicar.
  - Links simbólicos não possuem ícone/indicador visual próprio na árvore.
  - Arrastar arquivos para a janela (drag-and-drop) não apresenta destaque
    visual de drop-zone nem indica qual pasta remota receberá o envio antes de
    soltar.
  - `#transfer-panel` permanece visível após transferências concluídas, falhas
    ou canceladas (ocupando até 160 px do editor), sem opção para **Limpar
    concluídas** ou **Recolher painel**.
- **Recomendação:** Adicionar botão **Nova pasta**, ícone de subida desabilitado
  na raiz, indicador visual de symlinks, feedback de drag-over com o destino e
  controles para limpar/recolher o painel de transferências.

#### 2.3 Formulários do Cofre e Conexões

- **Referência:** [`src/features/vault/view.ts`](../src/features/vault/view.ts),
  [`src/features/connections/dialogs.ts`](../src/features/connections/dialogs.ts),
  [`src/app/workspace.ts`](../src/app/workspace.ts)
- **Problemas:**
  - Nenhum campo de senha (cofre, senha SSH, passphrase) possui botão de
    **mostrar/ocultar senha**.
  - Em `vault/view.ts`, `form.reset()` limpa todos os campos antes da resposta
    do backend; em erros de senha atual na troca de senha (ou erro na
    redefinição), o usuário perde também os novos campos preenchidos.
  - Ao criar uma conexão, o select `Credencial` exibe a opção desabilitada
    `"Manter credencial salva"`, e não há ação **Salvar e conectar**.
  - Clicar no botão `↗` (sem tooltip `title`) de uma conexão na lista lateral
    sempre abre uma nova sessão duplicada, enquanto no `ConnectionPicker` clicar
    reutiliza a sessão existente.
- **Recomendação:** Adicionar toggle de visibilidade em campos de senha, evitar
  limpar campos desnecessariamente em caso de erro de validação, ocultar
  `"Manter credencial salva"` na criação, oferecer **Salvar e conectar** e
  unificar a regra de reutilização de sessão entre lateral e seletor superior.

#### 2.4 Terminal e Editor

- **Referência:** [`src/features/terminal/live.ts`](../src/features/terminal/live.ts),
  [`src/features/editor/live.ts`](../src/features/editor/live.ts),
  [`src/app/workspace.ts`](../src/app/workspace.ts)
- **Problemas:**
  - Os botões `Copiar`, `Colar` e `Ctrl+C` no cabeçalho do terminal permanecem
    habilitados sem terminal ativo (ou sem seleção para `Copiar`), falhando
    silenciosamente ao clicar, e não mostram atalhos nos tooltips.
  - Abas encerradas de terminal não oferecem botão **Reabrir**; também não há
    busca no scrollback nem controle de tamanho de fonte.
  - O botão **Salvar** no editor fica sempre habilitado mesmo quando o arquivo
    não foi alterado (`!dirty`) e sem tooltip indicando `Cmd/Ctrl+S`.
  - `languageFor()` mapeia apenas 9 extensões, é sensível a maiúsculas
    (`README.MD` vira `plaintext`) e registra apenas `shell`, `yaml` e
    `javascript` no Monaco, deixando arquivos comuns de servidores (`.conf`,
    `.ini`, `.env`, `.toml`, `.py`, `Dockerfile`, `.json`) sem destaque.
- **Recomendação:** Atualizar o estado `disabled` das ações do terminal,
  adicionar **Reabrir** em terminais encerrados, desabilitar **Salvar** quando
  o documento estiver limpo e normalizar/ampliar o suporte de linguagens no
  Monaco.

#### 2.5 Rascunhos recuperáveis

- **Referência:** [`src/app/workspace.ts`](../src/app/workspace.ts) (`drawDrafts`)
- **Problemas:**
  - Quando o perfil original não está conectado, o botão **Recuperar na sessão
    ativa** fica apenas desabilitado, sem explicar o motivo nem oferecer atalho
    para conectar ao perfil correspondente.
  - O modal **Ver conteúdo** não possui botão **Copiar**.
- **Recomendação:** Exibir o motivo inline com botão direto **Conectar a
  \<perfil\>** no card do rascunho e adicionar botão **Copiar** na prévia.

---

### 3. Acessibilidade, contraste e navegação global

#### 3.1 Contraste de textos secundários no tema atual

- **Referência:** [`src/app/contrast.test.ts`](../src/app/contrast.test.ts),
  [`src/styles.css`](../src/styles.css),
  [`src/ui/controls.css`](../src/ui/controls.css)
- **Problema:** `contrast.test.ts` ainda valida a paleta anterior (`#1e2028`,
  `#a9afc0`), enquanto o tema atual (`#181a1c` / `#202224`) possui textos
  abaixo de 4.5:1 (WCAG AA):
  - `.file-message` (`#73767c` sobre `#181a1c`): ~3.8:1.
  - `.session-overview .eyebrow` (`#73767e` sobre `#181a1c`): ~3.8:1.
  - `input::placeholder` (`#7f838b` sobre `#202224`): ~4.1:1.
- **Recomendação:** Elevar a luminância dos tokens secundários (para a faixa de
  `#8d9098`–`#969aa3`) e atualizar `contrast.test.ts` para validar as cores
  efetivamente aplicadas.

#### 3.2 Barra lateral (`rail`), atalhos e descoberta de recursos

- **Referência:** [`src/app/workspace.ts`](../src/app/workspace.ts) (`rail` e listener `shortcut`)
- **Problemas:**
  - Os botões `#connections-tool`, `#overview-tool`, `#docker-tool` e
    `#terminal-tool` não atualizam `aria-pressed` nem destaque visual do estado
    atual.
  - `#connections-tool` usa ícone de pasta, mas o rótulo permanece `"Conexões"`
    mesmo quando exibe o explorador de arquivos.
  - Os tooltips não informam os atalhos (`Cmd/Ctrl+B`, `Cmd/Ctrl+J`,
    `Cmd/Ctrl+Shift+L`).
  - Os atalhos `b` e `j` são sensíveis a maiúsculas e falham com Caps Lock
    ativado.
  - Não há atalho rápido para alternar entre sessões/conexões (ex.:
    `Cmd/Ctrl+K`) nem contador visível de sessões abertas no seletor superior.
- **Recomendação:** Sincronizar `aria-pressed` na `rail`, exibir atalhos
  adequados ao SO nos tooltips, comparar `event.key.toLowerCase()` e adicionar
  atalho rápido para o seletor de conexões.

#### 3.3 Largura do seletor de inatividade

- **Referência:** [`src/ui/controls.css`](../src/ui/controls.css) (`.live-workspace .idle-setting select`)
- **Problema:** A largura fixa de `46px` pode truncar valores de 3 dígitos
  (`120`, `240`) junto à seta nativa do `<select>` em WebViews de Windows e
  Linux.
- **Recomendação:** Usar `width: auto; min-width: 56px;` ou padding compatível
  com o controle nativo.

---

## Roteiro sugerido

### Onda 1 — Correções rápidas de alto impacto (concluída em 19/12/2026)

1. [x] Atualizar logs Docker incrementalmente, adicionar botão para limpar
   operações concluídas e diferenciar cores por estado em `.resource-state`.
2. [x] Corrigir sincronização de abas ativas, fechamento da última aba de
   editor, estado do botão Salvar e ação de reconexão/fechamento na visão geral
   (`session.profile`).
3. [x] Tornar configurável (com carência padrão de 30 s) o bloqueio por
   `visibilitychange`, corrigir atalhos com Caps Lock, adicionar `Cmd/Ctrl+K`,
   exibir tooltips com atalhos e atualizar `aria-pressed` na `rail`.
4. [x] Corrigir contraste de textos secundários, largura do seletor de
   inatividade e atualizar `contrast.test.ts`.

### Onda 2 — Fluxos de arquivos, terminal e feedback (concluída em 19/12/2026)

1. [x] Implementar navegação completa por teclado (`ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`/`Home`/`End`),
   preservação de foco na virtualização e manutenção de pastas expandidas no
   `refresh()` da árvore SFTP, além do botão **Nova pasta**, desabilitação de
   **Pasta pai** na raiz e ícone distinto para links simbólicos.
2. [x] Exibir notificações/toasts legíveis com diferenciação semântica e cópia
   de diagnóstico (`code` + `correlationId`), reabertura do último aviso via
   barra de status, controles para limpar/recolher o painel de transferências e
   overlay visual de destino durante drag-and-drop.
3. [x] Adicionar toggle de visibilidade em campos de senha (com reset automático
   no envio/fechamento), estados corretos de habilitação no terminal (`Copiar`,
   `Colar`, `Ctrl+C`), botão **Reabrir** em abas encerradas de terminal,
   detecção case-insensitive/ampliada de linguagens no editor e atalhos diretos
   de conexão/cópia nos rascunhos.
