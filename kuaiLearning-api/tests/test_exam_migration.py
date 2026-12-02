import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect


def test_exam_migration_upgrade_and_downgrade() -> None:
    path = Path(__file__).parents[1] / "alembic/versions/20261105_0009_exam_practice.py"
    spec = importlib.util.spec_from_file_location("exam_migration", path)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
            assert set(inspect(connection).get_table_names()) == {
                "exam_banks",
                "exam_questions",
                "exam_runs",
                "exam_attempts",
            }
            assert any(
                index["name"] == "ix_exam_attempt_owner_question_time"
                for index in inspect(connection).get_indexes("exam_attempts")
            )
            migration.downgrade()
            assert inspect(connection).get_table_names() == []
    engine.dispose()


def test_retake_migration_replaces_unique_question_constraint() -> None:
    versions = Path(__file__).parents[1] / "alembic/versions"
    modules = []
    for name in ("20261105_0009_exam_practice.py", "20261202_0010_exam_retake_history.py"):
        spec = importlib.util.spec_from_file_location(name, versions / name)
        assert spec is not None and spec.loader is not None
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)
        modules.append(migration)
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            for migration in modules:
                migration.upgrade()
            assert not inspect(connection).get_unique_constraints("exam_attempts")
            assert "ix_exam_attempt_run_question" in {
                index["name"] for index in inspect(connection).get_indexes("exam_attempts")
            }
    engine.dispose()
