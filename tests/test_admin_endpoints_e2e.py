"""Integration tests for the new endpoints using FastAPI TestClient."""
import os
import sys
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_loveletters_e2e")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")
os.environ.setdefault("ADMIN_USERNAME", "admin")
# bcrypt hash of "password"
os.environ.setdefault("ADMIN_PASSWORD_HASH",
                      "$2b$12$220ze1uFxZnVXrasfqqdtunz60iqUSv7Q5a0W8ov4w1zQs1yeDY0m")

sys.path.append(str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient
import server


@pytest.fixture(scope="module")
def client():
    # Refresh Motor client to point at a brand new event loop — avoids
    # "Event loop is closed" when this module runs after another test module
    # that already exhausted server.client's original loop.
    from motor.motor_asyncio import AsyncIOMotorClient
    server.client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    server.db = server.client[os.environ["DB_NAME"]]
    with TestClient(server.app) as c:
        yield c


@pytest.fixture(scope="module")
def admin_token(client):
    r = client.post("/api/admin/login", json={"username": "admin", "password": "password"})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def hdr(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


@pytest.fixture(autouse=True)
def _clean():
    """Wipe state using a synchronous pymongo client — avoids motor/asyncio
    event-loop conflicts with TestClient's own loop."""
    from pymongo import MongoClient
    sync = MongoClient(os.environ["MONGO_URL"])
    sync[os.environ["DB_NAME"]].email_templates.delete_many({})
    sync[os.environ["DB_NAME"]].mail_outbox.delete_many({})
    sync[os.environ["DB_NAME"]].orders.delete_many({"id": {"$regex": "^e2e_test_"}})
    sync.close()
    yield


def test_login_and_list_templates(client, hdr):
    r = client.get("/api/admin/email-templates", headers=hdr)
    assert r.status_code == 200
    items = r.json()
    keys = {t["key"] for t in items}
    assert "order_confirmation_customer" in keys
    assert "order_status_update_customer" in keys
    assert "contact_acknowledgement_customer" in keys
    for it in items:
        assert it["has_custom"] is False
        assert it["default_subject"]
        assert isinstance(it["variables"], list)


def test_put_then_reset_template(client, hdr):
    body = {"subject": "OI {{ order_number }}", "html_body": "<p>{{ customer_name }}</p>", "text_body": "T"}
    r = client.put("/api/admin/email-templates/order_confirmation_customer", headers=hdr, json=body)
    assert r.status_code == 200
    r = client.get("/api/admin/email-templates/order_confirmation_customer", headers=hdr)
    assert r.json()["has_custom"] is True
    assert r.json()["subject"].startswith("OI ")
    r = client.delete("/api/admin/email-templates/order_confirmation_customer", headers=hdr)
    assert r.status_code == 204
    r = client.get("/api/admin/email-templates/order_confirmation_customer", headers=hdr)
    assert r.json()["has_custom"] is False


def test_invalid_jinja_rejected(client, hdr):
    body = {"subject": "{{ unclosed", "html_body": "x", "text_body": "y"}
    r = client.put("/api/admin/email-templates/order_confirmation_customer", headers=hdr, json=body)
    assert r.status_code == 422


def test_preview_with_draft_body(client, hdr):
    body = {"subject": "Hi {{ order_number }}", "html_body": "<b>{{ customer_name }}</b>", "text_body": ""}
    r = client.post("/api/admin/email-templates/order_confirmation_customer/preview", headers=hdr, json=body)
    assert r.status_code == 200, r.text
    assert r.json()["subject"].startswith("Hi ")
    assert "Maria Silva" in r.json()["html_body"]


def test_unknown_template_key(client, hdr):
    r = client.get("/api/admin/email-templates/does_not_exist", headers=hdr)
    assert r.status_code == 404


def test_resend_confirmation_404(client, hdr):
    r = client.post("/api/admin/orders/e2e_test_unknown/resend-confirmation", headers=hdr)
    assert r.status_code == 404
