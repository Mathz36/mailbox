# MAILBOX

Sistema web para gerenciar contatos, equipes, importacao CSV e sincronizacao com Google Workspace.

## Stack

- Backend: Node.js 22+, Express, TypeScript, Zod e SQLite local (`node:sqlite`)
- Frontend: Astro, TypeScript e Tailwind CSS
- Google: Google Workspace Shared Contacts e Admin SDK via conta de servico

## Requisitos

- Node.js 22+ (suporte nativo a `node:sqlite`)
- npm
- Acesso ao Google Cloud e ao Admin Console do Google Workspace
- Portas liberadas na maquina que vai hospedar o app:
  - `3333` para o backend
  - `4321` para o frontend

## Clonar o projeto

```bash
git clone <URL_DO_REPOSITORIO>
cd mailbox
```

## Instalar dependencias

Backend:

```bash
cd backend
npm install
```

Frontend:

```bash
cd frontend
npm install
```

## Configurar o backend

Arquivo:

```txt
backend/.env
```

Crie o arquivo a partir do exemplo:

```bash
cd backend
copy .env.example .env
```

No Windows PowerShell, se preferir:

```powershell
Copy-Item .env.example .env
```

Exemplo de configuracao:

```env
PORT=3333
HOST=0.0.0.0

AUTH_USERNAME=Admin
AUTH_PASSWORD=SenhaForte123!@#
AUTH_SESSION_SECRET=sua-chave-secreta-muito-forte-aqui

GOOGLE_WORKSPACE_DOMAIN=dominio.com.br
GOOGLE_WORKSPACE_ADMIN_EMAIL=admin@dominio.com.br
GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL=
GOOGLE_WORKSPACE_PRIVATE_KEY=
GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64=
```

Observacoes:

- `HOST=0.0.0.0` permite que o backend seja acessado por outros dispositivos na rede.
- `AUTH_USERNAME` e `AUTH_PASSWORD` definem o login fixo do MAILBOX.
- `AUTH_SESSION_SECRET` assina o cookie de sessao. Use um valor forte e diferente do exemplo.
- Use `GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64` se quiser evitar problemas com quebras de linha da chave privada.

## Configurar o frontend

Arquivo:

```txt
frontend/.env
```

Crie o arquivo a partir do exemplo:

```bash
cd frontend
copy .env.example .env
```

No Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Exemplo para rodar na propria maquina:

```env
PUBLIC_API_URL=http://localhost:3333/api
```

Exemplo para acessar por outro dispositivo na rede:

```env
PUBLIC_API_URL=http://192.168.1.8:3333/api
```

Troque `192.168.1.8` pelo IP da maquina onde o backend esta rodando.

## Rodar em desenvolvimento

Terminal 1, backend:

```bash
cd backend
npm run dev
```

Terminal 2, frontend:

```bash
cd frontend
npm run dev -- --port 4321
```

URLs padrao:

```txt
Backend:  http://localhost:3333/api
Frontend: http://localhost:4321
Login:    http://localhost:4321/login
```

Para outro dispositivo na mesma rede:

```txt
Frontend: http://IP_DA_MAQUINA:4321
Backend:  http://IP_DA_MAQUINA:3333/api
Health:   http://IP_DA_MAQUINA:3333/api/health
```

## Trocar de maquina ou IP

Hoje, se o app estiver usando o IP `192.168.1.8`, esse IP pode mudar quando o sistema for para outra maquina.

Quando isso acontecer, siga estes passos.

### 1. Descobrir o novo IP

Na nova maquina, rode:

```powershell
ipconfig
```

Procure o IPv4 da rede local, por exemplo:

```txt
192.168.1.25
```

### 2. Alterar a URL da API no frontend

Arquivo:

```txt
frontend/.env
```

Antes:

```env
PUBLIC_API_URL=http://192.168.1.8:3333/api
```

Depois:

```env
PUBLIC_API_URL=http://NOVO_IP:3333/api
```

Exemplo:

```env
PUBLIC_API_URL=http://192.168.1.25:3333/api
```

### 3. Conferir o backend

Arquivo:

```txt
backend/.env
```

Normalmente nao precisa trocar o IP aqui. Mantenha:

```env
PORT=3333
HOST=0.0.0.0
```

### 4. Liberar firewall na nova maquina

Libere as portas:

```txt
3333
4321
```

Em rede privada, permita o Node.js no Firewall do Windows.

### 5. Reiniciar backend e frontend

Depois de alterar o IP no `frontend/.env`, reinicie os dois processos:

```bash
cd backend
npm run dev
```

```bash
cd frontend
npm run dev -- --port 4321
```

### 6. Testar

No navegador da propria maquina:

```txt
http://localhost:3333/api/health
http://localhost:4321/login
```

Em outro dispositivo da rede:

```txt
http://NOVO_IP:3333/api/health
http://NOVO_IP:4321/login
```

Se o frontend abrir, mas a API aparecer offline, confira:

- `frontend/.env`
- firewall da nova maquina
- se o backend esta rodando
- se `HOST=0.0.0.0` esta no `backend/.env`

## Google Workspace

O MAILBOX usa a Domain Shared Contacts API para criar/atualizar contatos externos compartilhados com todos os usuarios do dominio.

As operacoes de criar, editar e excluir um contato sao aplicadas primeiro no diretorio compartilhado e no grupo da equipe. O JSON local so e alterado depois que o Workspace confirma todas as etapas. Se a API estiver indisponivel, o contato nao existir no diretorio ou sua associacao com a equipe atual nao existir no grupo, a operacao e cancelada e a interface apresenta o erro.

