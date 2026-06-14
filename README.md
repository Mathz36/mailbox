# MAILBOX

Sistema web para gerenciar contatos, equipes, importação CSV e sincronização com Google Workspace.

## Stack

- Backend: Node.js, Express, TypeScript, Zod e arquivos JSON locais
- Frontend: Astro, TypeScript e Tailwind CSS
- Integração Google: Google Workspace Shared Contacts e Admin SDK via conta de serviço

## Como rodar

Backend:

```bash
cd backend
npm install
cp .env.example .env
npm run dev
```

Frontend:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev -- --port 4321
```

URLs padrão:

- API: `http://localhost:3333/api`
- Frontend: `http://localhost:4321`

## Variáveis de ambiente

Backend:

```env
PORT=3333
HOST=0.0.0.0
AUTH_USERNAME=Admin
AUTH_PASSWORD=SenhaForte123!
AUTH_SESSION_SECRET=
GOOGLE_WORKSPACE_DOMAIN=dominio.com.br
GOOGLE_WORKSPACE_ADMIN_EMAIL=SenhaForte123!.com.br
GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL=
GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64=
```

O modo Workspace usa a Domain Shared Contacts API. Ele cria/atualiza contatos externos compartilhados com todos os usuários do domínio. Segundo a documentação oficial do Google, esses contatos compartilhados podem levar até 24 horas para aparecer no autocomplete e no gerenciador de contatos.

Configuração Google Workspace necessária:

1. Criar uma Service Account no Google Cloud.
2. Ativar Domain-wide delegation nessa Service Account.
3. No Admin Console do Workspace, autorizar o Client ID da Service Account.
4. Usar os escopos:

```txt
https://www.google.com/m8/feeds
https://www.googleapis.com/auth/admin.directory.group
https://www.googleapis.com/auth/admin.directory.group.member
```

5. Ativar a Domain Shared Contacts API no Admin Console.

Frontend:

```env
PUBLIC_API_URL=http://localhost:3333/api
```

## Banco local

Os arquivos JSON de runtime ficam em `backend/src/database`.

Eles são ignorados pelo Git para não versionar contatos ou logs reais. A aplicação cria os arquivos automaticamente quando necessário.

## CSV

Formato esperado:

```csv
codigo,nome,email,equipe
231,Joao Silva,joao@dominio.com.br,Comercial
232,Maria Souza,maria@dominio.com.br,Financeiro
```

Na importação, se qualquer linha tiver erro, a lista antiga é mantida.


