"""Shared exam banks and personal practice, independent of learning workspaces."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import MEDIUMTEXT

from alembic import op

revision = "20261105_0009"
down_revision = "20261025_0008"
branch_labels = None
depends_on = None


def timestamps():
    return [
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    ]


def upgrade() -> None:
    op.create_table(
        "exam_banks",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("owner_subject", sa.String(128), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("audience", sa.JSON(), nullable=False),
        sa.Column("import_errors", sa.JSON(), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        *timestamps(),
    )
    op.create_index("ix_exam_banks_owner_subject", "exam_banks", ["owner_subject"])
    op.create_table(
        "exam_questions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("bank_id", sa.String(36), sa.ForeignKey("exam_banks.id"), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("kind", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text().with_variant(MEDIUMTEXT(), "mysql"), nullable=False),
        sa.Column("options", sa.JSON(), nullable=False),
        sa.Column("answer", sa.JSON(), nullable=False),
        sa.Column("explanation", sa.Text().with_variant(MEDIUMTEXT(), "mysql"), nullable=False),
        sa.Column("source", sa.String(255), nullable=False),
        sa.Column("source_row", sa.Integer(), nullable=False),
        sa.UniqueConstraint("bank_id", "position", name="uq_exam_question_position"),
    )
    op.create_index("ix_exam_questions_bank_id", "exam_questions", ["bank_id"])
    op.create_table(
        "exam_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("bank_id", sa.String(36), sa.ForeignKey("exam_banks.id"), nullable=False),
        sa.Column("owner_subject", sa.String(128), nullable=False),
        sa.Column("queue", sa.JSON(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("state", sa.JSON(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        *timestamps(),
    )
    op.create_index("ix_exam_runs_bank_id", "exam_runs", ["bank_id"])
    op.create_index("ix_exam_runs_owner_subject", "exam_runs", ["owner_subject"])
    op.create_table(
        "exam_attempts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("run_id", sa.String(36), sa.ForeignKey("exam_runs.id"), nullable=False),
        sa.Column("question_id", sa.String(36), sa.ForeignKey("exam_questions.id"), nullable=False),
        sa.Column("owner_subject", sa.String(128), nullable=False),
        sa.Column("answer", sa.JSON(), nullable=False),
        sa.Column("correct", sa.Boolean()),
        sa.Column("uncertain", sa.Boolean(), nullable=False),
        sa.Column("assistance", sa.String(16), nullable=False),
        sa.Column("self_assessment", sa.String(16)),
        sa.Column("needs_review", sa.Boolean(), nullable=False),
        *timestamps(),
        sa.Column("recorded_at_ns", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("run_id", "question_id", name="uq_exam_attempt_run_question"),
    )
    for column in ("run_id", "question_id", "owner_subject"):
        op.create_index(f"ix_exam_attempts_{column}", "exam_attempts", [column])
    op.create_index(
        "ix_exam_attempt_owner_question_time",
        "exam_attempts",
        ["owner_subject", "question_id", "recorded_at_ns"],
    )


def downgrade() -> None:
    for name in ("exam_attempts", "exam_runs", "exam_questions", "exam_banks"):
        op.drop_table(name)
