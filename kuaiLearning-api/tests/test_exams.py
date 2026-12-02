import asyncio
import random
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import httpx
import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from test_exam_import import ROWS, workbook_bytes

from app.core.config import Settings, get_settings
from app.db.base import Base
from app.db.session import get_db_session
from app.main import create_app
from app.services.model_gateway import ModelGatewayError, get_model_gateway

ROOT = "/api/v1/exams"


@asynccontextmanager
async def exam_app():  # type: ignore[no-untyped-def]
    engine = create_async_engine("sqlite+aiosqlite://")

    @event.listens_for(engine.sync_engine, "connect")
    def foreign_keys(connection, _record):  # type: ignore[no-untyped-def]
        connection.execute("PRAGMA foreign_keys=ON")

    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    settings = Settings(_env_file=None, app_env="test", exam_admin_subjects=["alice"])
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings

    async def database() -> AsyncIterator:
        async with sessions() as session:
            yield session

    app.dependency_overrides[get_db_session] = database
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers={"X-Debug-User": "alice"},
    ) as client:
        yield client, app
    await engine.dispose()


async def upload(client: httpx.AsyncClient, rows: list[list[object]]) -> str:
    response = await client.post(
        f"{ROOT}/import",
        data={"title": "制度考试"},
        files={"file": ("q.xlsx", workbook_bytes(rows))},
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def start(client: httpx.AsyncClient, bank: str, **kwargs: Any) -> dict[str, Any]:
    response = await client.post(f"{ROOT}/{bank}/runs", json={"limit": 20} | kwargs)
    assert response.status_code == 201, response.text
    result = await client.get(f"{ROOT}/runs/{response.json()['id']}")
    assert result.status_code == 200
    return result.json()


async def action(
    client: httpx.AsyncClient, run: dict[str, Any], name: str, **kwargs: Any
) -> dict[str, Any]:
    response = await client.post(
        f"{ROOT}/runs/{run['id']}/action",
        json={"revision": run["revision"], "action": name} | kwargs,
    )
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.asyncio
async def test_import_admin_validation_and_immutable_publication() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, ROWS + [[1, "错误行", "A.一|B.二", "D"]])
        preview = (await client.get(f"{ROOT}/{bank}/preview")).json()
        assert preview["count"] == 4
        assert preview["errors"][0]["row"] == 6
        assert (await client.post(f"{ROOT}/{bank}/publish", json={})).status_code == 409
        client.headers["X-Debug-User"] = "bob"
        assert (await client.get(ROOT)).json()["items"] == []
        assert (await client.get(f"{ROOT}/{bank}/preview")).status_code == 403
        assert (await client.post(f"{ROOT}/{bank}/publish", json={})).status_code == 403
        assert (
            await client.post(
                f"{ROOT}/import", data={"title": "x"}, files={"file": ("x.xlsx", b"x")}
            )
        ).status_code == 403
        client.headers["X-Debug-User"] = "alice"
        good = await upload(client, ROWS)
        assert (
            await client.post(f"{ROOT}/{good}/publish", json={"audience": ["bob"]})
        ).status_code == 200
        assert (await client.post(f"{ROOT}/{good}/publish", json={})).status_code == 409
        assert (await client.delete(f"{ROOT}/{good}")).status_code == 409
        assert (await client.post(f"{ROOT}/{good}/runs", json={})).status_code == 404
        client.headers["X-Debug-User"] = "bob"
        assert len((await client.get(ROOT)).json()["items"]) == 1
        assert (await client.get(f"{ROOT}/{good}/preview")).status_code == 403
        await start(client, good)
        client.headers["X-Debug-User"] = "alice"
        assert (await client.delete(f"{ROOT}/{bank}")).status_code == 204