Na tela **Sincronizacao**, o botao **Importar contatos do diretorio** atualiza o JSON local para refletir o estado atual desses contatos compartilhados. A importacao inclui contatos novos, atualiza os existentes pelo e-mail e remove do JSON os que foram excluidos externamente. Ela consulta somente os grupos correspondentes as equipes ja cadastradas no MAILBOX e associa os membros encontrados; outros grupos do dominio nao sao importados. Contatos sem grupo conhecido e contatos criados sem uma equipe informada sao vinculados automaticamente a equipe local **SEM-EQUIPE**, que nao cria nem sincroniza um grupo no Workspace. Enderecos do proprio dominio configurado em `GOOGLE_WORKSPACE_DOMAIN` sao ignorados.

Segundo a documentacao do Google, contatos compartilhados podem levar ate 24 horas para aparecer no autocomplete e no gerenciador de contatos.

Configuracao necessaria:

1. Criar uma Service Account no Google Cloud.
2. Ativar Domain-wide delegation nessa Service Account.
3. No Admin Console do Workspace, autorizar o Client ID da Service Account.
4. Autorizar os escopos:

```txt
https://www.google.com/m8/feeds
https://www.googleapis.com/auth/admin.directory.group
https://www.googleapis.com/auth/admin.directory.group.member
```

Os dois ultimos escopos sao necessarios para sincronizar equipes com Grupos do Google Workspace.

5. Ativar a Domain Shared Contacts API no Admin Console.

## Documentacao da API

A especificacao OpenAPI esta em:

```txt
docs/openapi.yaml
```

Ela documenta rotas, parametros, payloads, respostas e autenticacao por cookie `mailbox_session`.

Com o backend rodando, a documentacao tambem fica online em Swagger UI:

```txt
http://localhost:3333/api/docs
```

Na rede local:

```txt
http://IP_DA_MAQUINA:3333/api/docs
```

O arquivo OpenAPI tambem pode ser acessado por URL:

```txt
http://localhost:3333/api/docs/openapi.yaml
```

No `docs/openapi.yaml`, o servidor esta configurado como `/api`. Isso faz a documentacao usar automaticamente o mesmo host/IP/dominio pelo qual ela foi aberta, evitando atualizar IP manualmente dentro da especificacao.

## Banco local (SQLite)

O banco de dados local fica em um unico arquivo SQLite:

```txt
backend/src/database/mailbox.db
```

- Ignorado pelo Git para nao versionar contatos ou logs reais.
- Criado automaticamente na primeira execucao (com `WAL` e chaves estrangeiras ativadas).
- Se existirem arquivos `.json` antigos na pasta `backend/src/database/`, eles sao migrados automaticamente para o SQLite na primeira inicializacao.
- Logs de sincronizacao e importacao possuem retencao automatica de **90 dias**.
- **Configuracoes criptografadas:** as credenciais do Google Workspace podem ser cadastradas direto pela tela **Configuracoes** (`/settings`, com upload do `.json` da Service Account, chave privada criptografada com **AES-256-GCM** usando `AUTH_SESSION_SECRET` e fallback automatico para o `.env`).
- **Backups:** o servidor gera automaticamente 1 backup diario consistente (`VACUUM INTO`) em `backend/src/database/backups/` mantendo os ultimos 14 dias; tambem e possivel baixar, gerar e restaurar backups `.db` direto pela tela **Configuracoes** (exigindo a senha administrativa). Ao restaurar em outro servidor, mantenha o mesmo `AUTH_SESSION_SECRET` no `.env` para preservar as credenciais do Google descriptografaveis (ou reenvie o `.json` na tela Configuracoes).

## CSV (Importacao e Exportacao)

Formato esperado (4 colunas — identico na importacao e exportacao, aceita `,` ou `;`):

```csv
codigo,nome,email,equipe
101,João Silva,joao.silva@dominio.com.br,Comercial
102,Maria Souza,maria.souza@dominio.com.br,Financeiro
103,Carlos Santos,carlos.santos@dominio.com.br,Operações
```

- **Migracao de versoes antigas:** caso tenha um CSV exportado anteriormente com a coluna `status`, remova essa coluna antes de importar.
- **Previa (Diff):** antes de confirmar a importacao, a tela exibe exatamente quantos contatos serao adicionados, alterados ou removidos.
- **Mesclar (merge):** adiciona novos e atualiza existentes (pelo e-mail), mantendo os demais contatos ja cadastrados.
- **Substituir (replace):** substitui toda a lista local pelo CSV.
- Na importacao, se qualquer linha tiver erro, a lista antiga e mantida.
- A importacao atualiza apenas o banco local; depois acesse **Sincronizacao** para enviar ao Google Workspace pela fila sequencial (`WORKSPACE_SYNC_DELAY_MS`).

## Equipes e Transferencia

Equipes agrupam contatos e sincronizam com **Grupos do Google Workspace**.

**Importante**: Equipes criam **Grupos** (Groups) no Google Workspace, não labels tradicionais de contatos. Todos os contatos e equipes no MAILBOX são sempre ativos (desligamento = exclusão).

- **Transferir contatos:** na tela de Equipes, você pode transferir todos os contatos de uma equipe para outra (remove do grupo antigo e adiciona no novo no Google Workspace, um por vez, com progresso em tempo real e opção de excluir a equipe antiga com confirmação dupla).
- **Excluir equipe:** o sistema verifica membros locais e no Google Workspace, lista-os em um alerta e remove **somente o grupo** (nunca exclui os contatos/membros; contatos locais são movidos para `SEM-EQUIPE`).
- Equipes nao podem ser editadas.

## Build

Backend:

```bash
cd backend
npm run build
```

Frontend:

```bash
cd frontend
npm run build
```
