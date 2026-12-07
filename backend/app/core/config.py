"""앱 설정. 모든 값은 환경변수(.env)에서 읽는다. 비밀값을 코드에 넣지 않는다."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    env: Literal["local", "dev", "prod"] = "local"
    app_name: str = "사내 판정 포털"

    # DB
    db_backend: Literal["postgres", "mongo"] = "postgres"
    database_url: str = "postgresql+asyncpg://portal:portal@localhost:5432/portal"
    db_pool_size: int = 5

    # 세션·인증
    session_secret: str = "change-me-local-only"
    session_hours: int = 8
    session_cookie: str = "portal_session"
    admin_emp_nos: list[str] = Field(default_factory=list)  # 초기 관리자. 이후는 관리 화면에서
    enable_local_login: bool = True  # local 전용 가짜 로그인
    sso_mode: Literal["none", "oidc", "saml"] = "none"  # TODO: 회사 SSO 방식 확인 후 설정

    # 커넥터
    use_fake_connectors: bool = True
    starrocks_url: str = ""
    starrocks_token: str = ""  # 클라우드 비밀 저장소에서 주입. 저장소·CI 변수에 평문 금지
    starrocks_timeout_sec: float = 30.0
    starrocks_max_concurrency: int = 5
    starrocks_max_rows: int = 500_000
    notifier_url: str = ""
    notifier_token: str = ""

    # 캐시
    memory_cache_sec: int = 60
    memory_cache_max_entries: int = 200  # 프로세스 메모리에 둘 DataFrame 최대 개수 (넘으면 오래된 것부터 버림)
    refresh_min_interval_sec: int = 60

    # 정적 파일 (빌드된 프론트)
    static_dir: str = "static"

    @model_validator(mode="after")
    def _guard_local_login(self) -> "Settings":
        if self.env != "local" and self.enable_local_login:
            raise ValueError("enable_local_login은 env=local에서만 켤 수 있습니다.")
        if self.env == "prod" and self.session_secret.startswith("change-me"):
            raise ValueError("prod에서는 session_secret을 반드시 설정해야 합니다.")
        if self.env == "prod" and self.use_fake_connectors:
            raise ValueError("prod에서는 가짜 커넥터를 쓸 수 없습니다.")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