@pytest.mark.asyncio
async def test_answers_hidden_drafts_resume_exact_grading_review_and_owner_isolation() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, [ROWS[2]])
        await client.post(f"{ROOT}/{bank}/publish", json={})
        run = await start(client, bank)
        assert "answer" not in run["question"] and "explanation" not in run["question"]
        assert "feedback" not in run["state"]
        original = run
        run = await action(client, run, "save", selected=["C"], uncertain=True)
        stale = await client.post(
            f"{ROOT}/runs/{run['id']}/action",
            json={"revision": original["revision"], "action": "save"},
        )
        assert stale.status_code == 409
        restored = (await client.get(f"{ROOT}/runs/{run['id']}")).json()
        assert restored["state"]["selected"] == ["C"]
        assert (await client.get(ROOT)).json()["items"][0]["resume_id"] == run["id"]
        client.headers["X-Debug-User"] = "bob"
        assert (await client.get(f"{ROOT}/runs/{run['id']}")).status_code == 404
        assert (await client.get(ROOT)).json()["items"][0]["answered"] == 0
        client.headers["X-Debug-User"] = "alice"
        run = await action(client, run, "submit", selected=["A"])
        assert run["state"]["correct"] is False
        assert run["state"]["feedback"]["answer"] == ["C", "A"]
        await action(client, run, "next")
        assert (await client.get(ROOT)).json()["items"][0]["review"] == 1
        review = await start(client, bank, mode="review")
        review = await action(client, review, "submit", selected=["A", "C"])
        assert review["state"]["correct"] is True
        item = (await client.get(ROOT)).json()["items"][0]
        assert item["review"] == 0 and item["independent"] == 1
        assert (
            await client.post(f"{ROOT}/{bank}/runs", json={"mode": "review"})
        ).status_code == 409


@pytest.mark.asyncio
async def test_one_bank_practice_reuses_progress_and_allows_retake() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, ROWS)
        await client.post(f"{ROOT}/{bank}/publish", json={})
        legacy = await start(client, bank, mode="sequential", limit=None)
        legacy = await action(client, legacy, "submit", selected=["B"])
        legacy = await action(client, legacy, "next")
        await action(client, legacy, "save", selected=["B"])

        entry = f"{ROOT}/{bank}/practice"
        response = await client.post(entry, json={})
        assert response.status_code == 200, response.text
        practice_id = response.json()["id"]
        assert (await client.post(entry, json={})).json()["id"] == practice_id
        run = (await client.get(f"{ROOT}/runs/{practice_id}")).json()
        assert run["bank_answered"] == 1 and run["bank_total"] == 4
        assert run["answered_positions"] == run["wrong_positions"] == [0]
        assert run["question"]["number"] == 2 and run["state"]["selected"] == ["B"]

        run = await action(client, run, "change_mode", mode="wrong")
        assert run["id"] == practice_id and run["question_numbers"] == [1]
        assert run["state"]["retaking"] and "feedback" not in run["state"]
        run = await action(client, run, "submit", selected=["A"])
        assert run["wrong_count"] == 0 and run["bank_answered"] == 1
        assert run["state"]["correct"]
        run = await action(client, run, "redo")
        assert not run["state"].get("submitted") and "feedback" not in run["state"]
        run = await action(client, run, "submit", selected=["A"])
        run = await action(client, run, "change_mode", mode="sequential")
        assert run["id"] == practice_id and run["answered_positions"] == [0]
        run = await action(client, run, "jump", target=1)
        assert run["state"]["selected"] == ["B"]
        assert (await client.get(ROOT)).json()["items"][0]["has_practice"] is True
        client.headers["X-Debug-User"] = "bob"
        assert (await client.get(f"{ROOT}/runs/{practice_id}")).status_code == 404
        response = await client.post(entry, json={})
        assert response.json()["id"] != practice_id


