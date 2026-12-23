# CodeAtlas — Implementation Progress

- [x] **Milestone 1–2:** Read-only Codebase Audit & Improvement Plan (`AUDIT_REPORT.md`, `IMPROVEMENT_PLAN.md`)
- [x] **Milestone 3:** Security & Architecture Foundation (`lib/crypto.ts` AES-256-GCM token encryption at rest, `services/auth.ts`, `lib/github.ts`, `lib/api-error.ts`)
- [x] **Milestone 4:** Gemini Embedding Integration (`lib/ai/embeddings.ts` with `text-embedding-004`, batching, exponential backoff retries, model config)
- [ ] **Milestone 5:** Tree-sitter AST Parsing (TS/JS/Python/Java symbol & import extraction)
- [x] **Milestone 6:** Advanced Hybrid Retrieval (RRF in `lib/ai/vector-search.ts`)
- [x] **Milestone 7:** Verified Citations (`extractEvidence` in `lib/ai/rag.ts` validating `chunkId` & retrieved chunks)
- [x] **Milestone 8:** Multi-Hop Dependency Graph & Impact Analysis (`lib/ingestion/graph.ts` BFS/DFS + cycle detection, wired into `lib/ai/agent.ts`)
- [ ] **Milestone 9:** Incremental Indexing Improvements (Deleted/renamed files, commit SHA tracking)
- [ ] **Milestone 10:** AI Chat, Streaming, Insights & Controlled Debugging Workflow
- [ ] **Milestone 11:** Frontend Integration & Polish (Real data, clickable citations, syntax highlighting)
- [ ] **Milestone 12:** Comprehensive Testing, RAG Evaluation (`RAG_EVALUATION.md`), Build & Deployment Docs
