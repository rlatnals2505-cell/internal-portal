"""배치 worker. 웹과 같은 이미지로 별도 앱 서비스에서 `python -m app.worker.main`으로 실행한다.

- 프로젝트 config의 jobs를 KST cron으로 등록
- 실행 전 데이터 준비 확인(ready_check): 준비 안 되면 ready_poll_min마다 재확인, ready_wait_until까지 없으면 실패
- 실행 기록은 ops.batch_runs, 같은 작업 동시 실행은 PostgreSQL advisory lock으로 방지
- 웹에서 요청한 수동 재실행(ops.batch_requests)을 30초마다 가져가 실행
- 정리 작업: 만료 캐시 삭제, 커넥터 토큰 점검, emp 동기화, 보존 기간 지난 데이터 삭제, 사용 통계 집계
"""

import asyncio
import logging
import zlib
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy import insert, select, text, update

from app.connectors import get_connectors
from app.core.config import get_settings
from app.core.db import get_engine, get_sessionmaker
from app.core.logging import setup_logging
from app.core.models import BatchRequest, BatchRun, Project, ProjectMember, User
from app.core.project import Job, ProjectContext, ProjectModule, discover_projects
from app.repositories.postgres import PgCacheRepo

KST = ZoneInfo("Asia/Seoul")
log = logging.getLogger("app.worker")


async def _managers(code: str) -> list[str]:
    async with get_sessionmaker()() as s:
        admins = (await s.scalars(select(User.emp_no).where(User.is_admin.is_(True)))).all()
        managers = (await s.scalars(
            select(User.emp_no).join(ProjectMember, ProjectMember.user_id == User.id)
            .join(Project, Project.id == ProjectMember.project_id)
            .where(Project.code == code, ProjectMember.role == "manager")
        )).all()
    return sorted(set(admins) | set(managers))


async def run_job(module: ProjectModule, job: Job, triggered_by: int | None = None, params: dict | None = None) -> None:
    code = module.project.code
    lock_id = zlib.crc32(f"{code}:{job.name}".encode())
    # advisory lock은 커넥션(세션) 단위다. Session은 commit 때 커넥션을 풀에 돌려주므로
    # 락은 작업이 끝날 때까지 쥐고 있는 전용 커넥션에서 잡고 푼다.
    async with get_engine().connect() as lock_conn:
        got = await lock_conn.scalar(text("SELECT pg_try_advisory_lock(:id)"), {"id": lock_id})
        await lock_conn.commit()
        if not got:
            log.info("job already running", extra={"fields": {"project_code": code, "job": job.name}})
            return
        try:
            await _run_locked(module, job, triggered_by, params)
        finally:
            await lock_conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": lock_id})
            await lock_conn.commit()


async def _run_locked(module: ProjectModule, job: Job, triggered_by: int | None, params: dict | None) -> None:
    code = module.project.code
    async with get_sessionmaker()() as s:
        pid = await s.scalar(select(Project.id).where(Project.code == code))
        run_id = await s.scalar(insert(BatchRun).values(project_id=pid, job_name=job.name, status="waiting",
                                                        triggered_by=triggered_by).returning(BatchRun.id))
        await s.commit()
        ctx = ProjectContext(project=module.project, connectors=get_connectors())
        try:
            # 1) 데이터 준비 확인
            if job.ready_check and triggered_by is None:
                ready = module.resolve(job.ready_check)
                hh, mm = map(int, job.ready_wait_until.split(":"))
                deadline = datetime.combine(datetime.now(KST).date(), time(hh, mm), KST)
                while not await ready(ctx):
                    if datetime.now(KST) >= deadline:
                        raise RuntimeError(f"원본 데이터 준비 지연 ({job.ready_wait_until} 초과)")
                    await asyncio.sleep(job.ready_poll_min * 60)
            await s.execute(update(BatchRun).where(BatchRun.id == run_id).values(status="running"))
            await s.commit()

            # 2) 실행 (재시도 포함)
            func = module.resolve(job.func)
            last_exc: Exception | None = None
            for attempt in range(job.retries + 1):
                try:
                    result = await asyncio.wait_for(func(ctx, run_id=run_id, params=params or {}),
                                                    timeout=job.timeout_min * 60)
                    rows = (result or {}).get("rows")
                    as_of = (result or {}).get("data_as_of")
                    await s.execute(update(BatchRun).where(BatchRun.id == run_id).values(
                        status="success", finished_at=datetime.now(UTC), row_count=rows, data_as_of=as_of))
                    await s.commit()
                    await get_connectors().notifier.resolve(f"batch:{code}:{job.name}", f"{code} {job.name}",
                                                            await _managers(code))
                    return
                except Exception as exc:  # noqa: BLE001
                    last_exc = exc
                    log.exception("job attempt failed", extra={"fields": {"project_code": code, "job": job.name,
                                                                          "attempt": attempt + 1}})
                    if attempt < job.retries:
                        await asyncio.sleep(job.retry_delay_min * 60)
            raise last_exc or RuntimeError("unknown")
        except Exception as exc:  # noqa: BLE001
            await s.rollback()
            await s.execute(update(BatchRun).where(BatchRun.id == run_id).values(
                status="failed", finished_at=datetime.now(UTC), error=str(exc)[:2000]))
            await s.commit()
            await get_connectors().notifier.send(
                f"batch:{code}:{job.name}", f"[배치 실패] {code} {job.name}: {str(exc)[:200]}", await _managers(code),
                "error")


