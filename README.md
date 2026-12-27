# RepoLens / CodeAtlas

**AI-powered repository intelligence for software engineering teams.**

CodeAtlas (repository name: RepoLens) helps developers build a searchable understanding of a GitHub codebase. Connect a repository, index its files and dependencies, then explore architecture, change impact and evidence-backed AI answers without manually navigating every source file.

[Live application](https://repo-lens-sable.vercel.app) · [Documentation](docs/README.md) · [Deployment guide](docs/deployment.md) · [Security](docs/security.md)

## What it does

| Capability | Description |
| --- | --- |
| Authentication | Email/password registration, verification and password recovery, plus GitHub and Google OAuth. |
| Repository intelligence | Connect a GitHub repository, fetch supported source files, track ingestion progress and reindex when needed. |
| Codebase chat | Retrieve relevant code chunks and ask an AI provider for answers with file and line-range evidence. |
| Architecture | Explore parsed symbols, imports and relationships between modules. |
| Change impact | Inspect dependencies and likely downstream effects before changing code. |
| AI insights | Explore codebase metrics, dependency hotspots and repository characteristics. |
| Git intelligence | Explore repository history through the Git integration. |
| Settings | Inspect account and provider configuration. |

The landing page includes illustrative examples. They are not findings about your repository until real ingestion and analysis have completed.

## Architecture

```mermaid
flowchart LR
    U[Browser] --> W[Next.js App Router]
    W --> A[Auth.js]
    A --> P[(PostgreSQL / Neon)]
    W --> H[GitHub API]
    H --> I[Ingestion and parsing]
    I --> P
    I --> V[Chunks and embeddings]
    V --> P
    W --> R[Repository-scoped retrieval]
    R --> P
    R --> L[Gemini / Claude / Ollama]
    W --> E[Resend / SMTP]
```

1. Auth.js authenticates the user and Prisma persists account data; access checks scope repository data to the signed-in user.
2. The GitHub integration obtains repository metadata and supported files. Ingestion extracts symbols and dependency relationships.
3. Code is split into chunks and stored in PostgreSQL. The vector search combines model-scoped similarity with keyword retrieval.
4. The selected AI provider receives retrieved context for codebase questions. Citations are intended to support review, not replace it.
5. The dashboard, chat, architecture and impact views consume repository-scoped API responses.

### Technology stack

| Layer | Implementation |
| --- | --- |
| Web | Next.js 15 App Router, React 19, TypeScript, Tailwind CSS 4 |
| Authentication | Auth.js v5, Prisma adapter, JWT sessions, bcryptjs |
| Database | PostgreSQL 16+, pgvector, Prisma 6, Neon in production |
| AI | Google Gemini (default), Anthropic Claude, local Ollama |
| Email | Resend or SMTP |
| Testing and quality | Vitest, Testing Library, ESLint, Prettier, TypeScript |
| Infrastructure | Docker Compose, GitHub Actions, Vercel |

## Quick start

### Prerequisites

- Node.js 20.9 or newer (22 recommended), pnpm 10.17, Git.
- PostgreSQL with the `vector` extension available. Docker or a Neon database works.
- A GitHub OAuth application for repository access, Google OAuth credentials if using Google sign-in, an AI provider key if required, and an email provider for credential verification.

```bash
git clone https://github.com/Pranjalraj0404/RepoLens.git
cd RepoLens
pnpm install --frozen-lockfile
cp .env.example .env
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`. Fill in `.env` locally; do not commit it. Prisma CLI reads the root `.env` file. Use a dedicated non-production database for development and tests.

Start local infrastructure if not using an existing database:

```bash
docker compose -f infra/compose/compose.yml up -d postgres
```

Set `DATABASE_URL` to `postgresql://postgres:postgres@localhost:5432/codeatlas` for this local Docker configuration only. Then run:

```bash
pnpm db:generate
pnpm db:migrate
pnpm dev
```

Open http://localhost:3000. For an existing environment with committed migrations, use `pnpm db:deploy` rather than generating new migrations. Never run a development reset against a production database.

## Configuration

All secrets are server-side and must be configured through `.env` or your deployment platform's secret manager. The checked-in [`.env.example`](.env.example) contains placeholders only.

| Variable | Required for | Notes |
| --- | --- | --- |
| `DATABASE_URL` | All persistent features | PostgreSQL URL; Neon requires TLS. Paste the raw URL, without literal quote characters, into Vercel. |
| `AUTH_SECRET` | Authentication | Strong random secret, stable across deployments. |
| `TOKEN_ENCRYPTION_KEY` | GitHub token protection | Generate 32 random bytes as 64 hexadecimal characters. Do not casually rotate an in-use key. |
| `AUTH_URL`, `NEXTAUTH_URL` | OAuth and email URLs | Use the canonical app origin, not a deployment-specific URL. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub OAuth/repositories | OAuth app credentials. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth | Web client credentials. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Verification/reset mail | Resend sender must be authorized; production mail should use a verified sending domain. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | Alternative email | Configure SMTP instead of Resend when appropriate. |
| `AI_PROVIDER` | AI chat | `gemini`, `claude`, or `ollama`. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Gemini chat | Model is configurable (e.g. `gemini-2.5-flash`). |
| `ANTHROPIC_API_KEY` | Claude chat | Required when Claude is selected. |
| `OLLAMA_BASE_URL` | Ollama chat | Server must be reachable from the app. |
| `EMBEDDING_PROVIDER` | Code retrieval | Use `ngram-rp` for the current `vector(384)` schema. Gemini embeddings require a matching dimension migration and reindexing. |

Generate secrets locally with Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Use the first result for `AUTH_SECRET`, the second for `TOKEN_ENCRYPTION_KEY`. Store them securely, not in source or shell history shared with others.

### OAuth callbacks

Create separate development and production OAuth clients when practical. Exact callback paths are required:

| Provider | Development | Production |
| --- | --- | --- |
| GitHub | `http://localhost:3000/api/auth/callback/github` | `https://repo-lens-sable.vercel.app/api/auth/callback/github` |
| Google | `http://localhost:3000/api/auth/callback/google` | `https://repo-lens-sable.vercel.app/api/auth/callback/google` |

- **GitHub:** In [developer settings](https://github.com/settings/developers), create an OAuth app, configure its homepage and redirect URI, then add the client ID and secret. The current app requests `read:user user:email repo`; `repo` grants broad private-repository access, not strictly read-only. Review this before authorizing; a least-privilege GitHub App is recommended for wider deployment.
- **Google:** In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), configure Google Auth Platform, create a Web application client, add the exact origin and callback URI, and configure the consent screen. In testing mode, add permitted test users. For broader access, complete the required publishing and verification steps.
- **Account linking:** OAuth sign-in cannot automatically attach to an existing email/password account solely because the email matches. Sign in using the existing method and link accounts through an authenticated flow.

## First-run walkthrough

1. Register using an email address you control, verify the email, and sign in; or use a configured OAuth provider.
2. Select **Connect GitHub Repository**, authorize GitHub as appropriate, and choose one repository.
3. Wait for ingestion to reach its final indexed state. Inspect status and errors; retry reindexing if needed.
4. Open the repository, inspect file/symbol/dependency counts, and explore architecture and impact views.
5. Ask a concrete question such as *How does authentication work, and which files implement it?* Verify the cited source paths before applying any suggestion.

## Application and API map

| Route | Purpose |
| --- | --- |
| `/login`, `/forgot-password`, `/reset-password`, `/verify-email` | Authentication and recovery |
| `/dashboard`, `/repositories`, `/settings` | Workspace and account |
| `/chat`, `/architecture`, `/impact`, `/ai-insights`, `/docs` | Repository intelligence and documentation |
| `GET /api/health` | Public web-process health (not a database or AI readiness guarantee) |
| `GET /api/ai/health` | Authenticated provider availability |
| `/api/auth/*` | Registration, verification, recovery, Auth.js callbacks |
| `/api/github/repositories` | GitHub repository discovery |
| `/api/repositories`, `/api/repositories/[id]` | Repository operations |
| `/api/repositories/[id]/architecture`, `/chat`, `/impact`, `/git`, `/reindex` | Repository-scoped operations |
| `/api/conversations/[id]/messages` | Conversation messages |

See [API notes](docs/api.md) and [database notes](docs/database.md) for deeper details. API responses depend on authentication, repository ownership, and provider availability.

## Project structure

```text
app/                    Marketing, authenticated workspace, and API routes
components/             UI, auth, dashboard, repository, chat and graph views
hooks/                  Client-side React hooks
lib/                    AI providers, ingestion, retrieval, crypto and API guards
services/               Auth.js configuration and Prisma client
prisma/                 Database schema and versioned SQL migrations
infra/compose/          Local PostgreSQL / Redis / application containers
tests/                  Unit and integration tests
docs/                   Architecture, API, database, deployment and security notes
.github/workflows/      Automated CI checks
```

## Quality checks

Run from the repository root:

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

For formatting changes, run `pnpm format` and review the diff. CI provisions an isolated PostgreSQL/pgvector service, generates Prisma, applies migrations, and executes these checks. Keep production credentials out of CI. A green Vercel build does not mean OAuth, database operations, ingestion or AI calls have been tested end to end.

## Deployment to Vercel and Neon

1. Create a Neon project/branch and set its PostgreSQL connection URL as the production `DATABASE_URL` in Vercel.
2. Configure the other secrets, production origin and OAuth callbacks as above. Preview environments should use a separate database and appropriate OAuth callbacks.
3. Install dependencies and generate Prisma. Apply committed migrations with `pnpm db:deploy` from a trusted deployment environment before accepting traffic. The vector extension must be enabled before creating vector columns or indexes.
4. Deploy the `main` branch to Vercel. Redeploy after changing environment variables; old deployments retain their previous settings.
5. Verify production using a test user: registration, received verification email, password sign-in, OAuth callbacks, repository discovery, indexing, AI chat and other views. Check runtime logs for failed requests.

See [deployment guide](docs/deployment.md) for Docker and self-hosted alternatives. For Vercel, background indexing is constrained by serverless execution limits; large repositories may require a durable job worker.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Prisma rejects the database URL | Remove literal wrapping quotes, check the URL starts with `postgresql://`, and verify TLS credentials. |
| `type vector does not exist` | Enable `vector` before applying the embedding migration; use a pgvector-enabled PostgreSQL image. |
| Database tables missing | Apply committed migrations to the correct database and branch; verify migration history. |
| `redirect_uri_mismatch` or `invalid_client` | Check the active OAuth client, exact callback, canonical origin, and redeploy after env changes. |
| Verification email arrives but login fails | Follow the current verification link and inspect the API response. Confirm the account is verified. |
| OAuthAccountNotLinked | Use the account's original sign-in method; link providers in an authenticated session. |
| Indexing or retrieval fails | Inspect the repository status, GitHub token scope, runtime limits, vector dimension and selected embedding model. |
| AI replies fail | Inspect `/api/ai/health`, provider credentials, model availability and quotas. |
| CI fails before tests | Fix the first failure, including existing formatting issues; do not bypass the check. |

## Security and operational notes

- Never commit `.env`, `.env.local`, provider keys, OAuth secrets, private keys, database dumps or local repository copies. Keep `.env.example` free of real credentials.
- Apply migrations without resetting production data. Back up existing databases before schema changes.
- OAuth tokens are intended to be encrypted server-side. Restrict scopes and review provider access. Do not send private code to an AI provider without authorization.
- Treat retrieved repository content and model output as untrusted. Review citations and actual source before implementing a model's recommendation.
- Rotate any exposed credentials through their issuing services and redeploy. Rotating a token encryption key requires a deliberate re-encryption or reauthorization plan.
- This is an evolving project. Confirm individual features against a real indexed repository before relying on them in production.

For design details and contributing context, see [`docs/README.md`](docs/README.md), [`docs/architecture.md`](docs/architecture.md), [`docs/testing.md`](docs/testing.md), and [`docs/security.md`](docs/security.md).
