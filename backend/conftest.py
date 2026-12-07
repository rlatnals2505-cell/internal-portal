import os

# 테스트는 항상 local + 가짜 커넥터로 실행한다 (실제 데이터레이크 호출 금지)
os.environ.setdefault("ENV", "local")
os.environ.setdefault("USE_FAKE_CONNECTORS", "true")
os.environ.setdefault("ENABLE_LOCAL_LOGIN", "true")
