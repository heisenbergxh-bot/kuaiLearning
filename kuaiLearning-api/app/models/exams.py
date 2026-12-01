"""Shared, immutable published banks and account-scoped practice history."""

import time
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import MEDIUMTEXT
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, TimestampMixin


class ExamBank(IdMixin, TimestampMixin, Base):
    __tablename__ = "exam_banks"

    title: Mapped[str] = mapped_column(String(200))
    owner_subject: Mapped[str] = mapped_column(String(128), index=True)
    status: Mapped[str] = mapped_column(String(16), default="draft")
    audience: Mapped[list[str]] = mapped_column(JSON, default=list)
    import_errors: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    filename: Mapped[str] = mapped_column(String(255))


class ExamQuestion(IdMixin, Base):
    __tablename__ = "exam_questions"
    __table_args__ = (UniqueConstraint("bank_id", "position", name="uq_exam_question_position"),)

    bank_id: Mapped[str] = mapped_column(ForeignKey("exam_banks.id"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    kind: Mapped[int] = mapped_column(Integer)
    content: Mapped[str] = mapped_column(Text().with_variant(MEDIUMTEXT(), "mysql"))
    options: Mapped[list[dict[str, str]]] = mapped_column(JSON)
    answer: Mapped[list[str] | str] = mapped_column(JSON)
    explanation: Mapped[str] = mapped_column(Text().with_variant(MEDIUMTEXT(), "mysql"))
    source: Mapped[str] = mapped_column(String(255))
    source_row: Mapped[int] = mapped_column(Integer)


class ExamRun(IdMixin, TimestampMixin, Base):
    __tablename__ = "exam_runs"

    bank_id: Mapped[str] = mapped_column(ForeignKey("exam_banks.id"), index=True)
    owner_subject: Mapped[str] = mapped_column(String(128), index=True)
    queue: Mapped[list[str]] = mapped_column(JSON)
    position: Mapped[int] = mapped_column(Integer, default=0)
    state: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    revision: Mapped[int] = mapped_column(Integer, default=0)
    __mapper_args__ = {"version_id_col": revision, "version_id_generator": False}


class ExamAttempt(IdMixin, TimestampMixin, Base):
    __tablename__ = "exam_attempts"
    __table_args__ = (
        UniqueConstraint("run_id", "question_id", name="uq_exam_attempt_run_question"),
        Index(
            "ix_exam_attempt_owner_question_time", "owner_subject", "question_id", "recorded_at_ns"
        ),
    )

    run_id: Mapped[str] = mapped_column(ForeignKey("exam_runs.id"), index=True)
    question_id: Mapped[str] = mapped_column(ForeignKey("exam_questions.id"), index=True)
    owner_subject: Mapped[str] = mapped_column(String(128), index=True)
    answer: Mapped[list[str] | str] = mapped_column(JSON)
    correct: Mapped[bool | None] = mapped_column(Boolean)
    uncertain: Mapped[bool] = mapped_column(Boolean, default=False)
    assistance: Mapped[str] = mapped_column(String(16), default="none")
    self_assessment: Mapped[str | None] = mapped_column(String(16))
    needs_review: Mapped[bool] = mapped_column(Boolean, default=True)
    recorded_at_ns: Mapped[int] = mapped_column(BigInteger, default=time.time_ns)
