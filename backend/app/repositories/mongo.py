"""MongoDB 구현 자리 (설계 문서 케이스 B). PostgreSQL을 쓸 수 없을 때만 구현한다.

구현 시 지킬 것:
- judgments: {project, target_key} 고유 인덱스, version 조건 find_one_and_update
- 현재 상태 갱신 + 이력 insert는 다중 문서 트랜잭션 (레플리카셋 필수)
- judgment_history: 앱 역할은 find/insert만
- query_cache: expires_at TTL 인덱스
"""


class MongoJudgmentRepo:  # pragma: no cover
    def __init__(self, *_: object) -> None:
        raise NotImplementedError("DB_BACKEND=mongo는 아직 구현되지 않았습니다. 설계 문서 케이스 B 참고.")
