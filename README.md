# ARMiS

ARMiS는 데이터 탐색, 질의, 시각화와 통계 분석을 한 작업 흐름에서 수행하는 AI 기반 빅데이터 플랫폼입니다. 사용자는 데이터를 살펴보고, 자연어로 분석을 요청하고, 표와 차트로 결과를 확인할 수 있습니다.

## 주요 기능

- 데이터셋 탐색과 컬럼·자료형 파악, 데이터 품질 확인
- 자연어 질의, SQL 생성과 검증, 결과 표 및 차트 표시
- 지식 문서 검색과 근거를 포함한 답변
- 통계·예측 분석 및 학습 작업 상태 확인
- 필요에 따라 Ollama, OpenAI 호환 모델, Redis, Python 통계 서비스 및 SAS 연동

## 아키텍처

| 계층 | 구성 |
| --- | --- |
| 웹 UI | `client/`의 React·TypeScript 화면을 Vite로 빌드합니다. 분석, 대시보드, 관리 화면을 포함합니다. |
| API와 분석 흐름 | `server/`의 Express 서버가 데이터셋, 자연어 질의, 모델 호출과 결과를 처리합니다. |
| 데이터 계층 | PostgreSQL과 Drizzle이 애플리케이션 데이터를 관리합니다. 벡터 필드에는 pgvector가 필요하며, DuckDB는 분석 쿼리 처리에 사용합니다. |
| 모델·작업 큐 | 모델 제공자와 추론을 연동합니다. 학습 큐는 Redis/BullMQ를 사용하며, 코드에 인메모리 대체 경로가 있습니다. |
| 보조 분석 | `python-analytics/`, `server/python-stats-api/`, `proto/`에 통계·분석 서비스 및 연동 코드가 있습니다. |
| 공통 모듈 | `shared/`에 데이터 스키마와 공유 타입이 있고, `tests/`에 테스트가 있습니다. |

브라우저가 분석을 요청하면 API가 입력을 확인하고 필요한 데이터와 분석 경로를 선택합니다. SQL 또는 보조 분석 서비스에서 얻은 결과는 웹 화면에 표와 차트로 표시됩니다. 모델이나 보조 서비스가 필요한 기능은 해당 연동을 구성해야 합니다.

## 로컬 설치

**Node.js 22.x**와 npm, pgvector를 사용할 수 있는 **개발용 PostgreSQL**이 필요합니다. 전체 빌드와 서버 실행은 Linux 또는 WSL을 기준으로 진행하세요. Windows에서는 기본 실행의 `reusePort` 옵션과 종료 신호 테스트에 제약이 확인됐습니다.

```sh
git clone https://github.com/jhpark-hue/armis.git
cd armis
node --version
npm ci
```

로컬 `.env` 파일에 개발 환경 값을 넣습니다. 다음은 필요한 변수 이름과 로컬 예시입니다.

```dotenv
DATABASE_URL=
SESSION_SECRET=
ADMIN_PASSWORD=
ADMIN_INITIAL_PASSWORD=
PORT=5000
SAS_INTEGRATION_ENABLED=false
```

- `DATABASE_URL`은 별도로 만든 빈 개발 DB를 가리켜야 합니다. 접속 계정에는 해당 DB에 테이블을 생성할 권한이 필요합니다.
- `SESSION_SECRET`에는 이 환경에서 새로 생성한 임의 값을 설정합니다. `ADMIN_PASSWORD`와 `ADMIN_INITIAL_PASSWORD`에는 서버와 관리자 설정에서 사용할 초기 관리자 비밀번호를 지정합니다.
- Ollama를 연결하려면 `OLLAMA_HOST` 또는 `OLLAMA_BASE_URL`을 설정하고 분석에 필요한 모델을 준비합니다. Redis는 `REDIS_URL`, Python 통계 서비스는 `PYTHON_STATS_URL`로 연결할 수 있습니다. 선택 연동에는 별도의 설정이 필요합니다.

### 개발 DB와 서버 실행

먼저 **새 개발 DB에서** pgvector를 활성화합니다. 확장 생성에는 PostgreSQL의 해당 권한이 필요합니다.

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

Linux 또는 WSL 셸에서 아래 명령을 실행합니다. `drizzle-kit push`는 스키마를 직접 적용하므로 대상이 빈 개발 DB인지 확인하세요.

```sh
set -a
. ./.env
set +a
npx drizzle-kit push --dialect postgresql --schema ./shared/schema.ts --url "$DATABASE_URL"
npm run dev
```

기본 포트는 `5000`입니다. 같은 PC에서 `http://127.0.0.1:5000`으로 접속합니다. 모델 또는 통계 서비스가 연결되어 있지 않으면 해당 기능의 실행이 제한됩니다.

## 빌드와 테스트

```sh
npm run check
npm run check:test
npm run build:bundle
```

번들은 `dist/index.js`와 `dist/public/`에 생성됩니다. 전체 검증은 `npm run build`로 실행합니다. 이 명령에는 학습 큐 종료 신호 검사와 테스트가 포함됩니다. 환경 변수를 설정한 셸에서 프로덕션 번들은 `npm start`로 실행합니다.

Windows에서 Node.js 22로 웹·API 번들과 TypeScript 검사를 확인했습니다. 전체 빌드는 Windows 종료 신호 테스트에서 실패했고, 기본 소켓 옵션으로는 Windows에서 API 기동이 실패했습니다. 운영용 DB 초기화와 별도 서비스 연동은 독립적으로 검증해야 합니다.

## 저작권 등록 및 라이선스

한국저작권위원회 컴퓨터프로그램저작물 등록

- 등록 제호 — AI 기반 빅데이터 플랫폼
- 등록번호 — C-2026-047295
- 등록일 — 2026년 9월 22일
- 저작자 및 등록권리자 — 주식회사 에이아이아테나

비상업적 연구·교육·개인 학습을 허용합니다. 상업적 이용에는 사전 서면 허가가 필요합니다. 재배포 조건과 문의처는 [라이선스](LICENSE)를 확인해 주세요.
