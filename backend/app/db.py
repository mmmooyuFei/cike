from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, pool_pre_ping=True, connect_args=connect_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    from . import models  # noqa: F401

    Base.metadata.create_all(engine)
    _ensure_session_columns()
    _ensure_milestone_columns()


def _ensure_session_columns() -> None:
    """Add OIDC lifecycle columns to an existing sessions table."""
    inspector = inspect(engine)
    if "sessions" not in inspector.get_table_names():
        return
    existing = {column["name"] for column in inspector.get_columns("sessions")}
    additions = {
        "idp_refresh_token": "ALTER TABLE sessions ADD COLUMN idp_refresh_token TEXT",
        "idp_token_expires_at": "ALTER TABLE sessions ADD COLUMN idp_token_expires_at TIMESTAMP",
        "idp_checked_at": "ALTER TABLE sessions ADD COLUMN idp_checked_at TIMESTAMP",
    }
    with engine.begin() as connection:
        for name, statement in additions.items():
            if name not in existing:
                connection.execute(text(statement))


def _ensure_milestone_columns() -> None:
    """为已有库补上里程碑的总额，并把进度放宽为小数。"""
    inspector = inspect(engine)
    if "milestones" not in inspector.get_table_names():
        return
    columns = {column["name"]: column for column in inspector.get_columns("milestones")}
    statements: list[str] = []
    if "total" not in columns:
        statements.append("ALTER TABLE milestones ADD COLUMN total NUMERIC(18, 4)")
    if engine.dialect.name == "postgresql":
        progress = columns.get("progress")
        if progress is not None and not str(progress["type"]).upper().startswith("NUMERIC"):
            statements.append(
                "ALTER TABLE milestones ALTER COLUMN progress TYPE NUMERIC(12, 4) USING progress::numeric"
            )
    if not statements:
        return
    with engine.begin() as connection:
        for statement in statements:
            connection.execute(text(statement))
