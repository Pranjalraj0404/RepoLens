# CodeAtlas — Comprehensive Codebase Audit Report

**Date:** 2026-12-23  
**Scope:** Read-only audit of the entire `CodeAtlas-main` repository.

---

## 1. Executive Summary

CodeAtlas is a Next.js 15 / React 19 / TypeScript application backed by PostgreSQL + `pgvector` (via Prisma) and Auth.js v5. It already has a working end-to-end foundation: GitHub OAuth, repository connection, background ingestion, regex-based symbol/dependency extraction, deterministic 384-d n-gram embeddings, hybrid `pgvector` + PostgreSQL full-text search, streaming RAG chat, and an impact/architecture UI.

However, several core AI and code-intelligence components are MVP-grade:

- **Embeddings** are deterministic character 3-gram random projections (`ngram-rp`), not learned semantic embeddings.
- **Parsing** is regex/line-based (`lib/ingestion/parser.ts`), not AST-based (Tree-sitter).
- **Hybrid Retrieval** uses fixed weighted sum (`0.6 * vector + 0.4 * fulltext`) without Reciprocal Rank Fusion (RRF) or cross-encoder reranking.
- **Citations** are regex-extracted from the LLM's free-text response (`extractEvidence` in `lib/ai/rag.ts`) without strict chunk-ID validation.
- **Impact Analysis** in the AI agent (`executeAnalyzeImpact` in `lib/ai/agent.ts`) is 1-hop, whereas the REST endpoint (`app/api/repositories/[id]/impact/route.ts`) has partial multi-hop logic.
- **Security & Ops**: OAuth `access_token` is stored in plaintext in `Account`; rate limiting (`lib/rate-limit.ts`) is in-memory; ingestion runs fire-and-forget in-process.

---

## 2. Complete Architecture Overview

- **Frontend:** Next.js 15 App Router (`app/(marketing)`, `app/(auth)`, `app/(dashboard)`), Tailwind CSS v4, Radix UI, Framer Motion.
- **API Layer:** Next.js Route Handlers (`app/api/**`) using Auth.js v5 (`services/auth.ts`) for session validation and Prisma (`services/db.ts`) for persistence.
- **AI & RAG Layer:** `lib/ai/providers/*` (Gemini, Claude, Ollama), `lib/ai/embeddings.ts`, `lib/ai/chunker.ts`, `lib/ai/vector-search.ts`, `lib/ai/rag.ts`, `lib/ai/agent.ts`.
- **Ingestion Layer:** `lib/ingestion/ingest.ts`, `lib/ingestion/parser.ts`, `lib/ingestion/dependencies.ts`, `lib/ingestion/ignore.ts`, `lib/ingestion/runner.ts`.
- **Database:** PostgreSQL 16 + `pgvector` (`prisma/schema.prisma`).
- **Infra/CI:** Docker + `infra/compose/compose.yml` (Postgres, Redis, App), GitHub Actions (`.github/workflows/ci.yml`).

---

## 3. Actual Feature Implementation Inventory