@pytest.mark.asyncio
async def test_practice_history_lists_individual_runs_with_private_progress() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, ROWS)
        await client.post(f"{ROOT}/{bank}/publish", json={})
        unfinished = await start(client, bank, mode="random", limit=3)
        finished = await start(client, bank, mode="sequential", kind=0)
        finished = await action(client, finished, "submit", selected=["A"])
        await action(client, finished, "next")

        response = await client.get(f"{ROOT}/history", params={"limit": 1})
        assert response.status_code == 200
        assert response.headers["Cache-Control"] == "no-store"
        first = response.json()
        assert first["next_offset"] == 1 and len(first["items"]) == 1
        next_page = (await client.get(f"{ROOT}/history", params={"limit": 1, "offset": 1})).json()
        assert next_page["next_offset"] is None and len(next_page["items"]) == 1
        by_id = {item["id"]: item for item in first["items"] + next_page["items"]}
        assert by_id[finished["id"]] == {
            "id": finished["id"],
            "title": "制度考试",
            "mode": "sequential",
            "total": 1,
            "answered": 1,
            "done": True,
            "updated_at": by_id[finished["id"]]["updated_at"],
        }
        pending = by_id[unfinished["id"]]
        assert (pending["done"], pending["total"], pending["answered"]) == (False, 3, 0)
        assert pending["mode"] == "random" and pending["updated_at"].endswith(("Z", "+00:00"))
        client.headers["X-Debug-User"] = "bob"
        assert (await client.get(f"{ROOT}/history")).json() == {"items": [], "next_offset": None}


@pytest.mark.asyncio
async def test_browse_questions_filters_pages_and_hides_answers() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, ROWS)
        url = f"{ROOT}/{bank}/questions"
        assert (await client.get(url)).status_code == 404
        await client.post(f"{ROOT}/{bank}/publish", json={"audience": ["bob"]})
        assert (await client.get(url)).status_code == 404
        client.headers["X-Debug-User"] = "bob"
        response = await client.get(url, params={"limit": 1, "offset": 1})
        assert response.status_code == 200
        assert response.headers["Cache-Control"] == "no-store"
        page = response.json()
        assert page["total"] == 4 and len(page["items"]) == 1
        question = page["items"][0]
        assert question["content"] == "单选题" and question["options"][0]["id"] == "A"
        assert not {"answer", "explanation", "my_answer"}.intersection(question)
        result = await client.get(url, params={"q": "阐述", "kind": 3, "sheet": question["source"]})
        assert result.json()["total"] == 1
        assert (await client.get(url, params={"q": "%"})).json()["total"] == 0


@pytest.mark.asyncio
async def test_sequential_and_shuffled_runs_keep_original_numbers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(random.SystemRandom, "shuffle", lambda _rng, items: items.reverse())
    async with exam_app() as (client, _):
        bank = await upload(client, ROWS)
        await client.post(f"{ROOT}/{bank}/publish", json={})
        ordered = await start(client, bank, mode="sequential", limit=None)
        assert ordered["question_numbers"] == [1, 2, 3, 4]
        filtered = await start(client, bank, mode="sequential", kind=2)
        assert filtered["question_numbers"] == [3] and filtered["question"]["number"] == 3
        shuffled = await start(client, bank, mode="random", limit=None)
        assert shuffled["question_numbers"] == [4, 3, 2, 1]
        moved = await action(client, shuffled, "jump", target=3)
        assert moved["question"]["number"] == 1 and moved["mode"] == "random"
        restored = (await client.get(f"{ROOT}/runs/{moved['id']}")).json()
        assert restored["question_numbers"] == shuffled["question_numbers"]


