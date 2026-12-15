import os
import sys
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test")
os.environ.setdefault("JWT_SECRET_KEY", "test")
sys.path.append(str(Path(__file__).resolve().parents[1]))

from server import (  # noqa: E402
    CONTACT_EMAIL,
    WEBMAIL_URL,
    build_checkout_shipping_config,
    build_order_email_body,
    contact_reply_mailto,
    customer_from_stripe_session,
    email_configured,
    format_money,
    line_items_from_stripe,
    normalize_shipping_address,
)


def test_order_email_body_includes_tracking_and_contact_email():
    body = build_order_email_body(
        {
            "order_number": "LL-20260529-ABC123",
            "status": "shipped",
            "total": 25,
            "currency": "eur",
            "tracking_number": "TRK123",
            "items": [{"title_pt": "T-shirt", "quantity": 2, "line_total": 25}],
        },
        "A sua encomenda foi atualizada.",
    )

    assert "LL-20260529-ABC123" in body
    assert "TRK123" in body
    assert CONTACT_EMAIL in body


def test_stripe_customer_and_line_items_are_normalized():
    customer = customer_from_stripe_session(
        {
            "customer_details": {
                "name": "Margarida",
                "email": "m@example.com",
                "phone": "+351900000000",
                "address": {"line1": "Rua 1", "country": "PT"},
            }
        }
    )
    items = line_items_from_stripe(
        {
            "data": [
                {
                    "description": "Poster",
                    "quantity": 2,
                    "amount_subtotal": 2000,
                    "amount_total": 2000,
                    "price": {"product": "prod_123"},
                }
            ]
        }
    )

    assert customer["email"] == "m@example.com"
    assert customer["shipping_address"]["country"] == "PT"
    assert items[0]["quantity"] == 2
    assert items[0]["unit_price"] == 10
    assert items[0]["line_total"] == 20


def test_money_and_email_config_defaults():
    assert format_money(12.5) == "12.50€"
    assert email_configured() is False


def test_checkout_shipping_config_charges_under_threshold_and_is_free_above_threshold():
    portugal = build_checkout_shipping_config("Portugal Continental", 20)
    germany = build_checkout_shipping_config("DE", 20)
    free_europe = build_checkout_shipping_config("DE", 50)

    assert portugal["shipping_country"] == "PT"
    assert portugal["shipping_total"] == 8
    assert portugal["shipping_method"] == "Envio Portugal"
    assert "Portugal Continental" not in portugal["shipping_method"]
    assert germany["shipping_country"] == "DE"
    assert germany["shipping_total"] == 15
    assert germany["shipping_options"][0]["shipping_rate_data"]["fixed_amount"]["amount"] == 1500
    assert free_europe["shipping_total"] == 0
    assert free_europe["shipping_method"] == "Envio gratuito - Europa"
    assert "Compras fora da Europa" in germany["shipping_note"]


def test_shipping_address_normalization_and_contact_reply_links():
    address = normalize_shipping_address(
        {
            "street": "Rua das Flores",
            "postalCode": "1000-001",
            "city": "Lisboa",
            "country": "Portugal",
        },
        "Cliente",
        "+351900000000",
    )
    mailto = contact_reply_mailto({"id": "contact_1", "name": "Cliente", "email": "c@example.com", "message": "Olá"})

    assert address["line1"] == "Rua das Flores"
    assert address["postal_code"] == "1000-001"
    assert address["country"] == "PT"
    assert address["name"] == "Cliente"
    assert mailto.startswith("mailto:c@example.com")
    assert WEBMAIL_URL.endswith("/")