# create_task 결과를 참조하지 않으면 실행 중에 GC로 사라질 수 있다 (asyncio 문서 주의 사항).
_background: set[asyncio.Task[None]] = set()


async def poll_manual_requests() -> None:
    registry = discover_projects()
    async with get_sessionmaker()() as s:
        reqs = (await s.scalars(select(BatchRequest).where(BatchRequest.picked_at.is_(None))
                                .order_by(BatchRequest.requested_at).limit(5).with_for_update(skip_locked=True))).all()
        for r in reqs:
            r.picked_at = datetime.now(UTC)
        await s.commit()
    for r in reqs:
        module = registry.get(r.project_code)
        job = next((j for j in module.project.jobs if j.name == r.job_name), None) if module else None
        if module and job:
            task = asyncio.create_task(run_job(module, job, triggered_by=r.requested_by, params=r.params))
            _background.add(task)
            task.add_done_callback(_background.discard)


async def purge_cache() -> None:
    async with get_sessionmaker()() as s:
        n = await PgCacheRepo(s).purge_expired()
    log.info("cache purged", extra={"fields": {"rows": n}})


async def check_connectors() -> None:
    for c in get_connectors().all():
        status = await c.health()
        key = f"connector:{status['source']}"
        async with get_sessionmaker()() as s:
            admins = list((await s.scalars(select(User.emp_no).where(User.is_admin.is_(True)))).all())
        if not status.get("ok"):
            await get_connectors().notifier.send(key, f"[커넥터 이상] {status}", admins, "error")
        else:
            await get_connectors().notifier.resolve(key, f"커넥터 {status['source']}", admins)


async def daily_housekeeping() -> None:
    """TODO: emp 동기화(퇴사자 비활성화), 90일 지난 배치 결과 삭제, 30일 지난 request_log 삭제, usage_daily 집계."""
    async with get_sessionmaker()() as s:
        await s.execute(text("DELETE FROM ops.request_log WHERE ts < now() - interval '30 days'"))
        await s.commit()


async def main() -> None:
    setup_logging()
    get_settings()
    sched = AsyncIOScheduler(timezone=KST)
    for module in discover_projects().values():
        for job in module.project.jobs:
            sched.add_job(run_job, CronTrigger.from_crontab(job.cron, timezone=KST), args=[module, job],
                          id=f"{module.project.code}:{job.name}", max_instances=1, coalesce=True)
    sched.add_job(poll_manual_requests, "interval", seconds=30, id="manual-requests")
    sched.add_job(purge_cache, "interval", minutes=10, id="purge-cache")
    sched.add_job(check_connectors, "interval", minutes=30, id="check-connectors",
                  next_run_time=datetime.now(KST) + timedelta(seconds=10))
    sched.add_job(daily_housekeeping, CronTrigger(hour=3, minute=10, timezone=KST), id="housekeeping")
    sched.start()
    log.info("worker started", extra={"fields": {"jobs": [j.id for j in sched.get_jobs()]}})
    await asyncio.Event().wait()


if __name__ == "__main__":
    asyncio.run(main())
