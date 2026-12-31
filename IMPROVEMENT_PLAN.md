# CodeAtlas — Prioritized Improvement Plan & 6-Week Roadmap

## 1. Prioritized Improvement Plan

### P0 — Critical Foundation & Security

1. **Token Encryption at Rest:** Encrypt `Account.access_token` and `refresh_token` using AES-256-GCM before storing in PostgreSQL.
2. **Zod API Validation & Centralized Error Handling:** Standardize request validation and error responses across all `app/api/**` routes.
3. **Gemini Embedding Migration:** Add configurable embedding provider (`lib/ai/embeddings.ts`) supporting Gemini (`text-embedding-004`, 768-d) with batching, rate-limit backoff, and model version tracking.

### P1 — Core RAG & Code Intelligence

4. **Tree-sitter AST Parsing:** Replace regex parsing in `lib/ingestion/parser.ts` with Tree-sitter for TypeScript, JavaScript, Python, and Java, preserving accurate symbol ranges and relationships.
5. **RRF Hybrid Retrieval & Optional Reranking:** Replace weighted sum in `lib/ai/vector-search.ts` with Reciprocal Rank Fusion (RRF) and add an optional configurable reranker.
6. **Verified Citations:** Require the LLM to cite retrieved `chunkId`s and validate every citation against actual retrieved chunks (file path, start/end lines, symbol name, commit SHA).
7. **Multi-Hop Dependency & Impact Analysis:** Upgrade `executeAnalyzeImpact` (`lib/ai/agent.ts`) and `app/api/repositories/[id]/impact/route.ts` to use BFS/DFS with cycle detection and circular dependency reporting.

### P2 — Ingestion, Scalability & Evaluation

8. **Robust Incremental Indexing:** Handle deleted/renamed files, commit SHA tracking, and avoid re-embedding unchanged chunks.
9. **AI Evaluation Benchmark:** Build a 50–100 question benchmark (`tests/ai/`) comparing `ngram-rp` vs Gemini embeddings, weighted vs RRF, and RRF + reranking (Recall@5, MRR, NDCG, Citation Accuracy).
10. **Frontend & UX Polish:** Ensure all dashboard/insights/architecture metrics come from real backend data, add clickable verified citations, and improve interactive dependency graph UX.

---

## 2. Six-Week Implementation Roadmap

| Week       | Milestones      | Key Deliverables                                                                           |
| :--------- | :-------------- | :----------------------------------------------------------------------------------------- |
| **Week 1** | Milestone 1–3   | Audit sign-off, Zod validation, token encryption, Gemini embedding provider + DB migration |
| **Week 2** | Milestone 4     | Tree-sitter AST parser (TS/JS/Python/Java) + AST-based `chunkFile`                         |
| **Week 3** | Milestone 5–6   | RRF hybrid retrieval, optional reranker, verified `chunkId` citations                      |
| **Week 4** | Milestone 7–8   | Multi-hop BFS/DFS impact analysis, cycle detection, incremental delete/rename handling     |
| **Week 5** | Milestone 9–10  | Security hardening, Redis rate limiting, controlled debugging agent workflow               |
| **Week 6** | Milestone 11–12 | 50–100 question RAG evaluation (`RAG_EVALUATION.md`), E2E tests, Docker/CI polish          |
