# Retail AI — Dispatch Sale Analytics MVP

RAG-powered financial analytics platform for dispatch & sales reporting.
Multi-language (English, Arabic, Urdu, French) with voice input and AI chat.

## Stack

| Layer      | Technology                              |
|------------|-----------------------------------------|
| Backend    | Node.js 20 + Express + Prisma           |
| Database   | PostgreSQL 16 + pgvector + Redis        |
| AI / RAG   | LangChain.js + Ollama + pgvector        |
| Frontend   | Vite + React 18 + TailwindCSS           |
| i18n       | react-i18next (en, ar, ur, fr + RTL)   |
| Voice      | Whisper (offline STT, 99 languages)     |
| DevOps     | Docker Compose                          |

## Quick Start

```bash
# 1. Clone
git clone https://github.com/tariqsulehri/retail-ai.git
cd retail-ai

# 2. Start infrastructure
docker compose up -d postgres redis ollama

# 3. Backend setup
cd backend
cp .env.example .env        # fill in your values
npm install
npm run db:setup            # push schema + SQL migrations + seed

# 4. Pull LLM models (one-time, ~4GB)
docker exec disp_ollama ollama pull llama3
docker exec disp_ollama ollama pull nomic-embed-text

# 5. Frontend setup
cd ../frontend
npm install

# 6. Run both dev servers
# Terminal 1:
cd backend  && npm run dev   # → http://localhost:3001

# Terminal 2:
cd frontend && npm run dev   # → http://localhost:5173
```

## Project Structure

```
retail-ai/
├── backend/
│   ├── src/
│   │   ├── server.js
│   │   ├── api/routes/        ingest, analytics, rag, auth
│   │   ├── ingestion/         PDF + CSV + DB adapters
│   │   ├── analytics/         KPI, branch, items, hierarchy
│   │   ├── rag/               LangChain agent + pgvector
│   │   └── voice/             Whisper STT pipeline
│   ├── prisma/schema.prisma
│   ├── migrations/            pgvector, materialized views
│   └── seeds/seed.js          18 items × 4 languages
│
├── frontend/
│   ├── src/
│   │   ├── App.jsx            Routes + RTL/LTR sync
│   │   ├── pages/             Dashboard, Branches, Items, Chat, Upload
│   │   ├── components/        Charts, Layout, ChatUI
│   │   ├── store/             Zustand: auth + locale
│   │   ├── api/client.js      Axios + JWT interceptor
│   │   └── i18n/locales/      en, ar, ur, fr JSON
│   └── vite.config.js         Proxy /api → :3001
│
└── docker-compose.yml
```

## Default Login
- **Email:** admin@company.com
- **Password:** admin123

## Supported Languages
| Language | Code | Direction |
|----------|------|-----------|
| English  | en   | LTR       |
| Urdu     | ur   | RTL       |
| Arabic   | ar   | RTL       |
| French   | fr   | LTR       |
