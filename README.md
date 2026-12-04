# ARMiS · AI 기반 빅데이터 분석 플랫폼

ARMiS는 주식회사 에이아이아테나(AI ATENA)의 데이터 분석 프로젝트입니다. 데이터 탐색, 자연어 질의, SQL 생성·검증과 표·차트 시각화를 하나의 흐름으로 연결합니다. 문서 검색과 통계·예측 분석은 해당 연계 서비스를 구성해 활용합니다.

- 데이터셋의 열·자료형·품질 확인
- 한국어 등 자연어 질문을 활용한 데이터 조회와 분석 결과 확인
- 검색 근거와 함께 검토하는 문서 질의 및 분석 결과

[AI ATENA 회사 홈페이지](https://www.aiatena.com/) · [공개 프로젝트 소개](https://www.aiatena.com/research/projects/) · [개발 환경 안내](DEVELOPMENT.md)

이용 조건과 상업적 사용 범위는 [LICENSE](LICENSE)를 확인해 주세요.

## English overview

ARMiS is an AI-powered big data analysis platform that brings data exploration, querying, visualization, and statistical analysis into one workflow. Users can inspect data, ask questions in natural language, and review results in tables and charts.

A typical analysis starts by uploading or selecting a dataset, checking its schema and date coverage, and asking a business question in natural language. ARMiS can present the resulting rows and charts alongside source and quality context. Knowledge retrieval and statistical analysis support related questions when the corresponding services are configured.

## Features

- Dataset exploration, column and data type inspection, and data quality review
- Natural-language queries, SQL generation and validation, and tabular and chart output
- Document search and answers supported by retrieved evidence
- Statistical and predictive analysis and training job status
- Configurable integrations for Ollama, OpenAI-compatible models, Redis, Python statistics services, and SAS

## Architecture

For implementation details, request flows, and a reproducible dataset walkthrough, see the [architecture and implementation guide](ARCHITECTURE.md).

| Layer | Implementation |
| --- | --- |
| Web UI | `client/` contains the React and TypeScript interface built with Vite, including analysis, dashboards, and administration. |
| API and analysis | `server/` contains the Express API and handles dataset access, analytical queries, model requests, and responses. |
| Data | PostgreSQL and Drizzle manage application data. Vector columns require pgvector. DuckDB is used for analytical queries. |
| Models and jobs | The backend connects to configured model providers. The training queue uses Redis and BullMQ and includes an in-memory fallback. |
| Auxiliary analysis | `python-analytics/`, `server/python-stats-api/`, and `proto/` contain statistics and analysis integration code and service definitions. |
| Shared contracts and tests | `shared/` contains schemas and shared types. `tests/` contains the test suites. |

The browser submits an analysis request to Express. The API validates the input, selects the relevant data and analysis path, and returns results for tables or charts. Model-based or auxiliary workflows depend on the relevant integrations being configured.

## Local setup

See the [local development guide](DEVELOPMENT.md) for a clean checkout, VS Code debugging, environment variables, and troubleshooting.

For a small local workload, start with 4 logical CPU threads, 16 GB RAM, and 25 GB of free SSD space. Local models and larger datasets need additional resources.

Use **Node.js 22.x**, npm, and a **development PostgreSQL** instance with pgvector available. Use Linux or WSL for the full build and server startup. On Windows, the default `reusePort` socket option and the shutdown-signal test have known limitations in the tested configuration.

```sh
git clone https://github.com/jhpark-hue/armis.git
cd armis
node --version
npm ci
```

Create a local `.env` file with your own development settings.

```dotenv
DATABASE_URL=
SESSION_SECRET=
ADMIN_PASSWORD=
ADMIN_INITIAL_PASSWORD=
PORT=5000
SAS_INTEGRATION_ENABLED=false
```

- Set `DATABASE_URL` to an empty development database and use a role that can create tables there.
- Generate a fresh random `SESSION_SECRET`. Set `ADMIN_PASSWORD` and `ADMIN_INITIAL_PASSWORD` for the local administrator.
- To use Ollama, set `OLLAMA_HOST` or `OLLAMA_BASE_URL` and install the models needed for your workflow. Optional services can be configured using `REDIS_URL` and `PYTHON_STATS_URL`.

Enable pgvector in the development database with a PostgreSQL role authorized to create extensions.

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

From a Linux or WSL shell, load the environment, apply the schema to the empty development database, and start the server.

```sh
set -a
. ./.env
set +a
npx drizzle-kit push --dialect postgresql --schema ./shared/schema.ts --url "$DATABASE_URL"
npm run dev
```

Open `http://127.0.0.1:5000` on the development machine. Features that depend on a model or an auxiliary service require that service to be reachable.

## Build and tests

```sh
npm run check
npm run check:test
npm run build:bundle
```

The API bundle is written to `dist/index.js`, and the web assets to `dist/public/`. `npm run build` runs the full checks, including training-queue shutdown scenarios and tests. With environment variables loaded, run the production bundle using `npm start`.

The web and API bundles and TypeScript checks passed with Node.js 22 on Windows. The full build stopped at the Windows shutdown-signal test, and the default socket option prevented API startup on Windows. The first page returned HTTP 200 when the option was disabled in the local test harness. Database initialization and optional service integrations require separate validation.

## Contributing

Bug reports, documentation improvements, tests, and code contributions are welcome. Good starting points include schema setup on an empty development database, Windows startup compatibility, and automated tests using synthetic datasets.

1. Open a GitHub issue with the expected behavior, actual behavior, and steps to reproduce. For a larger change, discuss the scope in an issue before starting.
2. Fork the repository, create a branch from `main`, and make a focused change. Use synthetic data in examples and test fixtures.
3. Run the relevant checks listed under **Build and tests**. Open a pull request that explains the change and lists the checks you ran. Link the issue when applicable.

Keep credentials, production addresses, and real customer or member data out of issues and pull requests. Report suspected security vulnerabilities privately to the maintainer through the [account profile](https://github.com/jhpark-hue). The repository license applies to use of the project. For commercial use, request written permission from the copyright holder.

## Copyright registration and license

Registered with the Korea Copyright Commission as a computer program work.

- **Registered title** — AI 기반 빅데이터 플랫폼 (AI-Based Big Data Platform)
- **Registration number** — C-2026-047295
- **Registration date** — September 22, 2026
- **Author and registered rights holder** — AI ATENA Co., Ltd. (주식회사 에이아이아테나)

Noncommercial research, education, and personal study are permitted. Commercial use requires prior written permission. See [LICENSE](LICENSE) for the terms.
