# TODO(확인 필요): 베이스 이미지는 사내 컨테이너 레지스트리 미러 경로로 바꾼다 (예: registry.internal/library/node:20)
# 1단계: 프론트 빌드 (Node는 빌드할 때만 사용)
FROM node:20-slim AS fe
WORKDIR /fe
COPY frontend/package.json frontend/package-lock.json* frontend/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY frontend/ .
ARG VITE_ENV=prod
ENV VITE_ENV=$VITE_ENV
RUN npm run build

# 2단계: Python 앱 (실행되는 서버는 FastAPI 하나)
FROM python:3.11-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1
COPY pip.conf /etc/pip.conf
COPY backend/pyproject.toml ./
COPY backend/app ./app
COPY backend/migrations ./migrations
COPY backend/alembic.ini ./
RUN pip install --no-cache-dir .
COPY --from=fe /fe/dist ./static
RUN useradd -m appuser
USER appuser
EXPOSE 8000
# 웹: 기본 CMD / worker: 앱 서비스 실행 명령을 `python -m app.worker.main`으로 지정
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "4", "--proxy-headers"]
