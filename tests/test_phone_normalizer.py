"""Unit tests for phone normalisation used in Stripe customer prefill."""
import os
import sys
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_loveletters_phone")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")

sys.path.append(str(Path(__file__).resolve().parents[1]))

import server


def test_pt_mobile_9_digits():
    assert server.normalize_phone_e164("912345678", default_country="PT") == "+351912345678"


def test_pt_landline_2_digits():
    assert server.normalize_phone_e164("212345678", default_country="PT") == "+351212345678"


def test_already_e164():
    assert server.normalize_phone_e164("+44 7700 900100") == "+447700900100"


def test_00_prefix_translated():
    assert server.normalize_phone_e164("00351 912 345 678") == "+351912345678"


def test_pt_leading_zero_10_digits():
    assert server.normalize_phone_e164("0912345678", default_country="PT") == "+351912345678"


def test_invalid_too_short():
    assert server.normalize_phone_e164("123", default_country="PT") is None


def test_ambiguous_no_country_returns_none():
    # 10 random digits with no leading 0 or known country code → reject
    assert server.normalize_phone_e164("5551234567", default_country="PT") is None


def test_none_and_empty():
    assert server.normalize_phone_e164(None) is None
    assert server.normalize_phone_e164("") is None
    assert server.normalize_phone_e164("   ") is None


def test_separators_stripped():
    assert server.normalize_phone_e164("(91) 2-345-678", default_country="PT") == "+351912345678"
