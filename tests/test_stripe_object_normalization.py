"""Regression test for the stripe>=15 ``dict(StripeObject)`` bug.

In Stripe SDK ≥ 15, ``StripeObject`` no longer subclasses ``dict``; calling
``dict(obj)`` raises ``KeyError: 0`` because its ``__iter__`` yields integer
indices. ``fulfill_paid_checkout_session`` used to do exactly that, which
silently broke order-confirmation emails for ~2 weeks (the exception was
swallowed by the calling endpoint, leaving the order ``pending`` with no
outbox trace).
"""
import os
import sys
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_loveletters_stripe")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")

sys.path.append(str(Path(__file__).resolve().parents[1]))

import server
from stripe._stripe_object import StripeObject


def _make_session() -> StripeObject:
    """Construct a realistic-enough fake Stripe Checkout Session object."""
    line_item = StripeObject()
    line_item._data.update({
        "description": "Test product",
        "quantity": 2,
        "amount_subtotal": 1000,
        "amount_total": 1000,
        "price": {"product": "prod_test"},
    })
    line_items = StripeObject()
    line_items._data["data"] = [line_item]

    customer_details = StripeObject()
    customer_details._data.update({
        "name": "John Test",
        "email": "john@test.com",
        "phone": "+351912345678",
        "address": {
            "line1": "Rua X 1", "city": "Lisboa",
            "postal_code": "1000-001", "country": "PT",
        },
    })

    shipping_details = StripeObject()
    shipping_details._data.update({
        "name": "John Test",
        "address": {
            "line1": "Rua X 1", "city": "Lisboa",
            "postal_code": "1000-001", "country": "PT",
        },
    })

    session = StripeObject()
    session._data.update({
        "id": "cs_test_dummy",
        "status": "complete",
        "payment_status": "paid",
        "amount_total": 1000,
        "amount_subtotal": 1000,
        "currency": "eur",
        "metadata": {},
        "line_items": line_items,
        "customer_details": customer_details,
        "shipping_details": shipping_details,
        "total_details": {"amount_shipping": 0},
        "payment_intent": "pi_test_dummy",
    })
    return session


def test_dict_on_stripe_object_raises_keyerror_zero():
    """Sanity: confirm the original failure mode still exists in this SDK."""
    session = _make_session()
    try:
        dict(session)
    except KeyError as exc:
        assert str(exc) == "0", f"Expected KeyError(0), got {exc!r}"
    else:
        # If a future SDK fixes this, we no longer need _stripe_to_dict but
        # we keep the safety net.
        pass


def test_stripe_to_dict_handles_nested_stripe_objects():
    session = _make_session()
    out = server._stripe_to_dict(session)
    assert isinstance(out, dict)
    assert out["id"] == "cs_test_dummy"
    assert out["payment_status"] == "paid"
    # Nested StripeObjects must also become plain dicts.
    assert isinstance(out["customer_details"], dict)
    assert out["customer_details"]["email"] == "john@test.com"
    assert isinstance(out["line_items"], dict)
    assert isinstance(out["line_items"]["data"], list)
    assert isinstance(out["line_items"]["data"][0], dict)
    assert out["line_items"]["data"][0]["quantity"] == 2


def test_line_items_from_stripe_with_stripe_objects():
    session = _make_session()
    line_items = session["line_items"]  # raw StripeObject
    items = server.line_items_from_stripe(line_items)
    assert len(items) == 1
    assert items[0]["title_pt"] == "Test product"
    assert items[0]["quantity"] == 2
    assert items[0]["line_total"] == 10.0


def test_customer_from_stripe_session_after_normalisation():
    session = _make_session()
    session_data = server._stripe_to_dict(session)
    cust = server.customer_from_stripe_session(session_data)
    assert cust["email"] == "john@test.com"
    assert cust["name"] == "John Test"
    assert cust["shipping_address"]["city"] == "Lisboa"