@pytest.mark.asyncio
async def test_jumping_preserves_drafts_answers_and_unvisited_questions() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, ROWS)
        await client.post(f"{ROOT}/{bank}/publish", json={})
        run = await start(client, bank, mode="sequential", limit=None)
        run = await action(client, run, "save", selected=["A"], uncertain=True)
        run = await action(client, run, "jump", target=2)
        assert run["state"] == {} and run["remaining"] == 4
        assert run["answered_positions"] == run["skipped_positions"] == []
        run = await action(client, run, "submit", selected=["A", "C"])
        run = await action(client, run, "jump", target=0)
        assert run["state"]["selected"] == ["A"] and run["state"]["uncertain"] is True
        assert "feedback" not in run["state"]
        run = await action(client, run, "skip", selected=["A"], uncertain=True)
        assert run["skipped_positions"] == [0] and run["answered_positions"] == [2]
        run = await action(client, run, "jump", target=2)
        assert run["state"]["submitted"] and run["state"]["correct"]
        assert run["state"]["selected"] == ["A", "C"]
        assert run["state"]["feedback"]["explanation"] == "解释三"
        run = await action(client, run, "jump", target=3)
        run = await action(client, run, "submit", text="我的答复")
        run = await action(client, run, "assess", assessment="partial")
        run = await action(client, run, "next")
        assert not run["done"] and run["position"] == 1
        assert run["remaining"] == 1 and run["answered_positions"] == [2, 3]
        run = await action(client, run, "jump", target=3)
        assert run["state"]["text"] == "我的答复" and run["state"]["assessment"] == "partial"
        run = await action(client, run, "jump", target=0)
        assert run["skipped_positions"] == [0]
        assert run["state"]["selected"] == ["A"]
        run = await action(client, run, "submit", selected=["A"])
        assert run["answered_positions"] == [0, 2, 3] and run["skipped_positions"] == []
        item = (await client.get(ROOT)).json()["items"][0]
        assert item["answered"] == 3


@pytest.mark.asyncio
async def test_mistakes_follow_latest_result_and_are_private() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, ROWS)
        await client.post(f"{ROOT}/{bank}/publish", json={})
        url = f"{ROOT}/{bank}/questions"
        objective = await start(client, bank, kind=0)
        await action(client, objective, "submit", selected=["B"])
        written = await start(client, bank, kind=3)
        written = await action(client, written, "submit", text="我的原始作答")
        assert (await client.get(url, params={"wrong": True})).json()["total"] == 1
        await action(client, written, "assess", assessment="partial")
        uncertain = await start(client, bank, kind=1)
        await action(client, uncertain, "submit", selected=["B"], uncertain=True)
        item = (await client.get(ROOT)).json()["items"][0]
        assert item["wrong"] == 2 and item["review"] == 3
        results = (await client.get(url, params={"wrong": True})).json()
        assert results["total"] == 2
        assert results["items"][0]["my_answer"] == "我的原始作答"
        assert results["items"][1]["answer"] == ["A"]
        assert results["items"][1]["my_answer"] == ["B"]
        assert results["items"][1]["explanation"] == "解释一"
        client.headers["X-Debug-User"] = "bob"
        assert (await client.get(url, params={"wrong": True})).json()["items"] == []
        assert (await client.post(f"{ROOT}/{bank}/runs", json={"mode": "wrong"})).status_code == 409
        client.headers["X-Debug-User"] = "alice"
        retry = await start(client, bank, mode="wrong", q="判断")
        assert retry["total"] == 1 and retry["question"]["id"] == objective["question"]["id"]
        assert "answer" not in retry["question"]
        await action(client, retry, "submit", selected=["A"])
        retry = await start(client, bank, mode="wrong")
        assert retry["total"] == 1 and retry["question"]["id"] == written["question"]["id"]
        retry = await action(client, retry, "submit", text="我的完整回答")
        assert (await client.get(url, params={"wrong": True})).json()["total"] == 1
        assert (await client.get(ROOT)).json()["items"][0]["wrong"] == 1
        await action(client, retry, "assess", assessment="mastered")
        assert (await client.get(url, params={"wrong": True})).json()["total"] == 0
        assert (await client.get(ROOT)).json()["items"][0]["wrong"] == 0


@pytest.mark.asyncio
async def test_opening_learning_panel_is_not_help_but_revealing_is() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, [ROWS[0]])
        await client.post(f"{ROOT}/{bank}/publish", json={})
        for help_action in ("learn", "reveal"):
            run = await start(client, bank)
            run = await action(client, run, help_action)
            assert ("feedback" in run["state"]) == (help_action == "reveal")
            run = await action(client, run, "submit", selected=["A"])
            assert run["state"]["correct"] is True
            item = (await client.get(ROOT)).json()["items"][0]
            assert item["independent"] == (1 if help_action == "learn" else 0)
            assert item["review"] == (0 if help_action == "learn" else 1)
            assert item["answered"] == 1


