import sys
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parents[1]))
from fastapi import HTTPException
from server import ProductIn, _normalize_variants, validate_product_subcategory, validate_product_variants


def base_payload(**kwargs):
    data = {
        "title_pt": "t",
        "title_en": "t",
        "description_pt": "d",
        "description_en": "d",
        "category": "tshirts",
        "subcategory": "o-poema-e-tu",
        "price": 10.0,
        "variants": {},
    }
    data.update(kwargs)
    return ProductIn(**data)


def test_tshirt_variants_normalized():
    payload = base_payload(variants={})
    normalized = _normalize_variants(payload.category, payload.variants)
    assert normalized["sizes"] == ["S", "M", "L", "XL", "XXL"]
    assert normalized["colors"] == ["white", "black", "red", "blue", "pink", "yellow", "ochre-brown"]


def test_totebag_subcategory_and_colors_allowed():
    payload = base_payload(category="totebags", subcategory="dare-to", variants={"colors": ["white","black","red","blue","pink","yellow","ochre-brown"]})
    validate_product_subcategory(payload)
    validate_product_variants(payload)


def test_invalid_subcategory_rejected():
    payload = base_payload(subcategory="invalid")
    try:
        validate_product_subcategory(payload)
        assert False
    except HTTPException as exc:
        assert exc.status_code == 422
