<p align="center">
  <img src="docs/images/banner.png" alt="AI Customer Support Agent" width="100%">
</p>

<h1 align="center">AI Customer Support Agent</h1>

<p align="center">
  A multi-tenant support agent that answers from a company's own documents,<br>
  carries out multi-step requests, and asks a human before sensitive actions.
</p>

<p align="center">
  <a href="#architecture"><img src="https://img.shields.io/badge/Architecture-0b1a30?style=for-the-badge" alt="Architecture"></a>
  <a href="#design-decisions"><img src="https://img.shields.io/badge/Design%20decisions-0b1a30?style=for-the-badge" alt="Design decisions"></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Quick%20start-2dd4bf?style=for-the-badge" alt="Quick start"></a>
  <a href="docs/REFERENCE.md"><img src="https://img.shields.io/badge/Full%20reference-0b1a30?style=for-the-badge" alt="Full reference"></a>
</p>

<!-- TODO (Rafin): add a demo here, then delete this comment.
<p align="center"><img src="docs/images/demo.gif" alt="Demo: asking a question and approving a refund" width="90%"></p>
-->

## What it does

- **Answers from your documents.** Upload PDF, Word or text files, including scanned PDFs through OCR. The agent checks its own answers against the source before replying.
- **Handles multi-step requests.** A planner breaks the request into steps, and an executor runs them in order and tracks each one.
- **Asks before acting.** Refunds above 500 wait for a person to decide. The remaining steps run once they approve.
- **Remembers customers.** Lasting facts, such as a preferred payment method, carry over to later conversations.
- **Keeps tenants apart.** Each company's documents, conversations and memory are isolated.
- **Streams its replies.** The web app shows each reply as it is written, with live progress.

<!-- TODO (Rafin): add two screenshots, then delete this comment.
<table>
  <tr>
    <td width="50%"><img src="docs/images/chat.png" alt="Streaming chat"></td>
    <td width="50%"><img src="docs/images/approval.png" alt="Approval request"></td>
  </tr>
  <tr>
    <td align="center">Streaming chat with live progress</td>
    <td align="center">A refund waiting for approval</td>
  </tr>
</table>
-->

## Architecture

Every message goes through a router, which picks the simplest path that can handle it.

```mermaid
flowchart TD
    U[Customer message] --> R{Router}
    R -->|small talk| D[Direct reply]
    R -->|unclear| Q[Clarifying question]
    R -->|one task| W[Run one workflow]
    R -->|several tasks| P[Planner]
    P --> V{Plan valid?}
    V -->|no, retry| P
    V -->|retries used up| A
    V -->|yes| E[Executor]
    E --> C{All steps closed?}
    C -->|no, retry| E
    E -->|needs approval| H[Save plan and pause]
    H -->|tell the customer| A
    H -.->|after a human decides| E
    D --> A[Compose reply]
    Q --> A
    W --> A
    C -->|yes, or retries used up| A
```

The router and planner can use three workflows:

| Workflow | Purpose |
|---|---|
| **Self-correcting RAG** | Answers questions from the tenant's documents |
| **Live data** | Reads live information through MCP tools, limited to those allowed for the tenant |
| **Actions** | Checks, approves, runs and verifies actions such as refunds and cancellations |

### How the RAG corrects itself

```mermaid
flowchart LR
    Q[Question] --> K{Documents needed?}
    K -->|no| DA[Answer directly]
    K -->|yes| R[Retrieve]
    R --> G{Relevant?}
    G -->|no| N[Say no answer was found]
    G -->|yes| A[Write answer]
    A --> S{Supported by the source?}
    S -->|no| X[Revise answer]
    X --> S
    S -->|yes| U{Answers the question?}
    U -->|no| W[Rewrite question]
    W --> R
    U -->|yes| F[Reply]
```

Both loops have a limit of two attempts by default. When the limit is reached, the agent says it found no answer instead of guessing.

## Design decisions

| Decision | Why |
|---|---|
| **Tenant isolation is enforced twice** | Every query filters by tenant, and PostgreSQL row-level security blocks other tenants' rows even if a query forgets the filter. The app refuses to use a database role that could bypass this. |
| **An approval is a database row, not a paused process** | Pending approvals survive restarts and redeployments. A lock and a guarded update stop two people deciding the same request. |
| **The model proposes, the code decides** | The model writes the plan, but code validates it, enforces step order and applies approval rules. |
| **Every loop has a limit** | Planning, execution, answer revision and tool use all stop at a set number of attempts, so cost and time stay bounded. |
| **Long conversations are compacted in layers** | Actions are kept as exact records, older messages are summarised, and recent ones stay word for word. A summary can never change what the agent actually did. |
| **Tool access is denied by default** | A tenant can use an MCP tool only if it is on that tenant's allowlist. |

## Tech stack

| Area | Technologies |
|---|---|
| **AI** | LangGraph, LangChain, OpenAI, MCP |
| **Backend** | Python 3.12, FastAPI, Pydantic, Server-Sent Events |
| **Data** | PostgreSQL 17 with row-level security, Qdrant |
| **Documents** | PyMuPDF, Tesseract OCR, python-docx |
| **Frontend** | Next.js, React, TypeScript, Tailwind CSS |

## Quick start

You need Python 3.12+, [uv](https://docs.astral.sh/uv/), Docker, Node.js (version in `web/.nvmrc`) and an OpenAI API key. Scanned PDFs also need Tesseract.

```bash
# 1. Start Qdrant and PostgreSQL
docker compose up -d

# 2. Install, then set OPENAI_API_KEY in .env
uv sync
cp .env.example .env

# 3. Start the API: http://127.0.0.1:8000/docs
uv run uvicorn app.main:app --reload
```

In a second terminal:

```bash
# 4. Start the web app: http://127.0.0.1:3000
cd web
npm install
npm run dev
```

Upload a document on the home page, then ask about it on `/chat`. All settings are in the [full reference](docs/REFERENCE.md#configuration).

### Tests

```bash
uv run pytest
```

The test uploads the same file name for two tenants through the real API and checks that neither can see the other's content. It needs Qdrant running and an OpenAI key; without them it is skipped.

## Project structure

```
src/app/
├── api/              HTTP endpoints: documents, search, conversations, approvals
├── application/      Conversation turns, compaction, retrieval, document processing
├── domain/           Data models and tenant-scoped database access
├── graphs/
│   ├── orchestrator/ Router, planner, executor and reply composer
│   ├── knowledge/    Self-correcting RAG
│   ├── live_data/    MCP tool agent
│   ├── actions/      Business actions
│   └── approval/     Approval rules
├── ingestion/        Upload validation and pipeline
└── infrastructure/   PostgreSQL, Qdrant, models, MCP, settings
web/                  Next.js app
specs/                Architecture and task documents
```

## Limitations

- Refunds and cancellations run against a mock, in-memory store, not a real shop.
- There is no login yet. The tenant and user are supplied by the caller, so do not expose it publicly.
- Automated tests cover tenant isolation only.
- Answer quality has not been measured with an evaluation set yet.

---

<p align="center">Built by <a href="https://github.com/RaF-in">Rafin Neaz</a> · <a href="https://www.linkedin.com/in/rafin-neaz">LinkedIn</a></p>
