"""Regression tests for the fulfillment CAS lock that prevents duplicate
confirmation/admin emails when Stripe webhook and /checkout/status both call
``fulfill_paid_checkout_session`` concurrently."""
import os
import sys
import asyncio
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_loveletters_fulfill_cas")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")

sys.path.append(str(Path(__file__).resolve().parents[1]))

import pytest
import server


@pytest.fixture(autouse=True)
def _refresh_motor():
    from motor.motor_asyncio import AsyncIOMotorClient
    server.client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    server.db = server.client[os.environ["DB_NAME"]]
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    loop.run_until_complete(server.db.orders.delete_many({}))
    loop.run_until_complete(server.db.mail_outbox.delete_many({}))
    yield
    loop.run_until_complete(server.db.orders.delete_many({}))
    loop.run_until_complete(server.db.mail_outbox.delete_many({}))
    loop.close()


def _run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def _seed_paid_order(order_id="order_cas_test", phone="+351912345678"):
    return {
        "id": order_id,
        "order_number": "LL-CAS-001",
        "status": "paid",
        "currency": "eur",
        "total": 42.5,
        "subtotal": 34.5,
        "shipping_total": 8.0,
        "items": [{"product_id": "x", "title_pt": "Livro", "quantity": 1, "unit_price": 34.5, "line_total": 34.5}],
        "customer_email": "buyer@example.com",
        "customer_name": "Buyer",
        "customer": {"email": "buyer@example.com", "name": "Buyer", "phone": phone},
        "shipping_address": None,
        "created_at": server.now_iso(),
        "updated_at": server.now_iso(),
    }


def test_concurrent_fulfillment_enqueues_emails_only_once(monkeypatch):
    """Simulate webhook + /checkout/status both arriving simultaneously.

    The CAS in fulfill_paid_checkout_session must guarantee that only one
    caller queues the confirmation + admin emails."""
    # We bypass the real Stripe retrieval and the upsert by stubbing the
    # ``session_obj`` path. The CAS happens AFTER the upsert.
    order_id = "order_cas_concurrent"

    _run(server.db.orders.insert_one(_seed_paid_order(order_id=order_id)))

    fake_session = {
        "id": "cs_test_abc", "status": "complete", "payment_status": "paid",
        "amount_total": 4250, "currency": "eur",
        "metadata": {"order_id": order_id, "order_number": "LL-CAS-001"},
        "customer_details": {"email": "buyer@example.com", "name": "Buyer", "phone": "+351912345678"},
        "shipping_details": None, "total_details": {"amount_shipping": 800},
        "payment_intent": "pi_dummy",
        "line_items": {"data": []},
    }

    # Stub email_configured so enqueue_email actually writes to outbox.
    monkeypatch.setattr(server, "email_configured", lambda: True)

    async def go():
        await asyncio.gather(
            server.fulfill_paid_checkout_session("cs_test_abc", dict(fake_session)),
            server.fulfill_paid_checkout_session("cs_test_abc", dict(fake_session)),
            server.fulfill_paid_checkout_session("cs_test_abc", dict(fake_session)),
        )
    _run(go())

    # Exactly one customer + one admin email should be in the outbox.
    outbox = _run(server.db.mail_outbox.find({"context.order_id": order_id}).to_list(50))
    kinds = sorted([m["context"]["kind"] for m in outbox])
    assert kinds == ["order_admin_notification", "order_customer_notification"], (
        f"Expected exactly one of each kind, got {kinds}"
    )

    # The order doc must have queued timestamps written by the winner.
    order_doc = _run(server.db.orders.find_one({"id": order_id}))
    assert order_doc["confirmation_email_queued_at"]
    assert order_doc["admin_notification_queued_at"]


def test_second_call_after_completed_is_idempotent(monkeypatch):
    """Calling fulfill twice serially (not concurrently) also yields one email pair."""
    order_id = "order_cas_serial"
    _run(server.db.orders.insert_one(_seed_paid_order(order_id=order_id)))
    fake_session = {
        "id": "cs_test_serial", "status": "complete", "payment_status": "paid",
        "amount_total": 4250, "currency": "eur",
        "metadata": {"order_id": order_id, "order_number": "LL-CAS-002"},
        "customer_details": {"email": "buyer@example.com", "name": "Buyer"},
        "line_items": {"data": []},
    }
    monkeypatch.setattr(server, "email_configured", lambda: True)
    _run(server.fulfill_paid_checkout_session("cs_test_serial", dict(fake_session)))
    _run(server.fulfill_paid_checkout_session("cs_test_serial", dict(fake_session)))
    outbox = _run(server.db.mail_outbox.find({"context.order_id": order_id}).to_list(50))
    kinds = sorted([m["context"]["kind"] for m in outbox])
    assert kinds == ["order_admin_notification", "order_customer_notification"], kinds


def test_phone_override_propagates_to_stripe_customer(monkeypatch):
    """phone_override must beat payload.phone (which is None) so the prefill
    works even when the frontend sends the number in customer.phone."""
    captured = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        class Obj:
            id = "cus_dummy"
        return Obj()

    monkeypatch.setattr(server.stripe.Customer, "create", fake_create)
    monkeypatch.setattr(server.stripe, "api_key", "sk_test_dummy")

    payload = server.CheckoutRequest(
        items=[{"product_id": "x", "quantity": 1}],
        customer_email="buyer@example.com",
        customer_name="Buyer",
        phone=None,
    )

    result = _run(server.create_stripe_customer_for_checkout(
        payload, shipping_address=None, phone_override="912345678",
    ))
    assert result == "cus_dummy"
    assert captured.get("phone") == "+351912345678"
    assert captured.get("email") == "buyer@example.com"
    assert captured.get("name") == "Buyer"
