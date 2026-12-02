"""Allow repeated attempts within a bank's ongoing practice."""

from alembic import op

revision = "20261202_0010"
down_revision = "20261105_0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("exam_attempts") as batch:
        batch.drop_constraint("uq_exam_attempt_run_question", type_="unique")
        batch.create_index("ix_exam_attempt_run_question", ["run_id", "question_id"])


def downgrade() -> None:
    with op.batch_alter_table("exam_attempts") as batch:
        batch.create_unique_constraint("uq_exam_attempt_run_question", ["run_id", "question_id"])
        batch.drop_index("ix_exam_attempt_run_question")