| Feature                                        | Classification                                   | Source-Code Evidence                                                                                                                             |
| :--------------------------------------------- | :----------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Authentication (GitHub/Google/Credentials)** | **Fully implemented**                            | `services/auth.ts`, `services/auth.config.ts`, `app/api/auth/*`                                                                                  |
| **Repository Connection & GitHub API**         | **Implemented (needs optimization)**             | `lib/github.ts` (`fetchRepositoryTree`, `fetchBlobContent`), `app/api/repositories/route.ts`                                                     |
| **Code Parsing**                               | **Partially implemented (Regex MVP)**            | `lib/ingestion/parser.ts` (`parseSource`, `parseTsLike`)                                                                                         |
| **Code Chunking**                              | **Implemented (needs AST upgrade)**              | `lib/ai/chunker.ts` (`chunkFile`)                                                                                                                |
| **Embeddings**                                 | **Mocked / Deterministic MVP**                   | `lib/ai/embeddings.ts` (`generateEmbedding` using 3-gram random projection)                                                                      |
| **Vector Search & Hybrid Retrieval**           | **Implemented (needs RRF & reranker)**           | `lib/ai/vector-search.ts` (`searchCode` with 0.6/0.4 weighted merge)                                                                             |
| **RAG Pipeline & Streaming Chat**              | **Implemented (needs verified citations)**       | `lib/ai/rag.ts` (`answerQuestion`, `answerQuestionStream`, `extractEvidence`)                                                                    |
| **Incremental Indexing**                       | **Implemented (needs delete/rename edge cases)** | `lib/ingestion/ingest.ts` (`ingestRepository` SHA comparison)                                                                                    |
| **Dependency & Impact Analysis**               | **Partially implemented**                        | `lib/ingestion/dependencies.ts` (`resolveImport`), `app/api/repositories/[id]/impact/route.ts`, `lib/ai/agent.ts` (`executeAnalyzeImpact` 1-hop) |
| **Rate Limiting**                              | **Implemented (in-memory only)**                 | `lib/rate-limit.ts` (`rateLimit` using `Map`)                                                                                                    |
| **Token Encryption at Rest**                   | **Missing**                                      | `prisma/schema.prisma` (`Account.access_token` stored plaintext)                                                                                 |
| **Cross-Encoder Reranking**                    | **Missing**                                      | `lib/ai/vector-search.ts` (no reranking stage)                                                                                                   |

---

## 4. Key Technical Findings & Gaps

### A. RAG & AI Limitations

1. **Deterministic Embeddings (`lib/ai/embeddings.ts`):** `generateEmbedding()` hashes character 3-grams into 384-d vectors. It cannot capture semantic equivalence (e.g., `"authenticate user"` vs `"verify session"`).
2. **Regex Parsing (`lib/ingestion/parser.ts`):** `parseTsLike` and Java parsing rely on regexes and `{`/`}` counting without string/comment awareness.
3. **Weighted Score Merging (`lib/ai/vector-search.ts`):** `0.6 * vectorScore + 0.4 * fulltextScore` mixes unnormalized cosine similarity with `ts_rank_cd` scores. RRF (Reciprocal Rank Fusion) is needed for rank-based fusion.
4. **Unverified Citations (`lib/ai/rag.ts`):** `extractEvidence()` parses file paths and line numbers from LLM output via regex rather than requiring chunk IDs and validating against retrieved `SearchResult` objects.

### B. Code Intelligence & Ingestion

1. **1-Hop Agent Impact (`lib/ai/agent.ts`):** `executeAnalyzeImpact` only queries direct dependents (`targetPath: { in: [...targetFileIds] }`).
2. **Incremental Edge Cases (`lib/ingestion/ingest.ts`):** `changedFiles.length === 0` falls back to re-fetching all `indexable` files, and deleted files are not explicitly pruned during incremental transactions.
3. **In-Process Ingestion (`lib/ingestion/runner.ts`):** Fire-and-forget async execution is vulnerable to server restarts and lacks distributed locking/dead-letter handling.

### C. Security & Backend

1. **Plaintext OAuth Tokens (`prisma/schema.prisma`, `services/auth.ts`):** `Account.access_token` and `refresh_token` are stored unencrypted.
2. **In-Memory Rate Limiter (`lib/rate-limit.ts`):** Uses a process-local `Map`, which does not scale across multiple instances (despite Redis being present in `infra/compose/compose.yml`).
3. **Validation:** Several API routes (e.g., `app/api/repositories/[id]/chat/route.ts`, `app/api/repositories/[id]/impact/route.ts`) use manual `typeof` checks instead of Zod schemas.

### D. Database & Performance

1. **Vector Dimensions:** `Embedding.vector` is hardcoded to `Unsupported("vector(384)")` for `ngram-rp`; upgrading to Gemini embeddings (e.g., `text-embedding-004` at 768-d) requires schema/migration updates and re-indexing.
2. **Vector Index:** Needs HNSW/IVFFlat index evaluation and benchmarking.