@pytest.mark.asyncio
async def test_written_answer_requires_self_assessment_and_is_not_auto_graded() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, [ROWS[3]])
        await client.post(f"{ROOT}/{bank}/publish", json={})
        run = await start(client, bank)
        run = await action(client, run, "save", text="我的草稿")
        assert run["state"]["text"] == "我的草稿"
        run = await action(client, run, "submit", text="完整回答")
        assert run["state"]["correct"] is None
        assert (
            await client.post(
                f"{ROOT}/runs/{run['id']}/action",
                json={"revision": run["revision"], "action": "next"},
            )
        ).status_code == 409
        run = await action(client, run, "assess", assessment="partial")
        assert (await client.get(ROOT)).json()["items"][0]["review"] == 1
        run = await action(client, run, "assess", assessment="mastered")
        assert (await client.get(ROOT)).json()["items"][0]["review"] == 0
        run = await action(client, run, "next")
        assert run["done"] is True


@pytest.mark.asyncio
async def test_skipped_questions_resume_without_attempts_and_restore_drafts() -> None:
    async with exam_app() as (client, _):
        bank = await upload(client, [ROWS[0], ROWS[3]])
        await client.post(f"{ROOT}/{bank}/publish", json={})
        run = await start(client, bank)
        skipped_id = None
        for _ in range(2):
            if run["question"]["kind"] == 3:
                skipped_id = run["question"]["id"]
                run = await action(client, run, "skip", text="尚未写完的草稿", uncertain=True)
            else:
                run = await action(client, run, "submit", selected=["A"])
                run = await action(client, run, "next")
        assert run["done"] and run["answered"] == 1 and run["skipped"] == 1
        item = (await client.get(ROOT)).json()["items"][0]
        assert item["answered"] == 1 and item["review"] == 0 and item["resume_id"] == run["id"]
        run = await action(client, run, "retry_skipped")
        assert run["total"] == 1 and run["question"]["id"] == skipped_id
        assert run["state"]["text"] == "尚未写完的草稿" and run["state"]["uncertain"] is True
        assert not run["state"].get("feedback") and not run["state"].get("submitted")
        run = await action(client, run, "submit", text="补完的回答")
        run = await action(client, run, "assess", assessment="mastered")
        run = await action(client, run, "next")
        assert run["done"] and run["answered"] == 1 and run["skipped"] == 0
        item = (await client.get(ROOT)).json()["items"][0]
        assert item["answered"] == 2 and item["resume_id"] is None


@pytest.mark.asyncio
async def test_teacher_receives_no_answer_until_revealed_and_history_is_saved() -> None:
    async with exam_app() as (client, app):
        prompts = []

        class Teacher:
            async def complete(self, **kwargs: Any) -> str:
                prompts.append(kwargs)
                return "先区分两个概念。换个场景你会怎么判断？"

        app.dependency_overrides[get_model_gateway] = lambda: Teacher()
        bank = await upload(client, [[1, "比较概念", "A.概念一|B.概念二", "B", "专属解析哨兵"]])
        await client.post(f"{ROOT}/{bank}/publish", json={})
        run = await start(client, bank)
        reply = await client.post(
            f"{ROOT}/runs/{run['id']}/teacher",
            json={"revision": run["revision"], "question": "解释背景"},
        )
        assert reply.status_code == 200, reply.text
        run = reply.json()
        assert '"answer"' not in prompts[0]["system_prompt"]
        assert "专属解析哨兵" not in prompts[0]["system_prompt"]
        assert run["state"]["assistance"] == "learned"
        assert len(run["state"]["teacher"]) == 2
        run = await action(client, run, "reveal")
        reply = await client.post(
            f"{ROOT}/runs/{run['id']}/teacher",
            json={"revision": run["revision"], "question": "逐点解释"},
        )
        assert reply.status_code == 200
        assert "专属解析哨兵" in prompts[1]["system_prompt"]


