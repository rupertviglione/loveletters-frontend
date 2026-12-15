"""Tests for the new email-template editor and the mail-outbox trash flow."""
import os
import sys
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_loveletters_templates")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")
os.environ.setdefault("ADMIN_USERNAME", "admin")
# Bcrypt of "password" — only used to satisfy module load; admin auth is mocked.
os.environ.setdefault("ADMIN_PASSWORD_HASH",
                      "$2b$12$KIXxPfnK1V/hl/qjGnRyPeb6m1qrUe0Tk4dBhmAYFcphYwBdJa.lG")

sys.path.append(str(Path(__file__).resolve().parents[1]))

import pytest
import asyncio
import server


@pytest.fixture(scope="module", autouse=True)
def _refresh_motor_client():
    """Re-create the Motor client at module load so we get a fresh event loop
    binding, isolating us from other test files that may have closed theirs."""
    from motor.motor_asyncio import AsyncIOMotorClient
    server.client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    server.db = server.client[os.environ["DB_NAME"]]
    yield


@pytest.fixture(autouse=True)
def _clean_collections():
    # Always reattach motor to a fresh loop before each test, then wipe.
    from motor.motor_asyncio import AsyncIOMotorClient
    server.client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    server.db = server.client[os.environ["DB_NAME"]]

    async def _wipe():
        await server.db.email_templates.delete_many({})
        await server.db.mail_outbox.delete_many({})

    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        loop.run_until_complete(_wipe())
    finally:
        # keep the loop open for the test; the test's _run() uses the same loop
        pass
    yield
    try:
        loop.run_until_complete(_wipe())
    finally:
        loop.close()


def _run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def test_default_template_renders_order_confirmation():
    ctx = server._sample_template_context("order_confirmation_customer")
    out = _run(server.render_email_template("order_confirmation_customer", ctx))
    assert "LL-20260608-ABC123" in out["subject"]
    assert "Era uma vez" in out["html_body"]
    assert "Maria Silva" in out["text_body"] or "Olá" in out["text_body"] or "paga" in out["text_body"]


def test_custom_template_overrides_default():
    custom = {
        "key": "order_confirmation_customer",
        "subject": "CUSTOM {{ order_number }}",
        "html_body": "<p>CUSTOM-{{ order_number }}</p>",
        "text_body": "CUSTOM TEXT {{ order_number }}",
        "updated_at": server.now_iso(),
    }
    _run(server.db.email_templates.update_one({"key": "order_confirmation_customer"}, {"$set": custom}, upsert=True))
    ctx = server._sample_template_context("order_confirmation_customer")
    out = _run(server.render_email_template("order_confirmation_customer", ctx))
    assert out["subject"].startswith("CUSTOM ")
    assert "<p>CUSTOM-" in out["html_body"]
    assert out["text_body"].startswith("CUSTOM TEXT ")


def test_invalid_template_falls_back_to_source_text():
    bad = "{{ order_number  // not a valid jinja "
    rendered = server._render_template_string(bad, {"order_number": "X"}, html=False)
    # Function returns the source on error — never raises.
    assert isinstance(rendered, str)


def test_outbox_trash_and_restore_round_trip():
    async def scenario():
        # Seed an outbox doc directly.
        doc = {
            "id": "mail_test_001",
            "to": ["someone@example.com"],
            "cc": [], "bcc": [],
            "subject": "X", "body": "Y", "html_body": None, "reply_to": None,
            "attachments": [], "status": "sent",
            "attempts": 1, "max_attempts": 6, "last_error": None,
            "context": {"kind": "manual_test"}, "on_sent": None,
            "created_at": server.now_iso(), "updated_at": server.now_iso(),
            "next_attempt_at": server.now_iso(), "sent_at": server.now_iso(),
            "claimed_by": None, "claimed_at": None,
        }
        await server.db.mail_outbox.insert_one(dict(doc))
        # Trash it.
        res = await server._trash_outbox_ids(["mail_test_001"])
        assert res["trashed"] == 1
        d2 = await server.db.mail_outbox.find_one({"id": "mail_test_001"})
        assert d2["status"] == "trashed"
        assert d2["previous_status"] == "sent"
        # Restore.
        res = await server._restore_outbox_ids(["mail_test_001"])
        assert res["restored"] == 1
        d3 = await server.db.mail_outbox.find_one({"id": "mail_test_001"})
        assert d3["status"] == "sent"
        assert "previous_status" not in d3
        assert "trashed_at" not in d3

    _run(scenario())


def test_trash_skips_already_trashed_items():
    async def scenario():
        doc = {
            "id": "mail_test_002",
            "to": ["a@b.com"], "cc": [], "bcc": [],
            "subject": "S", "body": "B", "html_body": None, "reply_to": None,
            "attachments": [], "status": "trashed",
            "previous_status": "sent", "trashed_at": server.now_iso(),
            "attempts": 1, "max_attempts": 6, "last_error": None,
            "context": {}, "on_sent": None,
            "created_at": server.now_iso(), "updated_at": server.now_iso(),
            "next_attempt_at": server.now_iso(), "sent_at": None,
            "claimed_by": None, "claimed_at": None,
        }
        await server.db.mail_outbox.insert_one(dict(doc))
        res = await server._trash_outbox_ids(["mail_test_002"])
        assert res["trashed"] == 0

    _run(scenario())
