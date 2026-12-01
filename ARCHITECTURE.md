# ARMiS architecture and implementation guide

This guide describes the public ARMiS repository. Start with the [local setup in the README](README.md#local-setup), then use this guide to trace a request, choose the right module to change, and verify that the result is reproducible.

## System boundaries

```mermaid
flowchart LR
    UI["React / Vite<br/>chat, dashboards, knowledge, prediction"] -->|"HTTP / SSE"| API["Express API<br/>routing and access checks"]
    API --> SQL["Structured analysis<br/>metadata, SQL, result contract"]
    API --> RAG["Knowledge retrieval<br/>text, vectors, graph, time series"]
    API --> JOB["Training queue"]
    SQL --> DUCK[("DuckDB<br/>analytical datasets")]
    API --> PG[("PostgreSQL / pgvector<br/>metadata, application state, embeddings")]
    RAG --> PG
    SQL --> LLM["Model provider<br/>local Ollama or configured cloud provider"]
    RAG --> LLM
    JOB --> PY["Python statistics / ML"]
    JOB -.-> REDIS[("Redis / BullMQ")]
    API -.-> R["Optional R statistics service"]
```

- The browser owns interaction and rendering. The API owns access decisions, routing, provider calls, and the data it returns to the browser.
- PostgreSQL stores application state and dataset metadata. DuckDB executes analytical queries against selected data. pgvector supports vector retrieval where configured.
- The local and cloud model paths are selected on the server. Optional statistics services and Redis are independent of the main web process.

## 1. Entry points and repository map

| Path | What to implement there |
| --- | --- |
| [client/src/App.tsx](client/src/App.tsx), [client/src/pages](client/src/pages) | Web navigation and feature pages for chat, dashboards, prediction, knowledge, workflows, and administration. |
| [server/index.ts](server/index.ts), [server/routes.ts](server/routes.ts) | Express startup, route registration, and the chat and dataset flows. The chat response uses server-sent events (SSE). |
| [server/routes](server/routes) | Domain modules for prediction, knowledge, document handling, evaluation, language pipeline, and other APIs. Some routes are still in the main routes file. |
| [shared/schema.ts](shared/schema.ts), [server/storage.ts](server/storage.ts) | Shared types, PostgreSQL tables, and application persistence. |
| [server/duckdb-helper.ts](server/duckdb-helper.ts), [server/generated-sql-executor.ts](server/generated-sql-executor.ts) | Dataset access for analysis and the selected-dataset execution boundary for generated SQL. |
| [server/python-stats-api](server/python-stats-api), [server/r-stats-api](server/r-stats-api) | Statistics service implementations. [python-analytics](python-analytics) and [proto](proto) contain additional service and integration code. |

## 2. Structured data and Text-to-SQL

Follow this flow when changing the question-to-result pipeline. The branches below describe the available paths; their order depends on the request and the selected dataset.

1. **Register and describe the data.** Dataset upload and management are in [server/routes.ts](server/routes.ts). Inspect the resulting schema and data profile. [server/dcat-analyzer.ts](server/dcat-analyzer.ts) builds DCAT-style quality, temporal coverage, and provenance metadata. This metadata gives the query context information about what the data actually covers.
2. **Resolve the question.** Match the question to an accessible dataset and its columns. Review the Korean normalization, column matching, and type detection utilities when changing how a user phrase maps to a physical field.
3. **Select a query path.** Rule-based planning and stored query templates cover recurring or simpler analyses. For model-generated SQL, [server/llm-query-generator.ts](server/llm-query-generator.ts) and [server/sql-semantic-context.ts](server/sql-semantic-context.ts) supply the schema and semantic context. [server/query-planner.ts](server/query-planner.ts) provides a deterministic planning path.
4. **Validate before executing.** [server/sql-validator.ts](server/sql-validator.ts) validates generated SQL before execution. The chat path checks that referenced datasets still match the metadata versions used during generation. A version conflict blocks that execution so the query can be regenerated against current data.
5. **Execute and shape the result.** [server/generated-sql-executor.ts](server/generated-sql-executor.ts) uses a child process for generated SQL with the selected datasets. [server/query-retry-helper.ts](server/query-retry-helper.ts) supports retry handling, and [server/sql-result-contract.ts](server/sql-result-contract.ts) defines how results are represented. Keep row output, selected columns, and source metadata consistent when changing this layer.
6. **Show evidence and record diagnostics.** The response can carry dataset provenance and quality information for display. SQL validation and audit conventions help review generated queries. Use the [SQL evaluation routes](server/routes/sql-evaluator.ts) and regression tests when changing generation or validation behavior.

For a new aggregation or business metric, start by writing down the required column types, grouping rules, date range, and expected rows. Decide whether it belongs in a template, the deterministic planner, or model context. Validate with a small fixture whose totals are known.

## 3. Documents, retrieval, and time series

| Concern | Source and implementation notes |
| --- | --- |
| Document handling | [Document routes](server/routes/document.ts) handle document templates and generation. [server/document-structure-analyzer.ts](server/document-structure-analyzer.ts) helps interpret document structure. |
| Retrieval | [server/retrieval-router.ts](server/retrieval-router.ts), [server/cognitive-search.ts](server/cognitive-search.ts), and [server/vector-store.ts](server/vector-store.ts) cover retrieval routing, search, and vector persistence. [server/reranking.ts](server/reranking.ts) is the ranking layer. |
| Knowledge extraction and Graph RAG | [server/knowledge-extraction.ts](server/knowledge-extraction.ts) and [server/graph-rag.ts](server/graph-rag.ts) handle structured knowledge extraction and graph-based retrieval. Follow the knowledge routes and access checks when changing indexed content or its visibility. |
| Result evidence | [server/rag-evidence.ts](server/rag-evidence.ts) and [server/citation-system.ts](server/citation-system.ts) help structure retrieved evidence and citations. Refer to [the evidence tests](tests/rag-evidence.test.ts) before changing the evidence format. |
| Time-series retrieval | [server/timeseries-rag.ts](server/timeseries-rag.ts) builds time windows and applies temporal scoring. The prediction API exposes a [time-series context route](server/routes/prediction.ts). Check the date range, ordering, and seasonality assumptions with synthetic time-series data. |

When adding retrieval logic, keep source identity and access checks intact, verify that cited material reached the final response, and test what happens when no relevant documents are found.

## 4. Model routing and statistical workloads

- **Providers.** [server/ai-client.ts](server/ai-client.ts) orchestrates providers. `ALLOW_CLOUD_PROVIDERS=true` permits cloud provider selection when configured. Leave it off for an Ollama-only model workflow and set the local provider accordingly. Provider configuration alone does not establish an offline deployment; other integrations must be configured for the target network.
- **Routing.** [server/model-selector.ts](server/model-selector.ts) contains model-selection logic. The optional conversational language pipeline uses [classification](server/intent-classifier.ts), [expert routing](server/expert-router.ts), and [answer synthesis](server/answer-synthesizer.ts) through [server/language-pipeline.ts](server/language-pipeline.ts). Follow the branches in the chat route before changing behavior shared with structured queries.
- **Statistical services.** [server/python-stats-api/main.py](server/python-stats-api/main.py) is the FastAPI entry point. It has modules for statistics and ML, customer and survival analysis, and Korean NLP. [server/r-stats-api](server/r-stats-api) provides a separate R service. Check the TypeScript service clients for request shapes and timeouts. The capabilities available in an environment depend on which services and packages are installed.
- **Prediction and jobs.** [server/routes/prediction.ts](server/routes/prediction.ts) owns prediction model and training routes. [server/training-queue.ts](server/training-queue.ts) has Redis/BullMQ and in-memory queue paths. Test enqueue, failure, result handling, and shutdown if you change job lifecycle behavior.

## 5. API and persistence reference

| Method and path | Entry point and purpose |
| --- | --- |
| `GET /api/health` | Main routes. Returns process liveness; verify the database and model services separately. |
| `POST /api/chat` | Main routes. Streams responses for natural-language questions. |
| `POST /api/analysis-datasets/upload-csv` | Main routes. Registers a CSV dataset. |
| `GET /api/analysis-datasets/:id/eda-report` | Main routes. Requests an exploratory data analysis report. |
| `GET /api/knowledge/search` | Knowledge routes. Searches indexed knowledge. |
| `POST /api/prediction-models/:id/train` | Prediction routes. Requests training for a model. |
| `POST /api/sql-eval/run` | SQL evaluator routes. Runs a SQL evaluation. |

Use [shared/schema.ts](shared/schema.ts) for current table definitions. Representative groups include dataset metadata (`analysis_datasets`), query and audit data (`query_templates`, `sql_audit_logs`), knowledge (`embeddings`, `document_knowledge`, `document_graph_nodes`), and product UI state (`dashboards`, `analysis_workflows`, `prediction_models`). Treat sample payloads in earlier materials as design references and use route implementations as the current contract.

## 6. Reproduce a local analysis

1. Follow [local setup](README.md#local-setup) with Node.js 22 and a fresh development PostgreSQL database with pgvector. Apply the schema before starting Express.
2. Run the server and check `curl http://127.0.0.1:5000/api/health`. Configure a development model service if the exercise will use a model-backed path.
3. In the web UI, upload a synthetic CSV as a new dataset. For example:

```csv
region,order_date,amount
North,2025-01-02,120
North,2025-01-05,80
South,2025-01-03,150
```

4. Confirm that the dataset shows three rows and the date column covers January 2–5, 2025. Ask “What is the total amount by region?” Expected totals are North **200** and South **150**. Check the selected dataset and date coverage as well as the values.
5. For an end-to-end change, record the UI behavior, the API response, and the command or test used to verify it. Use synthetic data in fixtures, issues, and pull requests.

Focused regressions for the core analysis boundaries:

```sh
npx tsx --test tests/metadata-version-consistency.test.ts tests/generated-sql-executor.test.ts tests/sql-result-contract.test.ts tests/rag-evidence.test.ts
```

See [build and tests](README.md#build-and-tests) for the full checks and the documented Windows limitations.

## Public-release scope

Earlier architecture materials describe operational Compose stacks, an ETL deployment topology, and packaged R analysis templates. This release documents the source modules available in the public repository. Those deployment assets, private endpoints, and environment credentials are not part of the public setup. The presence of an integration client or schema does not establish that its external service is installed or that production controls have been verified.
