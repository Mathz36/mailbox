# MAILBOX

> Read this document in [English 🇺🇸](README.md)

Sistema web para gerenciar contatos externos, equipes (Grupos do Google Workspace), importação/exportação CSV com prévia (Diff), configuração criptografada do Google Workspace, backups automáticos do SQLite e sincronização em fila com o Google Workspace.

---

## Stack

- **Backend:** Node.js 22+, Express, TypeScript, Zod, Multer, `googleapis` e SQLite local nativo (`node:sqlite`)
- **Frontend:** Astro 6, TypeScript e Tailwind CSS
- **Integração Google:** Domain Shared Contacts API (GData 3.0 / Atom XML) + Admin SDK Directory API (Grupos e Membros) via Conta de Serviço (Service Account) com Domain-Wide Delegation
- **CI/CD:** GitHub Actions (typecheck, 24 testes unitários/integração e builds de produção em Node 22 e 24)

---

## Principais Funcionalidades

- **CRUD de Contatos Workspace-first:** criar, editar e excluir contatos valida e aplica primeiro no Google Workspace (com rollback compensatório em caso de falha) antes de gravar no SQLite. Todos os contatos e equipes no MAILBOX são sempre ativos (desligamento = exclusão).
- **Reconciliação de Divergências:** se um contato for excluído ou alterado diretamente no Google Admin Console, o MAILBOX detecta a divergência e abre um modal de reconciliação para recriar/sincronizar no Workspace ou remover o registro local.
- **Equipes e Transferência entre Grupos:** equipes correspondem a **Grupos do Google Workspace** (não labels tradicionais). Inclui:
  - **Transferência entre equipes** na tela de Equipes: move todos os contatos sequencialmente do grupo antigo para o novo com pop-up de progresso em tempo real, logs de cada transferência e opção (com dupla confirmação) de excluir a equipe antiga automaticamente ao final.
  - **Exclusão segura de equipe:** verifica e lista membros locais no MAILBOX e membros do grupo no Google Workspace antes de confirmar. Exclui **somente o grupo** (os contatos/membros nunca são excluídos; contatos locais são movidos automaticamente para `SEM-EQUIPE`).
- **Importação e Exportação CSV com Prévia (Diff):**
  - Formato unificado de 4 colunas (`codigo,nome,email,equipe`) aceitando `,` ou `;` (padrão Excel PT-BR).
  - Etapa de **Prévia (Diff)** exibindo novos, alterados (`antes → depois`), inalterados, removidos e novas equipes antes de confirmar.
  - Dois modos claros: **Mesclar** (adiciona novos e atualiza existentes, mantendo os demais) e **Substituir tudo** (troca toda a lista local). Altera somente o SQLite local, deixando o envio ao Workspace como etapa explícita.
- **Importação do Diretório com Prévia (Diff):** consulta o diretório compartilhado do Google Workspace e abre um modal de prévia (**Mesclar** como padrão seguro ou **Espelhar Workspace**) com checkboxes individuais antes de alterar o SQLite local. Endereços internos do domínio são ignorados automaticamente.
- **Fila Sequencial de Sincronização e Proteção contra Limite de API:** sincronizações em lote e transferências rodam um item por vez em fila única com intervalo configurável (`WORKSPACE_SYNC_DELAY_MS`, padrão `1000ms`), retry automático com backoff exponencial em erros `429`/`503` do Google e modal de progresso ao vivo.
- **Tela de Configurações Criptografadas (`/settings`):** configure as credenciais do Google Workspace direto pela interface (com upload do arquivo `.json` da Service Account do Google Cloud), teste real nas duas APIs do Google e ajuste do intervalo da fila — com a chave privada criptografada em repouso via **AES-256-GCM** e confirmação obrigatória da senha administrativa. Faz fallback automático para o `.env` caso nada tenha sido salvo no banco.
- **Backups e Restauração Segura do SQLite:** snapshots consistentes via `VACUUM INTO` (download sob demanda + backup automático diário no servidor mantendo os últimos 14 dias). A restauração valida a integridade e as tabelas do SQLite, gera automaticamente um backup `pre-restore` do estado atual e recarrega o banco sem precisar reiniciar o servidor.
- **Retenção Automática de Logs (90 dias):** logs de sincronização e de importação CSV com mais de 90 dias são limpos automaticamente.

