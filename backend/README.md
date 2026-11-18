# LumaPOS — Backend Service (FastAPI)

FastAPI-powered backend service for LumaPOS, engineered as a clean, performant, transaction-safe modular monolith.

## Architecture & Current Status

- **Framework:** FastAPI 0.115+ (Python 3.12+)
- **Milestone Status:** **Milestone 1 Completed** (FastAPI Project Bootstrap & Liveness Probes)
- **Database Status:** Pre-database foundation. Database connections, SQLAlchemy models, and Alembic migrations are introduced in **Milestone 2**.

---

## Directory Structure

```
backend/
├── pyproject.toml              # Build and dependency configuration
├── requirements.txt            # Pinned dependencies
├── .env.example                # Sample environment variables
├── README.md                   # This documentation
├── app/
│   ├── __init__.py
│   ├── main.py                 # FastAPI application factory & lifespan
│   ├── core/
│   │   ├── __init__.py
│   │   ├── config.py           # Pydantic Settings configuration
│   │   ├── constants.py        # Monetary bounds and system constants
│   │   ├── exceptions.py       # Application exception hierarchy
│   │   └── logging.py          # Structured application logging
│   ├── schemas/
│   │   ├── __init__.py
│   │   └── common.py           # Common models and MoneyAmount validation
│   └── api/
│       ├── __init__.py
│       └── v1/
│           ├── __init__.py
│           ├── router.py       # API v1 aggregator router
│           └── endpoints/
│               ├── __init__.py
│               └── health.py   # Health and liveness probe endpoints
└── tests/
    ├── __init__.py
    ├── test_health.py          # Liveness endpoint unit tests
    └── test_money_validation.py # In-memory Decimal scale unit tests
```

---

## Local Setup & Run Instructions

### 1. Prerequisites
- Python 3.12+ (tested with Python 3.14)
- Git

### 2. Environment Setup
From the `backend/` directory:

```bash
# Create a virtual environment
python -m venv .venv

# Activate virtual environment
# Windows (PowerShell):
.venv\Scripts\Activate.ps1
# Linux / macOS:
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt
```

### 3. Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

### 4. Running the Development Server
From the `backend/` directory:
```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```
Or from the workspace root:
```bash
python -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

### 5. Running the Test Suite
From the workspace root:
```bash
python -m pytest backend/tests -v
```
Or from the `backend/` directory:
```bash
pytest -v
```

---

## Available Endpoints (Milestone 1 Scope)

| Method | Path | Description | Response Model |
|---|---|---|---|
| `GET` | `/health` | Root unversioned liveness probe (container/load-balancer check) | `{"status": "healthy"}` |
| `GET` | `/api/v1/health` | Versioned application liveness probe | `{"status": "healthy"}` |
| `GET` | `/docs` | OpenAPI interactive Swagger UI documentation | HTML |
| `GET` | `/redoc` | OpenAPI interactive ReDoc documentation | HTML |
