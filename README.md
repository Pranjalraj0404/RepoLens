<div align="center">

# RepoLens (CodeAtlas)

**Evidence-backed AI repository intelligence for software engineering teams.**

Connect a GitHub repository, parse its symbols and dependency graph, index semantic code chunks into PostgreSQL + `pgvector`, and ask natural-language questions grounded in verified file and line-range citations.

[![Live Demo](https://img.shields.io/badge/Live_Demo-repo--lens--sable.vercel.app-000000?style=flat-square&logo=vercel)](https://repo-lens-sable.vercel.app)
![Next.js 15](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=nextdotjs)
![React 19](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Prisma 6](https://img.shields.io/badge/Prisma-6-2D3748?style=flat-square&logo=prisma)
![PostgreSQL + pgvector](https://img.shields.io/badge/PostgreSQL_16-pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Auth.js v5](https://img.shields.io/badge/Auth.js-v5-7B3FE4?style=flat-square)
![Vitest](https://img.shields.io/badge/Vitest-3-6E9F18?style=flat-square&logo=vitest&logoColor=white)

[Live App](https://repo-lens-sable.vercel.app) · [Quick Start](#quick-start) · [Architecture](#architecture) · [API Reference](#api-reference) · [Deployment](#deployment) · [Security](#security)

</div>

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Quick Start](#quick-start)
- [Environment Configuration](#environment-configuration)
- [OAuth Setup](#oauth-setup)
- [API Reference](#api-reference)
- [Database Schema](#database-schema)
- [Testing & Quality Checks](#testing--quality-checks)
- [Deployment](#deployment)
- [Security](#security)
- [Known Limitations & Roadmap](#known-limitations--roadmap)
- [Troubleshooting](#troubleshooting)
- [Documentation Notes](#documentation-notes)

---

## Overview

**RepoLens** (package name: `codeatlas`) is a full-stack Next.js 15 App Router application that turns GitHub repositories into queryable engineering knowledge bases.

Instead of blindly pasting snippets into a generic LLM chat, RepoLens ingests your repository's source tree, extracts symbols and import relationships (TypeScript/JavaScript via the TypeScript compiler AST; Java via line-based parser), chunks and embeds the code into PostgreSQL (`pgvector`), and retrieves context through **Reciprocal Rank Fusion (RRF)** combining cosine vector similarity and PostgreSQL full-text search. Answers cite verified retrieved chunks and line ranges—and fall back explicitly when evidence is insufficient.

---

## Features

| Capability                         |   Status    | Implementation Details                                                                                                                                                                                                            |
| :--------------------------------- | :---------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Authentication**                 | Implemented | Auth.js v5 (JWT sessions, Prisma adapter), email/password signup with `bcryptjs`, email verification, password reset, and optional GitHub & Google OAuth (`services/auth.ts`, `app/api/auth/*`).                                  |
| **GitHub Integration & Ingestion** | Implemented | Fetches repository lists, Git trees, and blobs with concurrency control (`8` workers), SHA-based incremental comparison, ignore rules, and atomic Prisma swaps (`lib/github.ts`, `lib/ingestion/ingest.ts`).                      |
| **Code Parsing**                   | Implemented | **TypeScript / JavaScript** (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`) parsed via TypeScript compiler AST with regex fallback; **Java** (`.java`) parsed via keyword-guarded line parser (`lib/ingestion/parser.ts`).         |
| **Hybrid Retrieval (RAG)**         | Implemented | Model-scoped `pgvector` cosine similarity + PostgreSQL `to_tsvector`/`ts_rank_cd` full-text search merged with **Reciprocal Rank Fusion (RRF, `k=60`)** (`lib/ai/vector-search.ts`).                                              |
| **Streaming Codebase Chat**        | Implemented | SSE-streaming multi-turn Q&A with persisted conversations/messages, confidence scoring, and **verified citation extraction** validated against retrieved `chunkId`s (`lib/ai/rag.ts`, `app/api/repositories/[id]/chat/route.ts`). |
| **Tool-Using AI Agent**            | Implemented | Controlled agent loop (max `5` tool rounds) with repository-isolated tools: `searchCode`, `getFile`, `findDependencies`, `searchCommits`, `analyzeImpact` (`lib/ai/agent.ts`).                                                    |
| **Architecture View**              | Implemented | Repository dependency graph API and explorer exposing files, extracted symbols, languages, and import edges (`app/api/repositories/[id]/architecture/route.ts`).                                                                  |
| **Change Impact Analysis**         | Implemented | Multi-hop BFS transitive dependency analysis with cycle detection (DFS) in `lib/ingestion/graph.ts`, REST impact endpoint, and agent tool integration.                                                                            |
| **Git Intelligence**               | Implemented | Live GitHub commit history, file-scoped commit filtering, and commit diff metadata (`app/api/repositories/[id]/git/route.ts`).                                                                                                    |
| **Token Encryption at Rest**       | Implemented | AES-256-GCM encryption (`enc:v1:`) for persisted OAuth tokens using `TOKEN_ENCRYPTION_KEY` (falling back to `AUTH_SECRET`) (`lib/crypto.ts`).                                                                                     |
| **Multi-Provider AI**              | Implemented | Switchable LLM backend via `AI_PROVIDER`: **Google Gemini** (default), **Anthropic Claude**, or local **Ollama** (`lib/ai/providers/*`).                                                                                          |
| **Email Delivery**                 | Implemented | Resend API priority, custom SMTP, Gmail App Password SMTP, and Ethereal fallback for local development (`lib/email.ts`).                                                                                                          |

---

## Architecture

```mermaid
flowchart TB
    Browser["Browser (React 19 UI)"] --> NextApp["Next.js 15 App Router"]
    NextApp --> Auth["Auth.js v5 (JWT + Prisma Adapter)"]
    NextApp --> API["Route Handlers (/api/**)"]

    API --> Crypto["AES-256-GCM Token Crypto"]
    API --> GitHub["GitHub REST API"]
    API --> Ingestion["Ingestion Pipeline"]
    API --> RAG["RAG & Agent Orchestrator"]
    API --> Email["Resend / SMTP"]

    Ingestion --> Parser["TS Compiler AST / Java Parser"]
    Parser --> Chunker["Semantic Code Chunker"]
    Chunker --> Embed["Embeddings (ngram-rp / Gemini (384-d))"]
    Embed --> PG[("PostgreSQL 16 + pgvector")]

    RAG --> Search["Hybrid Search (pgvector + FTS + RRF)"]
    Search --> PG
    RAG --> LLM["Gemini / Claude / Ollama"]

    Auth --> PG
    Crypto --> PG
```

### Indexing & Q&A Flow

1. **Discover & Filter** — Fetches the repository tree for the default branch, skipping ignored directories (`node_modules`, `.next`, `dist`, `build`, `target`, `.venv`, etc.), files over `512 KB`, and capping at `10,000` files per repository (`lib/ingestion/ignore.ts`).
2. **Parse & Resolve** — Extracts classes, functions, methods, interfaces, types, imports, and exports (`lib/ingestion/parser.ts`) and resolves internal import edges (`lib/ingestion/dependencies.ts`).
3. **Chunk & Embed** — Splits source files into semantic, SHA-256-deduplicated chunks (`lib/ai/chunker.ts`), computes embeddings, and atomically swaps repository records inside a Prisma transaction (`lib/ingestion/ingest.ts`).
4. **Retrieve & Cite** — Runs model-scoped vector similarity and PostgreSQL full-text search, fuses rankings via RRF, builds a token-budgeted context, streams the answer over SSE, and validates every citation against the retrieved chunks (`lib/ai/rag.ts`).

---

## Tech Stack

| Layer                 | Technologies                                                                                           |
| :-------------------- | :----------------------------------------------------------------------------------------------------- |
| **Framework**         | Next.js 15 (`App Router`), React 19, TypeScript 5.9                                                    |
| **Styling & UI**      | Tailwind CSS 4, Radix UI, Framer Motion, Lucide Icons, `class-variance-authority`                      |
| **Authentication**    | Auth.js v5 (`next-auth@5.0.0-beta.32`), `@auth/prisma-adapter`, `bcryptjs`                             |
| **Database & Search** | PostgreSQL 16+, `pgvector`, Prisma 6 (Neon supported for production)                                   |
| **AI & Embeddings**   | `@google/generative-ai` (Gemini), `@anthropic-ai/sdk` (Claude), Ollama REST, built-in `ngram-rp` 384-d |
| **Email**             | Resend (`resend`), Nodemailer (`nodemailer`)                                                           |
| **Testing & Tooling** | Vitest 3, Testing Library, jsdom, ESLint 9, Prettier 3                                                 |
| **Deployment & CI**   | Docker (multi-stage Node 22 Alpine), Docker Compose, GitHub Actions, Vercel                            |

---

## Project Structure

```text
RepoLens/
├── app/
│   ├── (auth)/                  # /login, /forgot-password, /reset-password, /verify-email
│   ├── (dashboard)/             # /dashboard, /repositories, /chat, /architecture, /impact, /ai-insights, /settings
│   ├── (marketing)/             # Landing page, /docs, /contact, /privacy
│   ├── api/
│   │   ├── ai/health/           # Authenticated AI provider readiness check
│   │   ├── auth/                # Auth.js callbacks, signup, verify, resend, forgot/reset password
│   │   ├── conversations/[id]/  # Persisted conversation messages
│   │   ├── github/repositories/ # GitHub repository discovery
│   │   ├── health/              # Public web-process health check
│   │   ├── repositories/        # CRUD + [id]/{architecture,chat,git,impact,reindex}
│   │   └── user/delete/         # Account deletion
│   ├── globals.css
│   └── layout.tsx
├── components/                  # UI primitives, auth forms, dashboard, chat, architecture, impact, insights, marketing
├── hooks/                       # Client React hooks (use-cookie-consent)
├── lib/
│   ├── ai/
│   │   ├── providers/           # Gemini, Claude, Ollama adapters + factory
│   │   ├── agent.ts             # Controlled 5-tool AI agent loop
│   │   ├── chunker.ts           # Semantic code chunking + SHA-256 dedup
│   │   ├── embed-repository.ts  # Repository embedding runner
│   │   ├── embeddings.ts        # ngram-rp and opt-in Gemini embeddings (both 384-d)
│   │   ├── rag.ts               # Streaming/non-streaming RAG pipeline + verified citations
│   │   ├── system-prompts.ts    # Evidence-grounded system prompts + context budgeting
│   │   └── vector-search.ts     # Hybrid pgvector + full-text retrieval with RRF
│   ├── ingestion/               # ignore.ts, parser.ts, dependencies.ts, graph.ts, ingest.ts, runner.ts
│   ├── crypto.ts                # AES-256-GCM token encryption/decryption (enc:v1:)
│   ├── email.ts                 # Resend / SMTP / Ethereal mail transport
│   ├── env.ts                   # Centralized env helpers & AI config validation
│   ├── github.ts                # GitHub REST client + token retrieval
│   └── rate-limit.ts            # In-memory sliding-window rate limiter
├── prisma/
│   ├── schema.prisma            # Auth.js + Repository + CodeChunk + Embedding + Conversation models
│   ├── enable-pgvector.sql      # Helper SQL to enable pgvector
│   └── migrations/              # Versioned SQL migrations (incl. vector & passwordHash)
├── services/                    # auth.config.ts, auth.ts, db.ts (Prisma client)
├── tests/                       # Unit, component, integration & RAG evaluation tests
├── infra/compose/compose.yml    # Local PostgreSQL (pgvector), Redis, and optional full-stack container
├── .github/workflows/ci.yml     # Automated lint, format, typecheck, test, build with pgvector service
├── Dockerfile                   # Multi-stage standalone production image
└── middleware.ts                # Edge-safe route protection for dashboard routes
```

---

## Quick Start

### Prerequisites

- **Node.js** `>= 20.9.0` (Node 22 recommended — matches CI and Docker)
- **pnpm** `10.17.0`
- **PostgreSQL 16+** with the **`pgvector`** (`vector`) extension enabled (local Docker or [Neon](https://neon.tech))
- **Git**

### 1. Clone & install

```bash
git clone https://github.com/Pranjalraj0404/RepoLens.git
cd RepoLens
pnpm install --frozen-lockfile
```

### 2. Configure environment variables

```bash
cp .env.example .env
# PowerShell:
# Copy-Item .env.example .env
```

Generate strong secrets using Node.js:

```bash
# AUTH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# TOKEN_ENCRYPTION_KEY (64 hex chars / 32 bytes)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Fill in `.env` with your `DATABASE_URL`, `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, and optional OAuth / AI / email credentials. See [Environment Configuration](#environment-configuration) below.

### 3. Start PostgreSQL with `pgvector`

```bash
docker compose -f infra/compose/compose.yml up -d postgres
```

Local connection string:

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/codeatlas"
```

### 4. Generate Prisma client & apply migrations

```bash
pnpm db:generate
pnpm db:migrate     # local development
# or for existing/production databases:
pnpm db:deploy
```

### 5. Run the development server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

> **Full-stack Docker option:** Build and run the app, PostgreSQL, and Redis together via:
>
> ```bash
> docker compose -f infra/compose/compose.yml --profile full up -d --build
> ```
>
> Note: `infra/compose/compose.yml` loads `../../.env.local` for the `app` service.

---

## Environment Configuration

All credentials are strictly server-side. Never commit `.env` or `.env.local`.

### Core & Security

| Variable               |  Required   | Default / Format        | Purpose                                                                                                                       |
| :--------------------- | :---------: | :---------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`         |     Yes     | `postgresql://...`      | PostgreSQL connection URL (with `sslmode=require` on Neon). Do not wrap in literal quotes inside Vercel env UI.               |
| `AUTH_SECRET`          |     Yes     | 32-byte base64          | Auth.js JWT signing secret; also fallback key for token encryption.                                                           |
| `TOKEN_ENCRYPTION_KEY` | Recommended | 64 hex chars            | Dedicated AES-256-GCM key for encrypting stored OAuth tokens (`lib/crypto.ts`). Do not rotate casually without re-encryption. |
| `AUTH_URL`             | Recommended | `http://localhost:3000` | Canonical application origin used by Auth.js and email links.                                                                 |
| `NEXTAUTH_URL`         |  Fallback   | `http://localhost:3000` | Fallback origin if `AUTH_URL` is unset.                                                                                       |

### OAuth Providers

OAuth providers are dynamically enabled in `services/auth.config.ts` only when both client ID and secret are configured.

| Variable                                   | Purpose                                                                            |
| :----------------------------------------- | :--------------------------------------------------------------------------------- |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub OAuth sign-in and repository ingestion (`read:user user:email repo` scope). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth sign-in.                                                              |

### Email (Verification & Password Reset)

Delivery priority in `lib/email.ts`: **Resend** → **Custom SMTP** → **Gmail SMTP** → **Ethereal** (dev-only fallback).

| Variable                     | Purpose                                                                         |
| :--------------------------- | :------------------------------------------------------------------------------ |
| `RESEND_API_KEY`             | Resend API key (recommended).                                                   |
| `EMAIL_FROM`                 | Sender header (e.g. `CodeAtlas <noreply@yourdomain.com>`).                      |
| `SMTP_HOST`, `SMTP_PORT`     | Custom SMTP host and port (`465` enables TLS; default `587`).                   |
| `SMTP_USER`, `SMTP_PASSWORD` | SMTP credentials (or Gmail address + App Password when `SMTP_HOST` is omitted). |

### AI & Embeddings

| Variable                 | Default                    | Purpose                                                                        |
| :----------------------- | :------------------------- | :----------------------------------------------------------------------------- |
| `AI_PROVIDER`            | `gemini`                   | Active LLM provider: `gemini`, `claude`, or `ollama`.                          |
| `GEMINI_API_KEY`         | —                          | Required when `AI_PROVIDER=gemini` or using Gemini embeddings.                 |
| `GEMINI_MODEL`           | `gemini-2.5-flash`         | Gemini chat model identifier.                                                  |
| `ANTHROPIC_API_KEY`      | —                          | Required when `AI_PROVIDER=claude`.                                            |
| `CLAUDE_MODEL`           | `claude-sonnet-4-20250514` | Anthropic Claude model identifier.                                             |
| `OLLAMA_BASE_URL`        | `http://localhost:11434`   | Reachable local/remote Ollama server URL.                                      |
| `OLLAMA_CHAT_MODEL`      | `llama3.1`                 | Ollama chat model name.                                                        |
| `OLLAMA_EMBEDDING_MODEL` | `nomic-embed-text`         | Ollama embedding model name.                                                   |
| `EMBEDDING_PROVIDER`     | `ngram-rp`                 | Local vectors by default; set to `gemini` explicitly to use Google embeddings. |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001`     | Gemini embedding model requested at 384 dimensions.                            |

> **Embedding compatibility:** Both providers produce 384 dimensions to match pgvector. Keep `EMBEDDING_PROVIDER=ngram-rp` for local vectors, or explicitly opt in to Gemini and re-index the repository after switching models. If Gemini fails, indexing automatically generates local vectors for the remainder of the operation. Each vector is stored with its actual model label; searches compare vectors only within the same model and retain keyword retrieval. Local embeddings provide code-text similarity, not Gemini's semantic quality. Gemini chat still requires an active API key.

---

## OAuth Setup

Configure exact redirect URIs for each provider:

| Provider   | Local Development                                | Production                                                    |
| :--------- | :----------------------------------------------- | :------------------------------------------------------------ |
| **GitHub** | `http://localhost:3000/api/auth/callback/github` | `https://repo-lens-sable.vercel.app/api/auth/callback/github` |
| **Google** | `http://localhost:3000/api/auth/callback/google` | `https://repo-lens-sable.vercel.app/api/auth/callback/google` |

- **GitHub:** Register an OAuth App in [GitHub Developer Settings](https://github.com/settings/developers). RepoLens requests `read:user user:email repo` so it can list and ingest private repositories as well as public ones.
- **Google:** Create a Web Application OAuth client in [Google Cloud Console](https://console.cloud.google.com/apis/credentials) with the authorized origin and callback URI above.
- **Token persistence:** `services/auth.ts` updates encrypted `access_token`, `refresh_token`, and `scope` on every sign-in event so re-authenticating to grant repository scopes refreshes the stored credentials.

---

## API Reference

All repository and AI health routes require an authenticated session and enforce ownership scoping (`userId`).

| Method & Endpoint                         |   Auth   | Description                                                                      |
| :---------------------------------------- | :------: | :------------------------------------------------------------------------------- |
| `GET /api/health`                         |  Public  | Web-process liveness check (`{ status: "ok", service: "codeatlas-web" }`).       |
| `GET /api/ai/health`                      | Required | Reports configured AI provider name and availability.                            |
| `POST /api/auth/signup`                   |  Public  | Register a new email/password account and send verification email.               |
| `GET /api/auth/verify-email`              |  Public  | Verify email token and activate credential login.                                |
| `POST /api/auth/resend-verification`      |  Public  | Resend email verification link.                                                  |
| `POST /api/auth/forgot-password`          |  Public  | Send password reset email.                                                       |
| `POST /api/auth/reset-password`           |  Public  | Reset password using a valid token.                                              |
| `GET/POST /api/auth/[...nextauth]`        |  Public  | Auth.js v5 handlers (OAuth callbacks, session, sign-in/out).                     |
| `GET /api/github/repositories`            | Required | List repositories accessible via the user's encrypted GitHub token.              |
| `GET /api/repositories`                   | Required | List connected repositories for the signed-in user.                              |
| `POST /api/repositories`                  | Required | Connect a GitHub repository and queue ingestion.                                 |
| `GET /api/repositories/[id]`              | Required | Retrieve repository details, metrics, and latest ingestion job.                  |
| `DELETE /api/repositories/[id]`           | Required | Disconnect and cascade-delete a repository and its indexed data.                 |
| `POST /api/repositories/[id]/reindex`     | Required | Trigger a background re-indexing job (`202 Accepted`).                           |
| `POST /api/repositories/[id]/chat`        | Required | Streaming SSE RAG chat endpoint (rate limit: `10 req/min/user`).                 |
| `GET /api/repositories/[id]/architecture` | Required | Returns file nodes, symbols, and resolved import edges.                          |
| `POST /api/repositories/[id]/impact`      | Required | Transitive impact analysis for a symbol or path (rate limit: `20 req/min/user`). |
| `GET /api/repositories/[id]/git`          | Required | GitHub commit history (`?path=`, `?page=`) or single commit details (`?sha=`).   |
| `GET /api/conversations/[id]/messages`    | Required | Load persisted conversation message history.                                     |
| `DELETE /api/user/delete`                 | Required | Delete the authenticated user account and associated data.                       |

---

## Database Schema

Defined in [`prisma/schema.prisma`](prisma/schema.prisma) using PostgreSQL 16 + `pgvector`:

- **Auth.js Models:** `User` (with `passwordHash` for credentials auth), `Account` (AES-256-GCM encrypted OAuth tokens), `Session`, `VerificationToken`.
- **Repository Graph:** `Repository` → `RepoFile` (path, language, content, SHA) → `Symbol` (`class`, `function`, `method`, `interface`, `type`, `import`, `export`) and `Dependency` (source/target import edges).
- **Ingestion State:** `IngestionJob` (`QUEUED` → `RUNNING` → `COMPLETED` | `FAILED`, stage tracking, progress `0–100`).
- **RAG & Chat:** `CodeChunk` (semantic slices with SHA-256 dedup hash), `Embedding` (`vector(384)`, `model` tag for model-scoped search), `Conversation`, `Message` (with JSON `evidence` citations).

---

## Testing & Quality Checks

Available npm/pnpm scripts from [`package.json`](package.json):

```bash
pnpm lint            # ESLint 9 checks
pnpm lint:fix        # Auto-fix lint issues
pnpm format:check    # Prettier formatting check
pnpm format          # Format repository files
pnpm typecheck       # TypeScript strict type-check (tsc --noEmit)
pnpm test            # Vitest unit, component, integration & RAG evaluation suite
pnpm test:watch      # Vitest watch mode
pnpm build           # Production Next.js build
pnpm db:studio       # Launch Prisma Studio
```

GitHub Actions (`.github/workflows/ci.yml`) provisions a `pgvector/pgvector:pg16` service container on every push to `main` and every pull request, runs `prisma generate` + `prisma migrate deploy`, and executes `lint`, `format:check`, `typecheck`, `test`, and `build`.

---

## Deployment

### Vercel + Neon PostgreSQL

1. Create a Neon PostgreSQL database (pgvector is pre-supported) and set `DATABASE_URL` in Vercel (raw URI without wrapping quotes).
2. Configure `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `AUTH_URL`, OAuth credentials, AI keys, `EMBEDDING_PROVIDER="ngram-rp"`, and email provider variables.
3. Run migrations from a trusted environment against the target database before routing traffic:
   ```bash
   pnpm db:deploy
   ```
4. Deploy `main` to Vercel and redeploy after any environment variable change.
5. Verify `/api/health`, login/verification emails, OAuth callbacks, repository indexing, and `/api/ai/health`.

### Docker (Self-Hosted)

```bash
docker build -t repolens .
docker run -p 3000:3000 --env-file .env repolens
```

The production image uses a 3-stage `node:22-alpine` build running Next.js standalone output as a non-root `codeatlas` user (`uid 1001`).

---

## Security

- **Encryption at Rest:** OAuth `access_token` and `refresh_token` are encrypted with AES-256-GCM (`enc:v1:<iv>:<tag>:<ciphertext>`) before persistence (`lib/crypto.ts`).
- **HTTP Security Headers:** `next.config.ts` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`, and disables `X-Powered-By`.
- **Authorization & Isolation:** Every repository, file, chunk, conversation, and agent tool query is scoped to the authenticated user's `userId` and `repositoryId`.
- **Untrusted Context Handling:** Retrieved source code and LLM responses are treated as untrusted. Citation extraction (`lib/ai/rag.ts`) drops file paths and chunk IDs not present in the retrieved result set.
- **Passwords:** Credential accounts hash passwords with `bcryptjs` and require email verification before login.
- **Secrets Hygiene:** `.gitignore` blocks `.env*`, private keys, credential JSON files, SQLite/dump files, and ZIP-duplicate artifacts.

---

## Known Limitations & Roadmap

Tracking honestly from [`PROGRESS.md`](PROGRESS.md), [`AUDIT_REPORT.md`](AUDIT_REPORT.md), and source inspection:

- **Serverless ingestion runner** - Uses Next.js after() and a database-backed concurrency guard. Ingestion routes request up to 300 seconds; larger projects still require a durable background queue.
- **In-Memory Rate Limiter** — `lib/rate-limit.ts` uses a process-local `Map` rather than Redis, so limits are per-instance.
- **Embedding Schema Alignment** - Both embedding providers use vector(384). Changing the provider or model requires re-indexing so query and stored vectors use the same model.
- **Language Support** — Currently indexes TypeScript, JavaScript, and Java. Adding Python/Go/Rust AST parsing via Tree-sitter is planned.
- **Incremental Edge Cases** — Deleting/renaming files and commit-SHA tracking during incremental updates can be tightened further (`lib/ingestion/ingest.ts`).
- **Cross-Encoder Reranking & Zod Validation** — Hybrid RRF retrieval works without a second-stage reranker, and several API routes still use manual `typeof` request validation instead of Zod.

---

## Troubleshooting

| Issue                                                   | Likely Cause & Resolution                                                                                                                                                 |
| :------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type "vector" does not exist`                          | Enable pgvector (`CREATE EXTENSION IF NOT EXISTS vector;`) before running embedding migrations, or use `pgvector/pgvector:pg16`.                                          |
| `Vector dimension mismatch` / `expected 384 dimensions` | Use `EMBEDDING_PROVIDER=ngram-rp` or a Gemini model supporting 384-dimensional output, then re-index.                                                                     |
| `redirect_uri_mismatch` on OAuth                        | Confirm `AUTH_URL` and the exact provider callback URL match your environment without trailing slashes.                                                                   |
| Verification email not delivered                        | Check `RESEND_API_KEY` + verified sender domain in `EMAIL_FROM`, or configure `SMTP_USER` / `SMTP_PASSWORD` (without keys, dev falls back to Ethereal).                   |
| GitHub sign-in buttons disabled                         | Both `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` (or Google equivalents) must be set in `.env`.                                                                         |
| AI chat returns error or unavailable                    | Check `GET /api/ai/health` (authenticated). HTTP 403 CONSUMER_SUSPENDED requires a valid key from an active Google AI project; changing models alone will not resolve it. |
| Large repo stops mid-index on Vercel                    | Serverless execution timeout hit; run ingestion in a long-lived container or move to a background worker.                                                                 |

---

## Documentation Notes

The [`docs/`](docs/README.md) directory contains the original pre-implementation design package (which originally proposed a monorepo with Fastify and BullMQ). The live implementation documented in this README is a unified Next.js 15 App Router application; treat [`prisma/schema.prisma`](prisma/schema.prisma), [`AUDIT_REPORT.md`](AUDIT_REPORT.md), [`PROGRESS.md`](PROGRESS.md), and the source files in `app/`, `lib/`, and `services/` as the source of truth.