---

## Requisitos

- **Node.js 22+** (suporte nativo a `node:sqlite`)
- **npm**
- Acesso ao Google Cloud Console e ao Admin Console do Google Workspace
- Portas liberadas na máquina que hospeda a aplicação:
  - `3333` — Backend API
  - `4321` — Frontend web

---

## Instalação e Configuração

### 1. Clonar o repositório

```bash
git clone https://github.com/Mathz36/mailbox.git
cd mailbox
```

### 2. Instalar dependências

```bash
cd backend && npm install
cd ../frontend && npm install
```

### 3. Configurar o backend (`backend/.env`)

Crie o arquivo a partir do exemplo:

```bash
# Linux / macOS
cp backend/.env.example backend/.env

# Windows PowerShell
Copy-Item backend/.env.example backend/.env
```

Exemplo de `backend/.env`:

```env
PORT=3333
HOST=0.0.0.0

AUTH_USERNAME=admin
AUTH_PASSWORD=SenhaForte123!
AUTH_SESSION_SECRET=sua-chave-secreta-muito-forte-aqui
# Opcional: defina false para rodar em producao via HTTP na rede local (sem HTTPS)
AUTH_COOKIE_SECURE=false

# Intervalo (em ms) entre cada item na fila de sincronizacao/transferencia
WORKSPACE_SYNC_DELAY_MS=1000

# Fallback opcional (tambem pode ser configurado diretamente pela tela Configuracoes)
GOOGLE_WORKSPACE_DOMAIN=dominio.com.br
GOOGLE_WORKSPACE_ADMIN_EMAIL=admin@dominio.com.br
GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL=
GOOGLE_WORKSPACE_PRIVATE_KEY=
GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64=
```

> **Nota de segurança:** `AUTH_SESSION_SECRET` assina o cookie de sessão (`mailbox_session`) e deriva a chave AES-256-GCM usada para criptografar a chave privada do Google salva no SQLite. Use um valor forte e mantenha o mesmo segredo caso restaure um backup em outro servidor.

### 4. Configurar o frontend (`frontend/.env`) — Opcional

Por padrão, o frontend se conecta automaticamente em `http://<hostname-atual>:3333/api`, funcionando tanto em `localhost` quanto pelo IP da rede local.

Caso o backend esteja em outro host ou porta, crie `frontend/.env`:

```env
PUBLIC_API_URL=http://IP_DO_SERVIDOR:3333/api
```

---

## Rodar em Desenvolvimento

Terminal 1 (Backend):

```bash
cd backend
npm run dev
```

Terminal 2 (Frontend):

```bash
cd frontend
npm run dev -- --port 4321
```

URLs padrão:
- **Aplicação Web:** `http://localhost:4321/login`
- **Health Check da API:** `http://localhost:3333/api/health`
- **Documentação Swagger / OpenAPI:** `http://localhost:3333/api/docs`
- **Especificação OpenAPI:** `http://localhost:3333/api/docs/openapi.yaml`

Para acessar de outro dispositivo na mesma rede local, libere as portas `3333` e `4321` no firewall e acesse `http://IP_DO_SERVIDOR:4321/login`.

---

## Configuração do Google Workspace

O MAILBOX usa duas APIs do Google Workspace via **Service Account** com **Domain-Wide Delegation**:

1. Crie uma **Service Account** no Google Cloud Console e baixe a chave no formato **JSON**.
2. Ative a **Domain Shared Contacts API** e a **Admin SDK API** no projeto do Google Cloud.
3. No Admin Console do Google Workspace (*Segurança → Controles de acesso e dados → Controles de API → Delegação em todo o domínio*), autorize o **Client ID** da Service Account com estes 3 escopos:

```txt
https://www.google.com/m8/feeds
https://www.googleapis.com/auth/admin.directory.group
https://www.googleapis.com/auth/admin.directory.group.member
```

4. Acesse **Configurações (`/settings`)** no MAILBOX, importe o arquivo `.json` da Service Account, informe o domínio e o e-mail do Super Admin, salve (confirmando a senha administrativa) e clique em **Testar conexão real**.

> Segundo a documentação do Google, novos contatos compartilhados do domínio podem levar até 24 horas para aparecer no autocomplete do Gmail e no Google Contatos.

---

## Banco Local (SQLite) e Backups

