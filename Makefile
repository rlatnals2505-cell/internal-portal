.PHONY: install dev backend frontend worker migrate test lint typecheck new-project infer-schema

PY ?= backend/.venv/bin/python

install:
	cd backend && python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"
	cd frontend && npm install

dev:
	$(MAKE) -j2 backend frontend

backend:
	cd backend && set -a && . ../.env && set +a && .venv/bin/uvicorn app.main:app --reload --port 8000

frontend:
	cd frontend && npm run dev

worker:
	cd backend && set -a && . ../.env && set +a && .venv/bin/python -m app.worker.main

migrate:
	cd backend && set -a && . ../.env && set +a && .venv/bin/alembic upgrade head

test:
	cd backend && .venv/bin/pytest -q
	cd frontend && npm test

lint:
	cd backend && .venv/bin/ruff check app tests && .venv/bin/lint-imports
	cd frontend && npm run lint

typecheck:
	cd frontend && npm run typecheck

new-project:  # 예: make new-project name=idx_oee label=OEE category="지수 관리" kind=dashboard
	@test -n "$(name)" || (echo "사용법: make new-project name=spc_monitor [label=화면이름] [category=메뉴묶음] [kind=judgment|dashboard]" && exit 1)
	python3 scripts/new_project.py $(name) $(if $(label),--label "$(label)") $(if $(category),--category "$(category)") $(if $(kind),--kind $(kind))

infer-schema:  # 예: make infer-schema file=비용.csv args="--date 일자 --dims 설비 --metric-cols 비용,수량"
	@test -n "$(file)" || (echo "사용법: make infer-schema file=샘플.csv [args=...]" && exit 1)
	cd backend && .venv/bin/python ../scripts/infer_schema.py "$(abspath $(file))" $(args)
