# Carteira de Emails

Sistema web para gerenciar contatos, equipes, importação CSV e sincronização com Google Contatos.

## Stack

- Backend: Node.js, Express, TypeScript, Zod e arquivos JSON locais
- Frontend: Astro, TypeScript e Tailwind CSS
- Integração Google: OAuth + Google People API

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
GOOGLE_CONTACTS_PROVIDER=oauth
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3333/api/google/oauth/callback
```

Para sincronizar contatos compartilhados em um Google Workspace, use:

```env
GOOGLE_CONTACTS_PROVIDER=workspace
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
4. Usar o escopo:

```txt
https://www.google.com/m8/feeds
```

5. Ativar a Domain Shared Contacts API no Admin Console.

Frontend:

```env
PUBLIC_API_URL=http://localhost:3333/api
```

## Banco local

Os arquivos JSON de runtime ficam em `backend/src/database`.

Eles são ignorados pelo Git para não versionar contatos, logs ou tokens reais. A aplicação cria os arquivos automaticamente quando necessário.

## CSV

Formato esperado:

```csv
codigo,nome,email,equipe
231,Joao Silva,joao@gmail.com,Comercial
232,Maria Souza,maria@gmail.com,Financeiro
```

Na importação, se qualquer linha tiver erro, a lista antiga é mantida.