- Arquivo do banco: `backend/src/database/mailbox.db` (ignorado pelo Git; criado automaticamente em modo WAL com chaves estrangeiras ativas).
- **Migração automática de JSON legado:** se existirem arquivos `.json` antigos em `backend/src/database/`, eles são migrados automaticamente para o SQLite na primeira inicialização.
- **Backups automáticos diários:** salvos em `backend/src/database/backups/` (ignorado pelo Git), mantendo automaticamente os últimos **14 dias**.
- **Download manual e restauração:** disponíveis direto na tela **Configurações (`/settings`)** usando `VACUUM INTO` e protegidos pela senha administrativa. Toda restauração cria antes um backup automático de segurança (`pre-restore`).

---

## Formato CSV (Importação e Exportação)

Tanto a importação quanto a exportação utilizam o mesmo formato de **4 colunas** (aceita `,` ou `;`):

```csv
codigo,nome,email,equipe
101,João Silva,joao.silva@dominio.com.br,Comercial
102,Maria Souza,maria.souza@dominio.com.br,Financeiro
103,Carlos Santos,carlos.santos@dominio.com.br,Operações
```

- **Migração de versão anterior:** se você exportou um CSV de uma versão antiga que possuía a coluna `status`, remova essa coluna antes de importar.
- **Códigos livres:** a coluna `codigo` aceita números, palavras, siglas ou hashes (`101`, `CLI-04`, etc.) e é exibida no Google Workspace como `CODIGO - Nome`.
- **Mesclar vs Substituir:** confira a prévia completa (Diff) antes de confirmar. Se qualquer linha tiver erro de validação, nada é alterado.
- Após importar o CSV, acesse **Sincronização (`/sync`)** para enviar os grupos e contatos ao Google Workspace.

---

## Deploy com Docker e Easypanel

O MAILBOX possui um [`Dockerfile`](Dockerfile) multi-stage que empacota o backend Express e o frontend estático Astro em **um único container** na porta **`3333`** (sem problemas de CORS e com apenas uma URL).

### Subir no Easypanel

1. Crie um novo serviço do tipo **App** no Easypanel.
2. Em **Source**, conecte este repositório GitHub (`Mathz36/mailbox`), branch `main`, método de build **Dockerfile** (`Dockerfile` na raiz).
3. Em **Domains / Port**, configure a porta **`3333`** (healthcheck: `/api/health`).
4. Em **Mounts (Volumes)**, adicione um volume persistente montado em **`/data`** para que o `mailbox.db` e os backups em `/data/backups/` nunca se percam nos redeploys.
5. Em **Environment**, configure no mínimo:
   ```env
   AUTH_USERNAME=admin
   AUTH_PASSWORD=SuaSenhaForte123!
   AUTH_SESSION_SECRET=sua-chave-aleatoria-forte-com-32-ou-mais-caracteres
   # Use true se acessar via dominio HTTPS no Easypanel, ou false se acessar por HTTP puro na rede local
   AUTH_COOKIE_SECURE=true
   WORKSPACE_SYNC_DELAY_MS=1000
   ```
6. Faça o deploy, abra a URL, entre no sistema e configure sua Service Account do Google Workspace direto em **Configurações (`/settings`)**.

### Rodar com Docker Compose

Para rodar com Docker Compose localmente fora do Easypanel, copie `backend/.env.example` para `.env` na raiz do repositório, descomente `env_file` no [`docker-compose.yml`](docker-compose.yml) e execute:

```bash
cp backend/.env.example .env
docker compose up -d --build
```

> Ao usar um serviço **Compose** no Easypanel, mantenha `env_file` comentado e configure todas as variáveis `AUTH_*` direto na aba **Environment** do Easypanel — assim o `docker-compose.yml` nunca sobrescreve suas credenciais.

Acesse em `http://localhost:3333/login` (os dados ficam persistidos no volume Docker `mailbox_data` em `/data`).

---

## Testes, Typecheck e Build

Backend:

```bash
cd backend
npm run typecheck
npm test
npm run build
```

Frontend:

```bash
cd frontend
npm run typecheck
npm run build
```

O GitHub Actions executa automaticamente todas essas validações a cada push e pull request (`.github/workflows/ci.yml`).

---

## Licença

Este projeto está licenciado sob a [Licença MIT](LICENSE).