@pytest.mark.asyncio
async def test_failed_teacher_does_not_change_assistance_and_background_is_separate() -> None:
    async with exam_app() as (client, app):

        class FailingTeacher:
            async def complete(self, **kwargs: Any) -> str:
                raise ModelGatewayError("模型暂不可用")

        class Teacher:
            async def complete(self, **kwargs: Any) -> str:
                return "## 核心概念\n先理解规则。"

        app.dependency_overrides[get_model_gateway] = lambda: FailingTeacher()
        bank = await upload(client, [ROWS[0]])
        await client.post(f"{ROOT}/{bank}/publish", json={})
        run = await start(client, bank)
        revision = run["revision"]
        failure = await client.post(
            f"{ROOT}/runs/{run['id']}/teacher",
            json={"revision": revision, "question": "补背景", "mode": "background"},
        )
        assert failure.status_code == 502
        restored = (await client.get(f"{ROOT}/runs/{run['id']}")).json()
        assert restored["state"].get("assistance", "none") == "none"
        assert restored["revision"] == revision
        app.dependency_overrides[get_model_gateway] = lambda: Teacher()
        reply = await client.post(
            f"{ROOT}/runs/{run['id']}/teacher",
            json={"revision": revision, "question": "补背景", "mode": "background"},
        )
        assert reply.status_code == 200
        run = reply.json()
        assert run["state"]["learning_card"].startswith("## 核心概念")
        assert run["state"].get("teacher", []) == []
        assert run["state"]["assistance"] == "learned"
        assert run["revision"] == revision  # An in-flight answer is still valid.
        assert run["state"]["teacher_revision"] == 1
        run = await action(client, run, "submit", selected=["A"])
        assert (await client.get(ROOT)).json()["items"][0]["independent"] == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("transition", ["stay", "advance", "retry", "jump_back"])
async def test_model_latency_does_not_block_answers_or_attach_reply_to_next_question(
    transition: str,
) -> None:
    async with exam_app() as (client, app):
        started = asyncio.Event()
        release = asyncio.Event()

        class SlowTeacher:
            async def complete(self, **kwargs: Any) -> str:
                started.set()
                await release.wait()
                return "只属于旧题的讲解"

        app.dependency_overrides[get_model_gateway] = lambda: SlowTeacher()
        bank = await upload(client, ROWS[:2])
        await client.post(f"{ROOT}/{bank}/publish", json={})
        run = await start(client, bank, kind=0 if transition == "retry" else None)
        original_question = run["question"]["id"]
        task = asyncio.create_task(
            client.post(
                f"{ROOT}/runs/{run['id']}/teacher",
                json={"revision": run["revision"], "question": "补背景", "mode": "background"},
            )
        )
        try:
            await asyncio.wait_for(started.wait(), 5)
            if transition == "retry":
                run = await asyncio.wait_for(action(client, run, "skip"), 5)
                run = await action(client, run, "retry_skipped")
                assert run["question"]["id"] == original_question
            elif transition == "jump_back":
                run = await asyncio.wait_for(action(client, run, "jump", target=1), 5)
                run = await action(client, run, "jump", target=0)
                assert run["question"]["id"] == original_question
            else:
                selected = ["A" if run["question"]["kind"] == 0 else "B"]
                run = await asyncio.wait_for(action(client, run, "submit", selected=selected), 5)
                assert run["state"]["assistance"] == "none"
                if transition == "advance":
                    run = await action(client, run, "next")
            release.set()
            response = await asyncio.wait_for(task, 5)
            assert response.status_code == (200 if transition == "stay" else 409), response.text
            restored = (await client.get(f"{ROOT}/runs/{run['id']}")).json()
            if transition != "stay":
                assert restored["question"]["id"] == run["question"]["id"]
                assert not restored["state"].get("learning_card")
            else:
                assert restored["state"]["submitted"] is True
                assert restored["state"]["assistance"] == "none"
                assert restored["state"]["learning_card"] == "只属于旧题的讲解"
        finally:
            release.set()
            await task
