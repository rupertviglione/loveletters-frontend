import os
import sys
from pathlib import Path

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret")

sys.path.append(str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi import HTTPException
import server


def test_normalize_order_items_with_valid_product_id():
    product_id = "507f1f77bcf86cd799439011"
    items = [{"product_id": product_id, "quantity": 1, "variant": {"size": "M"}}]
    normalized = server.normalize_order_items(items)
    assert normalized[0]["product_id"] == product_id
    assert normalized[0]["product_ref"].__class__.__name__ == "ObjectId"


def test_build_order_response_removes_objectid_and_internal_fields():
    item_oid = server.ObjectId("507f1f77bcf86cd799439011")
    order_doc = {
        "_id": server.ObjectId("507f1f77bcf86cd799439012"),
        "id": "order_123",
        "created_at": server.now_iso(),
        "items": [{"product_id": "507f1f77bcf86cd799439011", "product_ref": item_oid}],
    }
    response = server.build_order_response(order_doc)
    assert "_id" not in response
    assert "product_ref" not in response["items"][0]
    assert response["id"] == "order_123"


def test_normalize_order_items_slug_product_id_is_allowed():
    normalized = server.normalize_order_items([{"product_id": "tshirt-o-poema-e-tu", "quantity": 1}])
    assert normalized[0]["product_id"] == "tshirt-o-poema-e-tu"
    assert "product_ref" not in normalized[0]


def test_normalize_filter_value_ignores_all_sentinels():
    assert server.normalize_filter_value("all") is None
    assert server.normalize_filter_value("Todas") is None
    assert server.normalize_filter_value("   ") is None
    assert server.normalize_filter_value("t-shirts") == "t-shirts"


def test_normalize_filter_value_ignores_nullish_sentinels():
    assert server.normalize_filter_value("undefined") is None
    assert server.normalize_filter_value("null") is None
    assert server.normalize_filter_value("all-products") is None


def test_parse_object_id_returns_none_for_non_objectid():
    assert server.parse_object_id("tshirt-o-poema-e-tu") is None
