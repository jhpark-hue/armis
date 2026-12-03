# ARMiS local development

This guide covers a clean checkout, a development database, and running and debugging the web and API. See the [architecture and implementation guide](ARCHITECTURE.md) for code entry points, analysis flows, and a reproducible dataset example.

## Development machine

These are planning estimates for a single developer running the app against a small synthetic dataset. The estimates are not benchmark results or requirements for an organization-wide deployment. Disk figures are available SSD space.

| Workload | Suggested starting point | Comfortable setup |
| --- | --- | --- |
| Web UI, API, PostgreSQL/pgvector and modest DuckDB work | 4 logical CPU threads, 16 GB RAM, 25 GB free SSD space | 8 threads, 32 GB RAM, 50 GB free SSD space |
| Above plus local Python/R services or larger analytical fixtures | 8 logical CPU threads, 32 GB RAM, 60 GB free SSD space | 12+ threads, 64 GB RAM, 100 GB free SSD space |
| Local LLM inference with Ollama | Start with a small quantized model, 32 GB system RAM, and additional disk space for model files. CPU inference is possible. | Consider a dedicated GPU for higher throughput. Select VRAM based on the model, quantization, and context length you intend to run. |

A GPU is optional for core web, API and database development. WSL users should account for memory used by both Windows and WSL. Large datasets and simultaneous builds can increase RAM and temporary disk demand. Model download size does not measure the full RAM or VRAM needed at runtime.

## 1. Prepare the workspace

Use Linux or WSL with Git, **Node.js 22.x**, npm and a separate PostgreSQL instance that has pgvector available. On Windows, use the [VS Code WSL extension](https://code.visualstudio.com/docs/remote/wsl), clone inside the Linux filesystem, and start VS Code with `code .` from the WSL shell. Install Node.js and dependencies inside the same environment in which you run the app. DuckDB's native dependencies are platform-specific.

```sh
git clone https://github.com/jhpark-hue/armis.git
cd armis
node --version
npm ci
npm run verify:native
```

Create an empty local PostgreSQL database and a development role with permission to create tables in it. Enable pgvector **in that database** with a role permitted to create the extension.

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

If PostgreSQL reports that the extension is unavailable, install pgvector for the PostgreSQL server version in use. [pgvector setup](https://github.com/pgvector/pgvector#installation)

## 2. Configure and start

Create an untracked `.env` file in the repository root. Blank values below are intended to be filled with your own local settings.

```dotenv
DATABASE_URL=
SESSION_SECRET=
ADMIN_PASSWORD=
ADMIN_INITIAL_PASSWORD=
PORT=5000
ALLOW_CLOUD_PROVIDERS=false
SAS_INTEGRATION_ENABLED=false
```

| Setting | What to supply |
| --- | --- |
| `DATABASE_URL` | The connection URI for your empty local PostgreSQL database. |
| `SESSION_SECRET` | A freshly generated random value. Use `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. |
| `ADMIN_PASSWORD`, `ADMIN_INITIAL_PASSWORD` | Set a development-only administrator password in both settings so the application and administrator configuration use the same initial value. |
| `ALLOW_CLOUD_PROVIDERS` | Leave `false` for the local-provider workflow. A configured model service is required for model-backed features. |
| `OLLAMA_HOST`, `OLLAMA_BASE_URL` | Optional model service address for locally configured Ollama. Check the [architecture guide](ARCHITECTURE.md#4-model-routing-and-statistical-workloads) before enabling provider integrations. |
| `REDIS_URL`, `PYTHON_STATS_URL`, `R_STATS_API_URL` | Optional endpoints for separate job and statistical services, where used. |

From a Linux or WSL shell, make the variables available and apply the schema to the empty development database. Treat `.env` as shell input for this example. Quote values containing shell metacharacters and source only a file you created or reviewed.

```sh
set -a
. ./.env
set +a
npx drizzle-kit push --dialect postgresql --schema ./shared/schema.ts --url "$DATABASE_URL"
npm run dev
```

Open `http://127.0.0.1:5000` and run `curl http://127.0.0.1:5000/api/health`. The health route checks API liveness. To exercise the data path as well, upload the synthetic CSV in the [local analysis walkthrough](ARCHITECTURE.md#6-reproduce-a-local-analysis) and compare the expected totals. Start optional model or statistics services only if the workflow requires them.

## VS Code debugging

Open the repository root with `code .`, or use **File → Open Folder**. In VS Code's integrated terminal, check `node --version` and run `npm ci`. For a server breakpoint, create `.vscode/launch.json` locally with the configuration below. Start **Debug API** from **Run and Debug**, then exercise the relevant screen or endpoint. Stop the terminal instance of the API first if it is using the same port.

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Debug API",
      "type": "node",
      "request": "launch",
      "runtimeArgs": ["--import", "tsx"],
      "program": "${workspaceFolder}/server/index.ts",
      "cwd": "${workspaceFolder}",
      "envFile": "${workspaceFolder}/.env",
      "env": { "NODE_ENV": "development" },
      "console": "integratedTerminal",
      "skipFiles": ["<node_internals>/**"]
    }
  ]
}
```

The debugger uses the Node.js runtime available to the VS Code workspace. For browser-side breakpoints, open the app in Chrome or Edge and use the browser's developer tools. See the [VS Code Node.js debugging guide](https://code.visualstudio.com/docs/nodejs/nodejs-debugging).

## Build, test and troubleshoot

```sh
npm run check
npm run check:test
npm run build:bundle
npx tsx --test tests/metadata-version-consistency.test.ts tests/generated-sql-executor.test.ts tests/sql-result-contract.test.ts tests/rag-evidence.test.ts
```

The web assets and API entry go to `dist/public/` and `dist/index.js`. Run `npm run build` for the full checks. With the development environment variables available in a Linux or WSL shell, run `npm start` to serve the built bundle.

- When **DuckDB native module** checks fail, check that VS Code and npm are both using Node.js 22 in the target OS. Re-run `npm ci` in that environment.
- When PostgreSQL reports a **missing table**, check that the schema was applied to the same database the API is using. When PostgreSQL reports a **missing vector type**, enable pgvector in that database.
- On native Windows, the server can fail with `listen ENOTSUP` at `reusePort`, and the full build can fail at a shutdown-signal test. The web and API bundles and TypeScript checks passed with Node.js 22 on Windows. Use Linux or WSL for the documented startup path.
- A model-provider warning can appear even when the web page and API health route respond. Verify model-backed and optional stats service features separately when testing them.
