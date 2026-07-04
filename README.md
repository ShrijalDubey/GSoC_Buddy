# Atlo

Atlo is an interactive dependency mapping and issue-triage platform for GitHub codebases.

## Prerequisites
* Python 3.10+
* PostgreSQL 16+ running locally on port 5432 (or running via docker-compose)
* Node.js 18+

## Database Setup
1. Configure your environment variables in `backend/.env`:
   ```env
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/atlo
   ```
2. Run database migrations:
   ```bash
   alembic upgrade head
   ```

## Development
To start the FastAPI backend:
```bash
uvicorn backend.main:app --reload --port 8000
```

To start the Vite React frontend:
```bash
cd frontend
npm run dev
```
