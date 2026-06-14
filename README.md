# MAILBOX

Sistema web para gerenciar contatos, equipes, importacao CSV e sincronizacao com Google Workspace.

## Stack

- Backend: Node.js, Express, TypeScript, Zod e arquivos JSON locais
- Frontend: Astro, TypeScript e Tailwind CSS
- Google: Google Workspace Shared Contacts e Admin SDK via conta de servico

## Requisitos

- Node.js 20+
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
AUTH_PASSWORD=SenhaForte123!
AUTH_SESSION_SECRET=coloque-um-segredo-forte-aqui

GOOGLE_WORKSPACE_DOMAIN=dominio.com.br
GOOGLE_WORKSPACE_ADMIN_EMAIL=SenhaForte123!.com.br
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

5. Ativar a Domain Shared Contacts API no Admin Console.

## Banco local

Os arquivos JSON de runtime ficam em:

```txt
backend/src/database
```

Eles sao ignorados pelo Git para nao versionar contatos ou logs reais.

A aplicacao cria os arquivos automaticamente quando necessario.

## CSV

Formato esperado:

```csv
codigo,nome,email,equipe
231,Joao Silva,joao@dominio.com.br,Comercial
232,Maria Souza,maria@dominio.com.br,Financeiro
```

Na importacao, se qualquer linha tiver erro, a lista antiga e mantida.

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
