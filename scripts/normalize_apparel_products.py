import asyncio
import os
from motor.motor_asyncio import AsyncIOMotorClient

COLLECTION_CATEGORIES = {"tshirts", "totebags"}
SUBCATEGORIES = ["o-poema-e-tu", "era-uma-vez", "write-that-love-letter", "dare-to"]
COLORS = ["white", "black", "red", "blue", "pink", "yellow", "ochre-brown"]
SIZES = ["S", "M", "L", "XL", "XXL"]


def normalize_variants(category, variants):
    variants = variants or {}
    out = dict(variants)
    if category in COLLECTION_CATEGORIES:
        out["colors"] = COLORS
    if category == "tshirts":
        out["sizes"] = SIZES
    return out


async def main():
    mongo_url = os.environ["MONGO_URL"]
    db_name = os.environ["DB_NAME"]
    db = AsyncIOMotorClient(mongo_url)[db_name]

    products = await db.products.find({}, {"_id": 0}).to_list(5000)
    updated = 0
    for product in products:
        category = (product.get("category") or "").strip().lower()
        if category not in COLLECTION_CATEGORIES:
            continue

        patch = {"variants": normalize_variants(category, product.get("variants"))}
        subcat = (product.get("subcategory") or "").strip().lower()
        if subcat and subcat in SUBCATEGORIES:
            patch["subcategory"] = subcat

        await db.products.update_one({"id": product["id"]}, {"$set": patch})
        updated += 1

    print(f"Normalized {updated} apparel products")


if __name__ == "__main__":
    asyncio.run(main())
