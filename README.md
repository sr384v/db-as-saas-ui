# DB-as-a-SaaS UI

React, TypeScript, and Vite frontend for the DB-as-a-SaaS API. Users sign in with Keycloak. Platform administrators create tenants and assign an existing Keycloak account by verified email; tenant owners provision PostgreSQL instances and manage logical databases.

The UI never receives or stores the API's administrator key. It uses a Keycloak access token in memory and calls the API with `Authorization: Bearer`.

## Requirements

- Node.js 20.19+ and npm
- Docker Desktop with Docker Compose
- The `db-as-saas-api` repository and a reachable PostgreSQL control-plane database
- A Kubernetes cluster configured for the API if you want to actually provision instances

## Run locally on Windows

Open three PowerShell terminals: one for Keycloak, one for the API, and one for the UI.

### 1. Start local Keycloak

From `db-as-saas-ui`, set a local-only bootstrap admin password and start Keycloak:

```powershell
$env:KC_BOOTSTRAP_ADMIN_USERNAME = "local-admin"
$env:KC_BOOTSTRAP_ADMIN_PASSWORD = Read-Host "Enter a local-only Keycloak admin password"
docker compose up -d keycloak
Remove-Item Env:KC_BOOTSTRAP_ADMIN_USERNAME
Remove-Item Env:KC_BOOTSTRAP_ADMIN_PASSWORD
```

The development realm `db-saas` is imported with two users:

- `platform-admin` has the `platform-admin` realm role and email `platform-admin@db-as-saas.local`.
- `tenant-owner` has email `tenant-owner@db-as-saas.local`.

No user passwords are committed in this repository. Open `http://localhost:8081`, sign in to the Keycloak admin console with the bootstrap credentials, switch to the `db-saas` realm, and set a non-temporary password for both users under **Users → Credentials**. Ensure their email addresses are marked verified. The UI's Keycloak client is public and uses Authorization Code + PKCE; do not add a client secret to the frontend.

### 2. Configure and run the API

From `db-as-saas-api`:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Set `DATABASE_URL` to your control-plane PostgreSQL database. For this local UI/Keycloak setup, configure:

```dotenv
KEYCLOAK_ISSUER_URL=http://localhost:8081/realms/db-saas
KEYCLOAK_AUDIENCE=db-as-saas-api
CORS_ALLOWED_ORIGINS=http://localhost:5173
```

Set Kubernetes access and other provisioning settings as described in the [API README](../db-as-saas-api/README.md). Then install dependencies and start the API:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
uvicorn db_as_saas.app:app --reload --host 127.0.0.1 --port 8282
```

The existing `ADMIN_API_KEY` remains available for scripts; the UI authenticates using Keycloak and does not send that key.

### 3. Run the UI

From `db-as-saas-ui`:

```powershell
Copy-Item .env.example .env.local
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite reads `.env.local`; it is ignored by Git. The defaults point to the local API and Keycloak URLs above.

## First tenant sign-in

1. Sign in as `platform-admin`.
2. In **Tenant administration**, create a tenant and enter `tenant-owner@db-as-saas.local` as the existing owner's email.
3. Sign out and sign in as `tenant-owner`.
4. On that user's first API request, the API verifies the Keycloak `email_verified` claim and links the immutable Keycloak subject to the tenant. A matching but unverified email does not grant access.
5. Create an instance by choosing a name, PostgreSQL version, initial database, pod size, and `HA` or `SINGLE` availability. The UI polls the asynchronous provisioning operation and displays failures returned by the API.
6. Once available, add logical databases. Use **Reveal credentials** only when ready to save the one-time password; the UI does not put credentials in browser storage.

The API currently permits one tenant membership per Keycloak user. A user's tenant membership is determined by the API, never by a tenant ID supplied by the browser.

## Build and lint

```powershell
npm run build
npm run lint
```

## Configuration and security notes

- `VITE_API_BASE_URL` defaults to `http://127.0.0.1:8282`; `VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM`, and `VITE_KEYCLOAK_CLIENT_ID` are frontend configuration. Vite variables are public; never put secrets in them.
- Configure the API's `KEYCLOAK_ISSUER_URL` and `KEYCLOAK_AUDIENCE` to match the access token's issuer and audience. The imported realm adds `db-as-saas-api` as an access-token audience.
- Configure `CORS_ALLOWED_ORIGINS` to the exact UI origin. Do not use wildcard origins for a deployed service.
- The included Docker Compose Keycloak setup uses `start-dev` and is for local development only. Use TLS and production Keycloak settings for deployment.
- The UI does not implement database networking, backups/restore, quotas, post-create resizing, or password rotation; see the API README for service limitations.
