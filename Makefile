.PHONY: dev test build backend frontend

dev:
	@echo "Starting SynthGuard backend (port 8000) and frontend (port 5173)..."
	@trap 'kill 0' EXIT; \
	(cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000) & \
	(cd frontend && npm run dev) & \
	wait

backend:
	cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000

frontend:
	cd frontend && npm run dev

test:
	cd backend && .venv/bin/pytest -v

build:
	cd frontend && npm run build
