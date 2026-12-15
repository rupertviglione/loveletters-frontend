import secrets
import cloudinary
import cloudinary.uploader
from fastapi import APIRouter, Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile, status
import asyncio
import time as _time_mod
from collections import deque
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Dict, List, Optional
import logging
import json
import os
import re
import uuid
from urllib.parse import quote
import math
import smtplib
import ssl

import bcrypt
import stripe
from dotenv import load_dotenv
from jinja2 import Environment, BaseLoader, select_autoescape, TemplateError
from pymongo import ReturnDocument
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
from bson.errors import InvalidId
from pydantic import BaseModel, ConfigDict, EmailStr, Field, ValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

# ===========================================
# CONFIG
# ===========================================

CLOUDINARY_CLOUD_NAME = os.environ.get("CLOUDINARY_CLOUD_NAME", "").strip()
CLOUDINARY_API_KEY = os.environ.get("CLOUDINARY_API_KEY", "").strip()
CLOUDINARY_API_SECRET = os.environ.get("CLOUDINARY_API_SECRET", "").strip()
CLOUDINARY_CONFIGURED = bool(CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET)

if CLOUDINARY_CONFIGURED:
    cloudinary.config(
        cloud_name=CLOUDINARY_CLOUD_NAME,
        api_key=CLOUDINARY_API_KEY,
        api_secret=CLOUDINARY_API_SECRET,
        secure=True,
    )

BANK_TRANSFER_IBAN = os.environ.get("BANK_TRANSFER_IBAN", "").strip()
BANK_TRANSFER_HOLDER = os.environ.get("BANK_TRANSFER_HOLDER", "Love Letters").strip()

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
ALLOWED_PROOF_MIMES = {"image/jpeg", "image/png", "image/webp", "application/pdf"}

_CONTACT_RATE_BUCKETS: Dict[str, "deque[float]"] = {}
_PROOF_RATE_BUCKETS: Dict[str, "deque[float]"] = {}


def _enforce_rate_limit(buckets: Dict[str, "deque[float]"], key: str, limit: int, window_seconds: int) -> None:
    now = _time_mod.monotonic()
    bucket = buckets.setdefault(key, deque())
    while bucket and (now - bucket[0]) > window_seconds:
        bucket.popleft()
    if len(bucket) >= limit:
        retry_after = int(window_seconds - (now - bucket[0])) + 1
        raise HTTPException(
            status_code=429,
            detail="Demasiados pedidos. Tenta novamente dentro de momentos.",
            headers={"Retry-After": str(max(retry_after, 1))},
        )
    bucket.append(now)


mongo_url = os.environ.get("MONGO_URL")
if not mongo_url:
    raise RuntimeError("MONGO_URL environment variable is required")

db_name = os.environ.get("DB_NAME")
if not db_name:
    raise RuntimeError("DB_NAME environment variable is required")

client = AsyncIOMotorClient(mongo_url)
db = client[db_name]

stripe.api_key = os.environ.get("STRIPE_API_KEY") or os.environ.get("STRIPE_SECRET_KEY", "")
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")

CONTACT_EMAIL = os.environ.get("CONTACT_EMAIL", "hello@weloveloveletters.com")
FROM_EMAIL = os.environ.get("FROM_EMAIL", CONTACT_EMAIL)
ORDERS_NOTIFY_EMAIL = os.environ.get("ORDERS_NOTIFY_EMAIL", CONTACT_EMAIL)
SMTP_HOST = os.environ.get("SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587") or "587")
SMTP_USERNAME = os.environ.get("SMTP_USERNAME", "")
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
SMTP_USE_TLS = os.environ.get("SMTP_USE_TLS", "true").strip().lower() in {"1", "true", "yes", "on"}
SMTP_TIMEOUT_SECONDS = int(os.environ.get("SMTP_TIMEOUT_SECONDS", "20") or "20")
WEBMAIL_URL = os.environ.get("WEBMAIL_URL", "https://wp.titan.email/login/")

# Resend HTTP API (alternative provider — used when Render or other PaaS
# blocks outbound SMTP). When RESEND_API_KEY is set we default to "resend"
# as the active provider unless MAIL_PROVIDER is explicitly set to "smtp".
RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "").strip()
RESEND_FROM = os.environ.get("RESEND_FROM", FROM_EMAIL or "onboarding@resend.dev").strip()
_MAIL_PROVIDER_ENV = (os.environ.get("MAIL_PROVIDER", "auto") or "auto").strip().lower()


def _resolve_mail_provider() -> str:
    """Return the active mail provider: "resend" | "smtp" | "none".
    "auto" picks resend if RESEND_API_KEY is set, otherwise smtp."""
    if _MAIL_PROVIDER_ENV == "smtp":
        return "smtp" if (SMTP_HOST and SMTP_USERNAME and SMTP_PASSWORD) else "none"
    if _MAIL_PROVIDER_ENV == "resend":
        return "resend" if RESEND_API_KEY else "none"
    # auto
    if RESEND_API_KEY:
        return "resend"
    if SMTP_HOST and SMTP_USERNAME and SMTP_PASSWORD:
        return "smtp"
    return "none"


MAIL_PROVIDER = _resolve_mail_provider()

SECRET_KEY = os.environ.get("JWT_SECRET_KEY")
if not SECRET_KEY:
    raise RuntimeError("JWT_SECRET_KEY environment variable is required")

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 480

# /admin/login brute-force protection (in-memory, per-IP, sliding window).
_LOGIN_FAIL_LIMIT = int(os.environ.get("LOGIN_FAIL_LIMIT", "5") or "5")
_LOGIN_FAIL_WINDOW_SECONDS = int(os.environ.get("LOGIN_FAIL_WINDOW_SECONDS", "60") or "60")
_LOGIN_FAIL_BUCKETS: Dict[str, "deque[float]"] = {}

# Set a deterministic fallback build string so we can verify deployment updates quickly.
APP_BUILD = os.environ.get("APP_BUILD", "2026-06-fulfillment-cas-and-phone")

ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME")
ADMIN_PASSWORD_HASH = os.environ.get("ADMIN_PASSWORD_HASH")

security = HTTPBearer()

app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ===========================================
# CORS
# ===========================================

def _build_allowed_origins() -> List[str]:
    default_origins = [
        "https://weloveloveletters.netlify.app",
        "http://localhost:3000",
        "http://localhost:5173",
    ]
    raw_env = ",".join(filter(None, [
        os.environ.get("ALLOWED_ORIGINS", ""),
        os.environ.get("CORS_ORIGINS", ""),
        os.environ.get("FRONTEND_URL", ""),
    ]))
    env_origins = [origin.strip().rstrip("/") for origin in raw_env.split(",") if origin.strip()]
    return list(dict.fromkeys(default_origins + env_origins))

CORS_ALLOW_ALL = os.environ.get("CORS_ALLOW_ALL", "false").strip().lower() in {"1", "true", "yes", "on"}
ALLOWED_ORIGIN_REGEX = r"https://.*\.netlify\.app|http://localhost(:\d+)?"
cors_origins = ["*"] if CORS_ALLOW_ALL else _build_allowed_origins()
cors_allow_credentials = not CORS_ALLOW_ALL

app.add_middleware(
    CORSMiddleware,
    allow_credentials=cors_allow_credentials,
    allow_origins=cors_origins,
    allow_origin_regex=None if CORS_ALLOW_ALL else ALLOWED_ORIGIN_REGEX,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ===========================================
# MODELS
# ===========================================

class LoginRequest(BaseModel):
    username: str
    password: str


class Token(BaseModel):
    access_token: str
    token_type: str


class ProductIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: Optional[str] = None
    title_pt: Optional[str] = None
    title_en: Optional[str] = None
    description_pt: Optional[str] = None
    description_en: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    price: Optional[float] = Field(default=None, gt=0)
    original_price: Optional[float] = Field(default=None, gt=0)
    variants: Optional[Dict[str, List[str]]] = None
    images: List[str] = Field(default_factory=list)
    is_bundle: bool = False
    bundle_items: Optional[List[Dict[str, str]]] = None
    is_customizable: bool = False
    max_chars: Optional[int] = Field(default=120, ge=10, le=500)



class ProductOut(ProductIn):
    created_at: str
    updated_at: Optional[str] = None


class CartItem(BaseModel):
    product_id: str
    quantity: int = Field(ge=1, default=1)
    selected_options: Optional[Dict[str, str]] = None


class CheckoutRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    items: List[CartItem] = Field(min_length=1)
    customer_email: Optional[EmailStr] = None
    customer_name: Optional[str] = None
    shipping_country: Optional[str] = None
    shipping_address: Optional[Dict[str, Any]] = None
    phone: Optional[str] = None
    success_url: Optional[str] = None
    cancel_url: Optional[str] = None


class CheckoutResponse(BaseModel):
    checkout_session_id: str
    checkout_url: Optional[str] = None
    url: Optional[str] = None
    payment_provider: str
    order_id: str
    order_number: Optional[str] = None
    payment_configured: bool


class CartSummary(BaseModel):
    model_config = ConfigDict(extra="allow")

    items: List[Dict[str, Any]]
    subtotal: float
    currency: str = "eur"


class ContactRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    name: str
    email: EmailStr
    message: str


class CreateOrderRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    items: List[Dict[str, Any]] = Field(default_factory=list)
    customer: Optional[Dict[str, Any]] = None
    customer_email: Optional[EmailStr] = None
    customer_name: Optional[str] = None
    shipping_address: Optional[Dict[str, Any]] = None
    total: Optional[float] = None
    currency: str = "eur"


class OrderUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    status: Optional[str] = None
    tracking_number: Optional[str] = None
    tracking_url: Optional[str] = None
    mark_read: Optional[bool] = None
    archived: Optional[bool] = None
    notify_customer: bool = True


class ContactUpdateRequest(BaseModel):
    read: Optional[bool] = None
    archived: Optional[bool] = None


class ContactReplyRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    subject: Optional[str] = None
    message: str


PRODUCT_ALLOWED_FIELDS = {
    "id",
    "title_pt",
    "title_en",
    "description_pt",
    "description_en",
    "category",
    "subcategory",
    "price",
    "original_price",
    "variants",
    "images",
    "is_bundle",
    "bundle_items",
    "created_at",
    "updated_at",
    "is_customizable",
    "max_chars",
}


# ===========================================
# HELPERS
# ===========================================


TSHIRT_SUBCATEGORY_OPTIONS = [
    "O poema e tu",
    "Era uma vez",
    "Write that love letter",
    "Dare to",
]
TSHIRT_SUBCATEGORIES_NORMALIZED = {item.strip().lower() for item in TSHIRT_SUBCATEGORY_OPTIONS}
TSHIRT_SUBCATEGORIES_NORMALIZED |= {
    item.strip().lower().replace(" ", "-") for item in TSHIRT_SUBCATEGORY_OPTIONS
}

TSHIRT_DEFAULT_SIZES = ["S", "M", "L", "XL", "XXL"]
TSHIRT_DEFAULT_COLORS = ["white", "black", "red", "blue", "pink", "yellow", "ochre-brown"]
ALLOWED_APPAREL_COLORS = set(TSHIRT_DEFAULT_COLORS)
APPAREL_CATEGORIES = {"tshirts", "t-shirts", "totebags", "tote-bags", "camisas"}
POSTER_DEFAULT_SIZES = ["A4 – 21cm por 29,7cm", "A3 – 29,7 cm por 42,0cm", "A6 postal – 10x15cm",]


def _normalize_category_key(category: Optional[str]) -> str:
    return (category or "").strip().lower().replace(" ", "")


def _normalize_variants(category: Optional[str], variants: Any) -> Dict[str, List[str]]:
    if variants is None or not isinstance(variants, dict):
        variants = {}
    cat = _normalize_category_key(category)
    if cat in APPAREL_CATEGORIES:
        result = {k: list(v) for k, v in variants.items() if isinstance(v, list)}
        if not result.get("sizes"):
            result["sizes"] = list(TSHIRT_DEFAULT_SIZES)
        if not result.get("colors"):
            result["colors"] = list(TSHIRT_DEFAULT_COLORS)
        return result
    if cat == "posters":
        result = {k: list(v) for k, v in variants.items() if isinstance(v, list)}
        if not result.get("sizes"):
            result["sizes"] = list(POSTER_DEFAULT_SIZES)
        return result
    return {k: list(v) for k, v in variants.items() if isinstance(v, list)}


def validate_product_variants(payload: "ProductIn") -> None:
    variants = payload.variants or {}
    cat = _normalize_category_key(payload.category)
    if cat not in APPAREL_CATEGORIES:
        return
    colors = variants.get("colors") or []
    invalid = [c for c in colors if c not in ALLOWED_APPAREL_COLORS]
    if invalid:
        allowed = ", ".join(TSHIRT_DEFAULT_COLORS)
        raise HTTPException(
            status_code=422,
            detail=[{
                "field": "variants.colors",
                "message": f"Invalid colors: {', '.join(invalid)}. Allowed: {allowed}",
            }],
        )

def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except Exception as exc:
        logger.exception("BCRYPT ERROR: %s", exc)
        return False


def create_access_token(data: dict) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {**data, "exp": expire}
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def slugify(raw_value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9\s-]", "", raw_value).strip().lower()
    value = re.sub(r"[\s_-]+", "-", value)
    return value.strip("-")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


ORDER_STATUS_LABELS = {
    "created": "criada",
    "pending": "pendente",
    "paid": "paga",
    "processing": "em preparação",
    "shipped": "enviada",
    "delivered": "entregue",
    "cancelled": "cancelada",
    "refunded": "reembolsada",
    "awaiting_stripe_config": "a aguardar configuração de pagamento",
    "expired": "expirada",
    "payment_failed": "pagamento falhado",
    "awaiting_transfer_proof": "a aguardar comprovativo",
    "proof_submitted": "comprovativo recebido",
}
ALLOWED_ORDER_STATUSES = set(ORDER_STATUS_LABELS)
EU_SHIPPING_COUNTRIES = [
    "AD",
    "AT",
    "BE",
    "BG",
    "CH",
    "CY",
    "CZ",
    "DE",
    "DK",
    "EE",
    "ES",
    "FI",
    "FR",
    "GB",
    "GR",
    "HR",
    "HU",
    "IE",
    "IS",
    "IT",
    "LI",
    "LT",
    "LU",
    "LV",
    "MC",
    "MT",
    "NL",
    "NO",
    "PL",
    "PT",
    "RO",
    "SE",
    "SI",
    "SK",
    "SM",
    "VA",
]
PORTUGAL_SHIPPING_COUNTRY = "PT"
FREE_SHIPPING_THRESHOLD = 50.0
PORTUGAL_SHIPPING_FEE_CENTS = 800
EUROPE_SHIPPING_FEE_CENTS = 1500
SHIPPING_NOTE = f"Envio gratuito para a Europa em compras acima de 50€. Abaixo de 50€: Portugal 8€, resto da Europa 15€. Compras fora da Europa, contactar {CONTACT_EMAIL}."


def email_configured() -> bool:
    """True when at least one mail provider is configured (Resend or SMTP)."""
    provider = _resolve_mail_provider()
    return provider in {"resend", "smtp"}


def normalize_shipping_country(raw_country: Optional[str]) -> Optional[str]:
    if not raw_country:
        return None
    value = raw_country.strip().upper()
    aliases = {
        "PORTUGAL": "PT",
        "PORTUGAL CONTINENTAL": "PT",
        "PT-PT": "PT",
        "GREECE": "GR",
        "GRÉCIA": "GR",
        "GRECIA": "GR",
    }
    return aliases.get(value, value)


def build_checkout_shipping_config(raw_country: Optional[str], subtotal: float = 0.0) -> Dict[str, Any]:
    shipping_country = normalize_shipping_country(raw_country) or PORTUGAL_SHIPPING_COUNTRY
    if shipping_country not in EU_SHIPPING_COUNTRIES:
        raise HTTPException(
            status_code=422,
            detail=f"Compras fora da Europa, contactar {CONTACT_EMAIL}.",
        )

    is_free_shipping = subtotal >= FREE_SHIPPING_THRESHOLD
    if is_free_shipping:
        shipping_amount = 0
        display_name = "Envio gratuito - Europa"
    elif shipping_country == PORTUGAL_SHIPPING_COUNTRY:
        shipping_amount = PORTUGAL_SHIPPING_FEE_CENTS
        display_name = "Envio Portugal"
    else:
        shipping_amount = EUROPE_SHIPPING_FEE_CENTS
        display_name = "Envio Europa"

    allowed_countries = [shipping_country] if raw_country else [PORTUGAL_SHIPPING_COUNTRY]
    return {
        "shipping_country": shipping_country,
        "shipping_amount_cents": shipping_amount,
        "shipping_total": round(shipping_amount / 100, 2),
        "shipping_method": display_name,
        "shipping_note": SHIPPING_NOTE,
        "free_shipping_threshold": FREE_SHIPPING_THRESHOLD,
        "allowed_countries": allowed_countries,
        "shipping_options": [
            {
                "shipping_rate_data": {
                    "type": "fixed_amount",
                    "fixed_amount": {"amount": shipping_amount, "currency": "eur"},
                    "display_name": display_name,
                    "delivery_estimate": {
                        "minimum": {"unit": "business_day", "value": 2},
                        "maximum": {"unit": "business_day", "value": 7},
                    },
                }
            }
        ],
    }


def format_money(value: Any, currency: str = "eur") -> str:
    try:
        amount = float(value or 0)
    except (TypeError, ValueError):
        amount = 0.0
    symbol = "€" if currency.lower() == "eur" else currency.upper()
    return f"{amount:.2f} {symbol}" if symbol != "€" else f"{amount:.2f}€"


def _stringify_address(address: Optional[Dict[str, Any]]) -> str:
    if not address:
        return ""
    parts = [
        address.get("name"),
        address.get("line1"),
        address.get("line2"),
        " ".join(str(v) for v in [address.get("postal_code"), address.get("city")] if v),
        address.get("state"),
        address.get("country"),
    ]
    return "\n".join(str(part) for part in parts if part)


def _normalize_recipients(
    to: str | List[str],
    cc: Optional[str | List[str]],
    bcc: Optional[str | List[str]],
) -> tuple[List[str], List[str], List[str]]:
    recipients = [to] if isinstance(to, str) else [addr for addr in to if addr]
    cc_list = [cc] if isinstance(cc, str) else [addr for addr in (cc or []) if addr]
    bcc_list = [bcc] if isinstance(bcc, str) else [addr for addr in (bcc or []) if addr]
    return recipients, cc_list, bcc_list


def _send_via_resend(
    recipients: List[str],
    cc_list: List[str],
    bcc_list: List[str],
    subject: str,
    body: str,
    reply_to: Optional[str],
    html_body: Optional[str],
    attachments: Optional[List[Dict[str, Any]]],
) -> tuple[bool, Optional[str]]:
    """Send via Resend's HTTPS API. No outbound SMTP — works on Render free."""
    try:
        import resend as _resend
    except ImportError:
        return False, "resend SDK not installed"

    _resend.api_key = RESEND_API_KEY
    from_addr = RESEND_FROM or FROM_EMAIL or "onboarding@resend.dev"

    params: Dict[str, Any] = {
        "from": from_addr,
        "to": recipients or [from_addr],
        "subject": subject or "(no subject)",
    }
    if cc_list:
        params["cc"] = cc_list
    if bcc_list:
        params["bcc"] = bcc_list
    if reply_to:
        params["reply_to"] = reply_to
    if html_body:
        params["html"] = html_body
    if body:
        params["text"] = body

    if attachments:
        resend_attachments: List[Dict[str, Any]] = []
        for attachment in attachments:
            if not isinstance(attachment, dict):
                continue
            content = attachment.get("content")
            if not content:
                continue
            if isinstance(content, str):
                # Already base64 string OR plaintext — Resend SDK wants bytes-like for "content".
                import base64 as _b64
                try:
                    # If it's valid base64 it'll decode fine
                    decoded = _b64.b64decode(content, validate=True)
                    content_b64 = content
                except Exception:
                    decoded = content.encode("utf-8")
                    content_b64 = _b64.b64encode(decoded).decode("ascii")
            else:
                import base64 as _b64
                content_b64 = _b64.b64encode(content).decode("ascii")
            resend_attachments.append({
                "filename": attachment.get("filename") or "attachment.bin",
                "content": content_b64,
                "content_type": attachment.get("content_type") or "application/octet-stream",
                **({"content_id": attachment["content_id"]} if attachment.get("content_id") else {}),
                **({"disposition": attachment["disposition"]} if attachment.get("disposition") else {}),
            })
        if resend_attachments:
            params["attachments"] = resend_attachments

    try:
        resp = _resend.Emails.send(params)
        # resp is a dict like {"id": "..."} on success
        email_id = (resp or {}).get("id") if isinstance(resp, dict) else None
        logger.info("Resend OK subject=%s to=%s id=%s", subject, recipients, email_id)
        return True, None
    except Exception as exc:
        err = f"{type(exc).__name__}: {exc}"
        logger.exception("Resend delivery failed (subject=%s to=%s): %s", subject, recipients, err)
        return False, err[:500]


def _send_via_smtp(
    recipients: List[str],
    cc_list: List[str],
    bcc_list: List[str],
    subject: str,
    body: str,
    reply_to: Optional[str],
    html_body: Optional[str],
    attachments: Optional[List[Dict[str, Any]]],
) -> tuple[bool, Optional[str]]:
    """Legacy SMTP delivery — only works on hosts that allow outbound SMTP."""
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = FROM_EMAIL
    if recipients:
        message["To"] = ", ".join(recipients)
    if cc_list:
        message["Cc"] = ", ".join(cc_list)
    if reply_to:
        message["Reply-To"] = reply_to
    message.set_content(body or " ")
    if html_body:
        message.add_alternative(html_body, subtype="html")

    for attachment in attachments or []:
        if not isinstance(attachment, dict):
            continue
        content = attachment.get("content")
        filename = attachment.get("filename") or "attachment.bin"
        mime_type = attachment.get("content_type") or "application/octet-stream"
        if not content:
            continue
        if isinstance(content, str):
            content = content.encode("utf-8")
        maintype, _, subtype = mime_type.partition("/")
        if not subtype:
            maintype, subtype = "application", "octet-stream"
        message.add_attachment(content, maintype=maintype, subtype=subtype, filename=filename)

    all_recipients = list(dict.fromkeys(recipients + cc_list + bcc_list))

    try:
        if SMTP_USE_TLS and int(SMTP_PORT) != 465:
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=SMTP_TIMEOUT_SECONDS) as smtp:
                smtp.ehlo()
                smtp.starttls(context=ssl.create_default_context())
                smtp.ehlo()
                smtp.login(SMTP_USERNAME, SMTP_PASSWORD)
                refused = smtp.send_message(message, to_addrs=all_recipients)
        else:
            with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=SMTP_TIMEOUT_SECONDS, context=ssl.create_default_context()) as smtp:
                smtp.ehlo()
                smtp.login(SMTP_USERNAME, SMTP_PASSWORD)
                refused = smtp.send_message(message, to_addrs=all_recipients)
        if refused:
            err = f"recipients refused: {refused}"
            logger.error("Email subject=%s %s", subject, err)
            return False, err[:500]
        logger.info("SMTP OK subject=%s to=%s cc=%s bcc=%s", subject, recipients, cc_list, bcc_list)
        return True, None
    except Exception as exc:
        err = f"{type(exc).__name__}: {exc}"
        logger.exception("SMTP delivery failed (subject=%s to=%s): %s", subject, all_recipients, err)
        return False, err[:500]


def send_email(
    to: str | List[str],
    subject: str,
    body: str,
    reply_to: Optional[str] = None,
    cc: Optional[str | List[str]] = None,
    bcc: Optional[str | List[str]] = None,
    html_body: Optional[str] = None,
    attachments: Optional[List[Dict[str, Any]]] = None,
) -> tuple[bool, Optional[str]]:
    """Send an email synchronously. Returns (success, error_message).

    Picks the active provider via _resolve_mail_provider():
      - "resend" → HTTPS API (works on Render free, no SMTP needed)
      - "smtp"   → legacy SMTP (Titan / other)
      - "none"   → no provider configured, returns (False, "...")
    """
    recipients, cc_list, bcc_list = _normalize_recipients(to, cc, bcc)
    if not recipients and not cc_list and not bcc_list:
        return False, "no recipients"

    provider = _resolve_mail_provider()
    if provider == "none":
        logger.warning("Email not sent — no provider configured. subject=%s", subject)
        return False, "no mail provider configured"

    if provider == "resend":
        ok, err = _send_via_resend(recipients, cc_list, bcc_list, subject, body, reply_to, html_body, attachments)
        # Optional fallback: if Resend fails AND SMTP is also configured, try SMTP once.
        if not ok and SMTP_HOST and SMTP_USERNAME and SMTP_PASSWORD and _MAIL_PROVIDER_ENV == "auto":
            logger.warning("Resend failed (%s) — attempting SMTP fallback", err)
            ok2, err2 = _send_via_smtp(recipients, cc_list, bcc_list, subject, body, reply_to, html_body, attachments)
            if ok2:
                return True, None
            return False, f"resend: {err} | smtp_fallback: {err2}"
        return ok, err

    return _send_via_smtp(recipients, cc_list, bcc_list, subject, body, reply_to, html_body, attachments)



async def send_email_async(
    to: str | List[str],
    subject: str,
    body: str,
    reply_to: Optional[str] = None,
    cc: Optional[str | List[str]] = None,
    bcc: Optional[str | List[str]] = None,
    html_body: Optional[str] = None,
    attachments: Optional[List[Dict[str, Any]]] = None,
) -> bool:
    """Backwards-compatible boolean wrapper for callers that only need success/failure."""
    ok, _ = await asyncio.to_thread(
        send_email, to, subject, body, reply_to, cc, bcc, html_body, attachments
    )
    return ok


async def send_email_async_with_error(
    to: str | List[str],
    subject: str,
    body: str,
    reply_to: Optional[str] = None,
    cc: Optional[str | List[str]] = None,
    bcc: Optional[str | List[str]] = None,
    html_body: Optional[str] = None,
    attachments: Optional[List[Dict[str, Any]]] = None,
) -> tuple[bool, Optional[str]]:
    """Returns (success, error_message). Used by the outbox worker."""
    return await asyncio.to_thread(
        send_email, to, subject, body, reply_to, cc, bcc, html_body, attachments
    )


# ===========================================
# MAIL OUTBOX (durable queue + background worker with retries)
# ===========================================

WORKER_ID = f"worker_{uuid.uuid4().hex[:8]}"
OUTBOX_POLL_INTERVAL_SECONDS = int(os.environ.get("OUTBOX_POLL_INTERVAL_SECONDS", "5") or "5")
OUTBOX_BATCH_SIZE = int(os.environ.get("OUTBOX_BATCH_SIZE", "5") or "5")
OUTBOX_MAX_ATTEMPTS = int(os.environ.get("OUTBOX_MAX_ATTEMPTS", "6") or "6")
OUTBOX_STALE_CLAIM_MINUTES = int(os.environ.get("OUTBOX_STALE_CLAIM_MINUTES", "5") or "5")
# Exponential backoff schedule (seconds) per attempt index (1-based).
OUTBOX_BACKOFF_SECONDS = [30, 120, 600, 1800, 7200, 21600]


def _list_recipients(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, list):
        return [str(v).strip() for v in value if v and str(v).strip()]
    return []


def _encode_attachments_for_outbox(attachments: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    import base64
    encoded: List[Dict[str, Any]] = []
    for attachment in attachments or []:
        if not isinstance(attachment, dict):
            continue
        content = attachment.get("content")
        if not content:
            continue
        if isinstance(content, str):
            content = content.encode("utf-8")
        item = {
            "filename": attachment.get("filename") or "attachment.bin",
            "content_type": attachment.get("content_type") or "application/octet-stream",
            "content_b64": base64.b64encode(content).decode("ascii"),
            "size": len(content),
        }
        # Optional inline-image fields. Preserve cid + disposition through the
        # outbox round-trip so Resend can render embedded images (<img src="cid:..."/>).
        if attachment.get("content_id"):
            item["content_id"] = attachment["content_id"]
        if attachment.get("disposition"):
            item["disposition"] = attachment["disposition"]
        encoded.append(item)
    return encoded


def _decode_attachments_from_outbox(stored: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    import base64
    decoded: List[Dict[str, Any]] = []
    for attachment in stored or []:
        if not isinstance(attachment, dict):
            continue
        try:
            content = base64.b64decode(attachment.get("content_b64") or "")
        except Exception:
            content = b""
        item = {
            "filename": attachment.get("filename") or "attachment.bin",
            "content_type": attachment.get("content_type") or "application/octet-stream",
            "content": content,
        }
        if attachment.get("content_id"):
            item["content_id"] = attachment["content_id"]
        if attachment.get("disposition"):
            item["disposition"] = attachment["disposition"]
        decoded.append(item)
    return decoded


async def enqueue_email(
    to: str | List[str],
    subject: str,
    body: str,
    *,
    reply_to: Optional[str] = None,
    cc: Optional[str | List[str]] = None,
    bcc: Optional[str | List[str]] = None,
    html_body: Optional[str] = None,
    attachments: Optional[List[Dict[str, Any]]] = None,
    context: Optional[Dict[str, Any]] = None,
    on_sent: Optional[Dict[str, Any]] = None,
    max_attempts: Optional[int] = None,
) -> Optional[str]:
    """Persist an email into the outbox. Returns the outbox id on success.

    on_sent (optional) format:
        {"collection": "orders", "filter": {"id": "..."}, "set": {"flag_at": "$now"},
         "array_filter": [...optional pymongo array filters...]}
    The `set` values support the magic placeholder "$now" which is replaced with
    the ISO timestamp when the email is actually delivered.
    """
    recipients = _list_recipients(to)
    cc_list = _list_recipients(cc)
    bcc_list = _list_recipients(bcc)
    if not recipients and not cc_list and not bcc_list:
        logger.warning("enqueue_email called with no recipients. subject=%s context=%s", subject, context)
        return None

    if not email_configured():
        # Don't silently drop — write a `failed` row so the author can see in the
        # backoffice that an email was supposed to be sent but couldn't be queued.
        logger.warning("enqueue_email called but mail provider is not configured. subject=%s", subject)
        failed_doc = {
            "id": f"mail_{uuid.uuid4().hex[:14]}",
            "to": recipients, "cc": cc_list, "bcc": bcc_list,
            "subject": subject, "body": body or "", "html_body": html_body, "reply_to": reply_to,
            "attachments": _encode_attachments_for_outbox(attachments),
            "status": "failed",
            "attempts": 0, "max_attempts": max_attempts or OUTBOX_MAX_ATTEMPTS,
            "last_error": "Mail provider is not configured on the server (no Resend/SMTP credentials).",
            "context": context or {},
            "on_sent": on_sent,
            "created_at": now_iso(), "updated_at": now_iso(),
            "next_attempt_at": now_iso(), "sent_at": None,
            "claimed_by": None, "claimed_at": None,
        }
        await db.mail_outbox.insert_one(failed_doc)
        return None

    doc = {
        "id": f"mail_{uuid.uuid4().hex[:14]}",
        "to": recipients,
        "cc": cc_list,
        "bcc": bcc_list,
        "subject": subject,
        "body": body or "",
        "html_body": html_body,
        "reply_to": reply_to,
        "attachments": _encode_attachments_for_outbox(attachments),
        "status": "pending",
        "attempts": 0,
        "max_attempts": max_attempts or OUTBOX_MAX_ATTEMPTS,
        "last_error": None,
        "context": context or {},
        "on_sent": on_sent,
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "next_attempt_at": now_iso(),
        "sent_at": None,
        "claimed_by": None,
        "claimed_at": None,
    }
    await db.mail_outbox.insert_one(doc)
    logger.info(
        "enqueued mail id=%s kind=%s order=%s to=%s subject=%s",
        doc["id"],
        (context or {}).get("kind"),
        (context or {}).get("order_id"),
        recipients,
        subject[:80],
    )
    return doc["id"]


async def record_outbox_failure(
    to: str | List[str],
    subject: str,
    error: str,
    *,
    context: Optional[Dict[str, Any]] = None,
    body: str = "",
) -> str:
    """Insert a `failed` outbox row so a swallowed exception is still visible
    in the backoffice. Used by fulfillment when notify_* crashes."""
    recipients = _list_recipients(to)
    doc = {
        "id": f"mail_{uuid.uuid4().hex[:14]}",
        "to": recipients, "cc": [], "bcc": [],
        "subject": subject, "body": body or "", "html_body": None, "reply_to": None,
        "attachments": [],
        "status": "failed",
        "attempts": 0, "max_attempts": OUTBOX_MAX_ATTEMPTS,
        "last_error": str(error)[:500],
        "context": context or {},
        "on_sent": None,
        "created_at": now_iso(), "updated_at": now_iso(),
        "next_attempt_at": now_iso(), "sent_at": None,
        "claimed_by": None, "claimed_at": None,
    }
    await db.mail_outbox.insert_one(doc)
    logger.warning(
        "recorded outbox FAILURE id=%s kind=%s order=%s to=%s error=%s",
        doc["id"], (context or {}).get("kind"), (context or {}).get("order_id"),
        recipients, str(error)[:200],
    )
    return doc["id"]


def _resolve_now_placeholders(set_dict: Dict[str, Any], now_value: str) -> Dict[str, Any]:
    resolved = {}
    for key, value in (set_dict or {}).items():
        if value == "$now":
            resolved[key] = now_value
        else:
            resolved[key] = value
    return resolved


async def _apply_on_sent_hook(on_sent: Optional[Dict[str, Any]], sent_iso: str) -> None:
    if not on_sent or not isinstance(on_sent, dict):
        return
    collection_name = on_sent.get("collection")
    filter_q = on_sent.get("filter") or {}
    set_q = on_sent.get("set") or {}
    array_filters = on_sent.get("array_filters")
    if not collection_name or not filter_q or not set_q:
        return
    update_doc = {"$set": _resolve_now_placeholders(set_q, sent_iso)}
    try:
        if array_filters:
            await db[collection_name].update_one(filter_q, update_doc, array_filters=array_filters)
        else:
            await db[collection_name].update_one(filter_q, update_doc)
    except Exception as exc:
        logger.exception("on_sent hook failed (collection=%s filter=%s): %s", collection_name, filter_q, exc)


async def _claim_next_outbox_job() -> Optional[Dict[str, Any]]:
    now_dt = datetime.now(timezone.utc)
    stale_threshold = (now_dt - timedelta(minutes=OUTBOX_STALE_CLAIM_MINUTES)).isoformat()
    now = now_dt.isoformat()
    # Atomically pick a job that's pending OR a stale processing job.
    raw = await db.mail_outbox.find_one_and_update(
        {
            "$or": [
                {"status": "pending", "next_attempt_at": {"$lte": now}},
                {"status": "processing", "claimed_at": {"$lt": stale_threshold}},
            ],
        },
        {
            "$set": {
                "status": "processing",
                "claimed_by": WORKER_ID,
                "claimed_at": now,
                "updated_at": now,
            },
            "$inc": {"attempts": 1},
        },
        sort=[("next_attempt_at", 1), ("created_at", 1)],
        return_document=True,
    )
    if raw is None:
        return None
    return {k: v for k, v in raw.items() if k != "_id"}


async def _process_outbox_job(job: Dict[str, Any]) -> None:
    attempts = int(job.get("attempts") or 1)
    max_attempts = int(job.get("max_attempts") or OUTBOX_MAX_ATTEMPTS)
    attachments = _decode_attachments_from_outbox(job.get("attachments") or [])

    # Hard wall-clock so a wedged Titan socket can never block the worker
    # indefinitely. Slightly larger than SMTP_TIMEOUT_SECONDS so that smtplib
    # has a chance to fail naturally first (and give us a precise error),
    # otherwise we abort and let the backoff schedule retry.
    send_deadline = max(SMTP_TIMEOUT_SECONDS + 5, 25)
    try:
        delivered, error_msg = await asyncio.wait_for(
            send_email_async_with_error(
                job.get("to") or [],
                job.get("subject") or "",
                job.get("body") or "",
                reply_to=job.get("reply_to"),
                cc=job.get("cc") or None,
                bcc=job.get("bcc") or None,
                html_body=job.get("html_body"),
                attachments=attachments or None,
            ),
            timeout=send_deadline,
        )
    except asyncio.TimeoutError:
        delivered = False
        error_msg = f"SMTP send wedged > {send_deadline}s — aborted by worker watchdog"
        logger.error("Outbox %s aborted (watchdog %ss)", job.get("id"), send_deadline)

    now = now_iso()
    if delivered:
        # Apply on_sent hook first so external observers seeing status="sent"
        # are guaranteed to see the linked side-effect already applied.
        await _apply_on_sent_hook(job.get("on_sent"), now)
        await db.mail_outbox.update_one(
            {"id": job["id"]},
            {"$set": {
                "status": "sent",
                "sent_at": now,
                "updated_at": now,
                "last_error": None,
                "claimed_by": None,
                "claimed_at": None,
            }},
        )
        logger.info("Outbox %s delivered (attempt %s/%s)", job.get("id"), attempts, max_attempts)
        return

    err = error_msg or "SMTP delivery failed"
    if attempts >= max_attempts:
        await db.mail_outbox.update_one(
            {"id": job["id"]},
            {"$set": {
                "status": "failed",
                "updated_at": now,
                "last_error": err,
                "claimed_by": None,
                "claimed_at": None,
            }},
        )
        logger.error("Outbox %s permanently failed after %s attempts: %s", job.get("id"), attempts, err)
        return

    backoff_seconds = OUTBOX_BACKOFF_SECONDS[min(attempts - 1, len(OUTBOX_BACKOFF_SECONDS) - 1)]
    next_attempt_dt = datetime.now(timezone.utc) + timedelta(seconds=backoff_seconds)
    await db.mail_outbox.update_one(
        {"id": job["id"]},
        {"$set": {
            "status": "pending",
            "updated_at": now,
            "next_attempt_at": next_attempt_dt.isoformat(),
            "last_error": err,
            "claimed_by": None,
            "claimed_at": None,
        }},
    )
    logger.warning(
        "Outbox %s delivery failed (attempt %s/%s). Retrying in %ss. err=%s",
        job.get("id"), attempts, max_attempts, backoff_seconds, err,
    )


async def _outbox_worker_loop() -> None:
    logger.info("Mail outbox worker started (id=%s, poll=%ss, batch=%s)",
                WORKER_ID, OUTBOX_POLL_INTERVAL_SECONDS, OUTBOX_BATCH_SIZE)
    while True:
        try:
            for _ in range(OUTBOX_BATCH_SIZE):
                job = await _claim_next_outbox_job()
                if not job:
                    break
                try:
                    await _process_outbox_job(job)
                except Exception as exc:
                    logger.exception("Outbox job %s raised: %s", job.get("id"), exc)
                    # Release the claim so it can be retried on next tick.
                    await db.mail_outbox.update_one(
                        {"id": job["id"], "status": "processing"},
                        {"$set": {
                            "status": "pending",
                            "claimed_by": None,
                            "claimed_at": None,
                            "last_error": str(exc)[:500],
                            "updated_at": now_iso(),
                        }},
                    )
        except asyncio.CancelledError:
            logger.info("Mail outbox worker cancelled")
            raise
        except Exception as exc:
            logger.exception("Mail outbox worker iteration error: %s", exc)
        await asyncio.sleep(OUTBOX_POLL_INTERVAL_SECONDS)


def unique_recipients(*recipients: Optional[str]) -> List[str]:
    seen = set()
    unique = []
    for recipient in recipients:
        if not recipient:
            continue
        normalized = recipient.strip().lower()
        if normalized and normalized not in seen:
            seen.add(normalized)
            unique.append(recipient.strip())
    return unique


def normalize_shipping_address(raw_address: Optional[Dict[str, Any]], name: Optional[str] = None, phone: Optional[str] = None) -> Optional[Dict[str, Any]]:
    if not isinstance(raw_address, dict):
        return None
    address = raw_address.get("address") if isinstance(raw_address.get("address"), dict) else raw_address
    normalized = {
        "name": raw_address.get("name") or name,
        "phone": raw_address.get("phone") or phone,
        "line1": address.get("line1") or address.get("address_line1") or address.get("street") or address.get("address") or address.get("morada"),
        "line2": address.get("line2") or address.get("address_line2") or address.get("apartment") or address.get("complement"),
        "postal_code": address.get("postal_code") or address.get("postalCode") or address.get("zip") or address.get("postcode") or address.get("codigo_postal"),
        "city": address.get("city") or address.get("locality") or address.get("cidade"),
        "state": address.get("state") or address.get("region") or address.get("distrito"),
        "country": normalize_shipping_country(address.get("country") or raw_address.get("country")),
    }
    return {key: value for key, value in normalized.items() if value}


def stripe_address_from_shipping_address(address: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not address:
        return None
    stripe_address = {
        "line1": address.get("line1"),
        "line2": address.get("line2"),
        "postal_code": address.get("postal_code"),
        "city": address.get("city"),
        "state": address.get("state"),
        "country": address.get("country"),
    }
    return {key: value for key, value in stripe_address.items() if value}


async def create_stripe_customer_for_checkout(
    payload: CheckoutRequest,
    shipping_address: Optional[Dict[str, Any]],
    *,
    phone_override: Optional[str] = None,
) -> Optional[str]:
    """Create (or attempt to create) a Stripe Customer pre-filled with the data
    the buyer just submitted so the Checkout page shows email + name + phone
    pre-filled. Returns the customer.id or None if Stripe is not configured /
    we have nothing useful to send.

    ``phone_override`` lets the caller pass a phone resolved from sources
    other than ``payload.phone`` (e.g. the raw payload, or a nested
    ``customer.phone``). The override wins over ``payload.phone``.

    Important: We INTENTIONALLY create a customer even when there's no
    ``shipping_address`` — the phone alone justifies it so the Checkout phone
    input arrives pre-populated (otherwise Stripe ignores phones passed via
    ``customer_email``-only sessions)."""
    if not stripe.api_key:
        return None

    phone_raw = phone_override or payload.phone or (shipping_address or {}).get("phone")
    phone = normalize_phone_e164(phone_raw, default_country="PT")
    has_email = bool(payload.customer_email)
    name = payload.customer_name or (shipping_address or {}).get("name")

    # If we have nothing to give Stripe, fall back to the email-only path
    # (Session.create with customer_email=...).
    if not (has_email or name or phone):
        return None

    customer_payload: Dict[str, Any] = {}
    if has_email:
        customer_payload["email"] = str(payload.customer_email)
    if name:
        customer_payload["name"] = name
    if phone:
        customer_payload["phone"] = phone

    stripe_address = stripe_address_from_shipping_address(shipping_address) if shipping_address else None
    if stripe_address:
        customer_payload["address"] = stripe_address
        customer_payload["shipping"] = {
            "name": name or str(payload.customer_email or "Cliente"),
            "address": stripe_address,
        }
        if phone:
            customer_payload["shipping"]["phone"] = phone

    logger.info(
        "create_stripe_customer payload: email=%s name=%s phone=%s has_address=%s",
        bool(has_email), bool(name), phone, bool(stripe_address),
    )

    async def _create(payload_to_send: Dict[str, Any]) -> Optional[str]:
        try:
            customer = await asyncio.to_thread(stripe.Customer.create, **payload_to_send)
            return customer.id
        except Exception as exc:
            logger.warning("Stripe Customer.create failed (payload keys=%s): %s",
                           sorted(payload_to_send.keys()), exc)
            return None

    customer_id = await _create(customer_payload)
    if customer_id:
        return customer_id

    # If Stripe rejected — most often because the phone is malformed — retry
    # without the phone so we still pre-fill email + name + address.
    if "phone" in customer_payload:
        retry_payload = {k: v for k, v in customer_payload.items() if k != "phone"}
        if "shipping" in retry_payload and isinstance(retry_payload["shipping"], dict):
            retry_payload["shipping"] = {k: v for k, v in retry_payload["shipping"].items() if k != "phone"}
        if retry_payload:
            logger.info("Retrying Stripe Customer.create without phone after rejection.")
            return await _create(retry_payload)
    return None


_E164_RE = re.compile(r"^\+\d{8,15}$")


def normalize_phone_e164(raw: Optional[str], *, default_country: str = "PT") -> Optional[str]:
    """Best-effort normalisation to E.164. We avoid pulling phonenumbers as a
    dependency — this covers the Portuguese-centric cases the Love Letters
    store sees in practice and falls back to None for anything ambiguous."""
    if not raw:
        return None
    if isinstance(raw, str):
        raw_str = raw.strip()
    else:
        raw_str = str(raw).strip()
    if not raw_str:
        return None
    # Strip everything except digits and a possible leading '+'.
    cleaned = re.sub(r"[\s\-().]", "", raw_str)
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    if cleaned.startswith("+"):
        return cleaned if _E164_RE.match(cleaned) else None
    digits = re.sub(r"\D", "", cleaned)
    if not digits:
        return None
    # Portugal: 9 dígitos a começar por 9 = telemóvel. 9 a começar por 2 = fixo.
    if default_country.upper() == "PT" and len(digits) == 9 and digits[0] in {"2", "3", "9"}:
        return f"+351{digits}"
    # Standalone PT with leading 0 (00 already handled above).
    if default_country.upper() == "PT" and len(digits) == 10 and digits.startswith("0"):
        rest = digits[1:]
        if rest[0] in {"2", "3", "9"}:
            return f"+351{rest}"
    if 8 <= len(digits) <= 15:
        # No country code we can infer — refuse instead of guessing.
        return None
    return None


def contact_reply_mailto(contact: Dict[str, Any]) -> str:
    subject = quote(f"Re: Mensagem Love Letters {contact.get('id', '')}".strip())
    body = quote(
        "\n\n--- Mensagem original ---\n"
        f"Nome: {contact.get('name', '')}\n"
        f"Email: {contact.get('email', '')}\n\n"
        f"{contact.get('message', '')}"
    )
    return f"mailto:{contact.get('email', '')}?subject={subject}&body={body}"


def normalize_contact_for_response(contact: Dict[str, Any]) -> Dict[str, Any]:
    normalized = dict(contact)
    normalized["reply_mailto"] = contact_reply_mailto(contact)
    normalized["webmail_url"] = WEBMAIL_URL
    return normalized


async def generate_order_number() -> str:
    prefix = datetime.now(timezone.utc).strftime("LL-%Y%m%d")
    for _ in range(10):
        candidate = f"{prefix}-{uuid.uuid4().hex[:6].upper()}"
        if not await db.orders.find_one({"order_number": candidate}, {"_id": 1}):
            return candidate
    return f"{prefix}-{uuid.uuid4().hex[:10].upper()}"


# ===========================================
# EMAIL TEMPLATES (editable via backoffice)
# ===========================================

EMAIL_TEMPLATE_KEYS: Dict[str, Dict[str, Any]] = {
    "order_confirmation_customer": {
        "name": "Confirmação de encomenda — cliente",
        "description": "Enviado ao cliente quando uma encomenda é paga com sucesso.",
        "variables": [
            "order_number", "customer_name", "customer_email", "status_label",
            "total_formatted", "subtotal_formatted", "shipping_formatted",
            "currency", "items", "shipping_address_text", "tracking_number",
            "tracking_url", "contact_email", "webmail_url",
        ],
    },
    "order_status_update_customer": {
        "name": "Atualização de estado — cliente",
        "description": "Enviado ao cliente quando o estado ou tracking de uma encomenda muda.",
        "variables": [
            "order_number", "customer_name", "status_label",
            "total_formatted", "items", "shipping_address_text",
            "tracking_number", "tracking_url", "contact_email",
        ],
    },
    "contact_acknowledgement_customer": {
        "name": "Confirmação de receção de contacto — cliente",
        "description": "Enviado automaticamente quando um cliente submete o formulário de contacto.",
        "variables": ["customer_name", "customer_email", "message", "contact_email"],
    },
}


DEFAULT_EMAIL_TEMPLATES: Dict[str, Dict[str, str]] = {
    "order_confirmation_customer": {
        "subject": "Confirmação da encomenda {{ order_number }}",
        "html_body": """<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family: Georgia, 'Times New Roman', serif; color:#2b2b2b; background:#faf7f2; padding:24px;">
  <div style="max-width:600px; margin:0 auto; background:#ffffff; border:1px solid #ece6dc; padding:32px;">
    <h1 style="font-size:22px; margin:0 0 16px; color:#7a2e2e;">Obrigada pela sua compra ♥</h1>
    <p>Olá {{ customer_name or "" }},</p>
    <p>Recebemos o pagamento da sua encomenda na <strong>Love Letters</strong>. Em breve preparamos o envio.</p>
    <p style="margin:24px 0 8px;"><strong>Encomenda:</strong> {{ order_number }}<br>
       <strong>Estado:</strong> {{ status_label }}<br>
       {% if total_formatted %}<strong>Total:</strong> {{ total_formatted }}{% endif %}</p>
    {% if items %}
    <table style="width:100%; border-collapse:collapse; margin:16px 0;">
      <thead><tr style="background:#f4ecdf;"><th align="left" style="padding:8px;">Produto</th><th align="right" style="padding:8px;">Qtd.</th><th align="right" style="padding:8px;">Valor</th></tr></thead>
      <tbody>
      {% for item in items %}
      <tr style="border-bottom:1px solid #ece6dc;">
        <td style="padding:8px;">{{ item.title }}</td>
        <td align="right" style="padding:8px;">{{ item.quantity }}</td>
        <td align="right" style="padding:8px;">{{ item.line_total_formatted or "" }}</td>
      </tr>
      {% endfor %}
      </tbody>
    </table>
    {% endif %}
    {% if shipping_address_text %}
    <p><strong>Morada de envio:</strong><br><span style="white-space:pre-line;">{{ shipping_address_text }}</span></p>
    {% endif %}
    <p style="margin-top:24px;">Com carinho,<br><em>Love Letters</em><br><a href="mailto:{{ contact_email }}">{{ contact_email }}</a></p>
  </div>
</body></html>""",
        "text_body": """Obrigada pela sua compra na Love Letters.

Encomenda: {{ order_number }}
Estado: {{ status_label }}
{% if total_formatted %}Total: {{ total_formatted }}{% endif %}

{% if items %}Produtos:
{% for item in items %}- {{ item.quantity }}x {{ item.title }}{% if item.line_total_formatted %} — {{ item.line_total_formatted }}{% endif %}
{% endfor %}{% endif %}
{% if shipping_address_text %}Morada de envio:
{{ shipping_address_text }}
{% endif %}
Questões: {{ contact_email }}""",
    },
    "order_status_update_customer": {
        "subject": "Atualização da encomenda {{ order_number }}",
        "html_body": """<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family: Georgia, 'Times New Roman', serif; color:#2b2b2b; background:#faf7f2; padding:24px;">
  <div style="max-width:600px; margin:0 auto; background:#ffffff; border:1px solid #ece6dc; padding:32px;">
    <h1 style="font-size:20px; margin:0 0 16px; color:#7a2e2e;">A sua encomenda foi atualizada</h1>
    <p>Olá {{ customer_name or "" }},</p>
    <p>Há novidades sobre a sua encomenda <strong>{{ order_number }}</strong>.</p>
    <p><strong>Novo estado:</strong> {{ status_label }}</p>
    {% if tracking_number %}
    <p><strong>Tracking:</strong> {{ tracking_number }}{% if tracking_url %} (<a href="{{ tracking_url }}">acompanhar envio</a>){% endif %}</p>
    {% endif %}
    {% if total_formatted %}<p><strong>Total:</strong> {{ total_formatted }}</p>{% endif %}
    <p style="margin-top:24px;">Com carinho,<br><em>Love Letters</em><br><a href="mailto:{{ contact_email }}">{{ contact_email }}</a></p>
  </div>
</body></html>""",
        "text_body": """A sua encomenda foi atualizada.

Encomenda: {{ order_number }}
Novo estado: {{ status_label }}
{% if tracking_number %}Tracking: {{ tracking_number }}{% if tracking_url %} ({{ tracking_url }}){% endif %}
{% endif %}{% if total_formatted %}Total: {{ total_formatted }}
{% endif %}
Questões: {{ contact_email }}""",
    },
    "contact_acknowledgement_customer": {
        "subject": "[Love Letters] Recebemos a sua mensagem — em breve respondemos",
        "html_body": """<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family: Georgia, 'Times New Roman', serif; color:#2b2b2b; background:#faf7f2; padding:24px;">
  <div style="max-width:600px; margin:0 auto; background:#ffffff; border:1px solid #ece6dc; padding:32px;">
    <p>Olá {{ customer_name }},</p>
    <p>Obrigada por nos contactar através do site Love Letters. Recebemos a sua mensagem e iremos responder o mais brevemente possível.</p>
    <p style="font-size:14px; color:#555;">Para que tenha um registo, esta foi a mensagem que recebemos:</p>
    <blockquote style="border-left:3px solid #d9c9aa; padding:8px 16px; color:#444; margin:16px 0; white-space:pre-line;">{{ message }}</blockquote>
    <p style="margin-top:24px;">Com carinho,<br><em>Love Letters</em><br><a href="mailto:{{ contact_email }}">{{ contact_email }}</a></p>
  </div>
</body></html>""",
        "text_body": """Olá {{ customer_name }},

Obrigada por nos contactar através do site Love Letters.
Recebemos a sua mensagem e iremos responder o mais brevemente possível.

Para que tenha um registo, esta foi a mensagem que recebemos:
---------------------
{{ message }}
---------------------

Com carinho,
Love Letters
{{ contact_email }}""",
    },
}


_jinja_env = Environment(
    loader=BaseLoader(),
    autoescape=select_autoescape(enabled_extensions=("html",), default_for_string=False),
    trim_blocks=False,
    lstrip_blocks=False,
)


async def _get_template_doc(key: str) -> Dict[str, str]:
    """Return template doc for a key, merging DB overrides with defaults."""
    default = DEFAULT_EMAIL_TEMPLATES.get(key) or {}
    custom = await db.email_templates.find_one({"key": key}, {"_id": 0}) if key else None
    if not custom:
        return {"subject": default.get("subject", ""),
                "html_body": default.get("html_body", ""),
                "text_body": default.get("text_body", "")}
    return {
        "subject": custom.get("subject") or default.get("subject", ""),
        "html_body": custom.get("html_body") or default.get("html_body", ""),
        "text_body": custom.get("text_body") or default.get("text_body", ""),
    }


def _render_template_string(source: str, ctx: Dict[str, Any], *, html: bool = False) -> str:
    if not source:
        return ""
    try:
        if html:
            # Use a separate env with autoescape for HTML rendering
            env = Environment(loader=BaseLoader(), autoescape=True)
        else:
            env = _jinja_env
        return env.from_string(source).render(**ctx)
    except TemplateError as exc:
        logger.warning("Email template render failed: %s | source=%s", exc, (source or "")[:120])
        return source


async def render_email_template(key: str, ctx: Dict[str, Any]) -> Dict[str, str]:
    """Render an email template by key with the provided context. Returns
    {subject, html_body, text_body}. Falls back to defaults if no custom doc."""
    tpl = await _get_template_doc(key)
    return {
        "subject": _render_template_string(tpl["subject"], ctx, html=False),
        "html_body": _render_template_string(tpl["html_body"], ctx, html=True),
        "text_body": _render_template_string(tpl["text_body"], ctx, html=False),
    }


def _build_order_template_context(order: Dict[str, Any]) -> Dict[str, Any]:
    """Common context used by order_confirmation_customer and
    order_status_update_customer templates."""
    currency = order.get("currency", "eur")
    total = order.get("total") if order.get("total") is not None else order.get("subtotal")
    subtotal = order.get("subtotal")
    shipping = order.get("shipping_total")
    customer = order.get("customer") or {}
    items_ctx: List[Dict[str, Any]] = []
    for item in (order.get("items") or []):
        title = (item.get("title_pt") or item.get("title_en") or item.get("description")
                 or item.get("product_id") or "Produto")
        line_total = item.get("line_total") or item.get("amount_total")
        items_ctx.append({
            "title": title,
            "quantity": item.get("quantity", 1),
            "unit_price": item.get("unit_price"),
            "unit_price_formatted": format_money(item.get("unit_price"), currency) if item.get("unit_price") is not None else "",
            "line_total": line_total,
            "line_total_formatted": format_money(line_total, currency) if line_total is not None else "",
            "selected_options": item.get("selected_options") or {},
        })
    shipping_address = order.get("shipping_address") or customer.get("shipping_address")
    return {
        "order_number": order.get("order_number") or order.get("id"),
        "order_id": order.get("id"),
        "customer_name": order.get("customer_name") or customer.get("name") or "",
        "customer_email": order.get("customer_email") or customer.get("email") or "",
        "status": order.get("status"),
        "status_label": ORDER_STATUS_LABELS.get(order.get("status"), order.get("status", "") or ""),
        "total": total,
        "total_formatted": format_money(total, currency) if total is not None else "",
        "subtotal": subtotal,
        "subtotal_formatted": format_money(subtotal, currency) if subtotal is not None else "",
        "shipping_total": shipping,
        "shipping_formatted": format_money(shipping, currency) if shipping is not None else "",
        "currency": currency,
        "items": items_ctx,
        "shipping_address": shipping_address,
        "shipping_address_text": _stringify_address(shipping_address),
        "tracking_number": order.get("tracking_number") or "",
        "tracking_url": order.get("tracking_url") or "",
        "contact_email": CONTACT_EMAIL,
        "webmail_url": WEBMAIL_URL,
    }


def build_order_email_body(order: Dict[str, Any], intro: str, include_tracking: bool = True) -> str:
    order_number = order.get("order_number") or order.get("id")
    currency = order.get("currency", "eur")
    total = order.get("total") if order.get("total") is not None else order.get("subtotal")
    lines = [intro, "", f"Encomenda: {order_number}", f"Estado: {ORDER_STATUS_LABELS.get(order.get('status'), order.get('status', ''))}"]
    if total is not None:
        lines.append(f"Total: {format_money(total, currency)}")
    if include_tracking and order.get("tracking_number"):
        lines.extend(["", f"Tracking number: {order['tracking_number']}"])
        if order.get("tracking_url"):
            lines.append(f"Tracking URL: {order['tracking_url']}")
    if order.get("items"):
        lines.extend(["", "Produtos:"])
        for item in order["items"]:
            title = item.get("title_pt") or item.get("title_en") or item.get("description") or item.get("product_id") or "Produto"
            quantity = item.get("quantity", 1)
            line_total = item.get("line_total") or item.get("amount_total")
            suffix = f" — {format_money(line_total, currency)}" if line_total is not None else ""
            lines.append(f"- {quantity}x {title}{suffix}")
    shipping_address = order.get("shipping_address") or (order.get("customer") or {}).get("shipping_address")
    if shipping_address:
        lines.extend(["", "Morada de envio:", _stringify_address(shipping_address)])
    lines.extend(["", f"Questões ou compras fora da Europa: {CONTACT_EMAIL}"])
    return "\n".join(lines)


def customer_email_from_order(order: Dict[str, Any]) -> Optional[str]:
    customer = order.get("customer") or {}
    return order.get("customer_email") or customer.get("email")


async def notify_order_customer(
    order: Dict[str, Any],
    subject: str,
    intro: str,
    *,
    on_sent_field: Optional[str] = None,
    template_key: Optional[str] = None,
) -> bool:
    email = customer_email_from_order(order)
    if not email:
        logger.warning("notify_order_customer skipped: no customer email on order id=%s", order.get("id"))
        return False
    on_sent = None
    if on_sent_field and order.get("id"):
        on_sent = {
            "collection": "orders",
            "filter": {"id": order["id"]},
            "set": {on_sent_field: "$now"},
        }

    # If a template key is supplied, render via the editable template.
    html_body: Optional[str] = None
    text_body: str
    final_subject = subject
    if template_key:
        try:
            ctx = _build_order_template_context(order)
            rendered = await render_email_template(template_key, ctx)
            if rendered.get("subject"):
                final_subject = rendered["subject"]
            if rendered.get("html_body"):
                html_body = rendered["html_body"]
            text_body = rendered.get("text_body") or build_order_email_body(order, intro)
        except Exception as exc:
            logger.exception("Template rendering failed for key=%s order=%s: %s",
                             template_key, order.get("id"), exc)
            text_body = build_order_email_body(order, intro)
    else:
        text_body = build_order_email_body(order, intro)

    queued_id = await enqueue_email(
        email,
        final_subject,
        text_body,
        html_body=html_body,
        context={
            "kind": "order_customer_notification",
            "order_id": order.get("id"),
            "template_key": template_key,
        },
        on_sent=on_sent,
    )
    if not queued_id:
        logger.warning("notify_order_customer enqueue returned None (mail not configured?) order=%s", order.get("id"))
    return bool(queued_id)


async def notify_admin_order(order: Dict[str, Any], subject: str) -> bool:
    recipients = unique_recipients(ORDERS_NOTIFY_EMAIL, CONTACT_EMAIL)
    on_sent = None
    if order.get("id"):
        on_sent = {
            "collection": "orders",
            "filter": {"id": order["id"]},
            "set": {"admin_notification_sent_at": "$now"},
        }
    queued_id = await enqueue_email(
        recipients,
        subject,
        build_order_email_body(order, "Nova atividade numa encomenda."),
        context={"kind": "order_admin_notification", "order_id": order.get("id")},
        on_sent=on_sent,
    )
    return bool(queued_id)


async def send_and_record_order_update(order_id: str, order: Dict[str, Any], subject: str, intro: str) -> None:
    queued = await notify_order_customer(
        order, subject, intro,
        on_sent_field="last_customer_notification_sent_at",
        template_key="order_status_update_customer",
    )
    await db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "last_customer_notification_queued_at": now_iso(),
            "last_customer_notification_success": None if queued else False,
        }},
    )


async def send_and_record_contact_notification(contact_id: str, payload: ContactRequest) -> None:
    admin_recipients = unique_recipients(CONTACT_EMAIL, ORDERS_NOTIFY_EMAIL)
    admin_body = (
        "═══════════════════════════════════════════════════\n"
        " MENSAGEM RECEBIDA NO SITE LOVE LETTERS\n"
        " (cliente enviou esta mensagem através do formulário de contacto)\n"
        "═══════════════════════════════════════════════════\n\n"
        f"DE:      {payload.name} <{payload.email}>\n"
        f"PARA:    Love Letters (hello@weloveloveletters.com)\n"
        f"QUANDO:  {now_iso()}\n"
        f"CONTACT ID: {contact_id}\n\n"
        "MENSAGEM DO CLIENTE:\n"
        "---------------------\n"
        f"{payload.message}\n"
        "---------------------\n\n"
        "Para responder, basta usar o botão Reply do email "
        "(o reply_to está apontado ao cliente) ou aceder ao backoffice.\n"
    )
    queued_admin = await enqueue_email(
        admin_recipients,
        f"[Contacto novo] {payload.name} enviou-vos uma mensagem",
        admin_body,
        reply_to=str(payload.email),
        context={"kind": "contact_admin_notification", "contact_id": contact_id},
        on_sent={
            "collection": "contacts",
            "filter": {"id": contact_id},
            "set": {"email_sent_at": "$now", "email_send_success": True},
        },
    )

    customer_ctx = {
        "customer_name": payload.name,
        "customer_email": str(payload.email),
        "message": payload.message,
        "contact_email": CONTACT_EMAIL,
    }
    rendered_customer = await render_email_template("contact_acknowledgement_customer", customer_ctx)
    customer_subject = rendered_customer.get("subject") or "[Love Letters] Recebemos a sua mensagem — em breve respondemos"
    customer_text = rendered_customer.get("text_body") or (
        f"Olá {payload.name},\n\n"
        "Obrigada por nos contactar através do site Love Letters.\n"
        "Recebemos a sua mensagem e iremos responder o mais brevemente possível.\n\n"
        f"Mensagem original:\n{payload.message}\n\n"
        f"Com carinho,\nLove Letters\n{CONTACT_EMAIL}\n"
    )
    customer_html = rendered_customer.get("html_body") or None
    queued_customer = await enqueue_email(
        str(payload.email),
        customer_subject,
        customer_text,
        html_body=customer_html,
        reply_to=CONTACT_EMAIL,
        context={"kind": "contact_customer_ack", "contact_id": contact_id,
                 "template_key": "contact_acknowledgement_customer"},
        on_sent={
            "collection": "contacts",
            "filter": {"id": contact_id},
            "set": {"customer_ack_sent_at": "$now", "customer_ack_success": True},
        },
    )

    await db.contacts.update_one(
        {"id": contact_id},
        {"$set": {
            "email_queued_at": now_iso() if queued_admin else None,
            "customer_ack_queued_at": now_iso() if queued_customer else None,
        }},
    )


def _stripe_to_dict(obj: Any) -> Dict[str, Any]:
    """Convert a Stripe SDK object to a plain dict, recursively. Works with
    both legacy ``StripeObject`` (had ``to_dict_recursive``) and the v15+
    object (only ``to_dict``). Lists / nested objects are converted too.

    Important: ``dict(stripe_obj)`` does NOT work on stripe>=15 because
    ``StripeObject`` is no longer a Mapping and its ``__iter__`` yields integer
    indices (which immediately raises ``KeyError: 0`` when ``dict()`` tries to
    look them up as keys). This bug silently broke
    ``fulfill_paid_checkout_session`` for ~2 weeks."""
    if obj is None:
        return {}
    if isinstance(obj, dict):
        return {k: _stripe_normalize_value(v) for k, v in obj.items()}
    if hasattr(obj, "to_dict_recursive"):
        return obj.to_dict_recursive()
    if hasattr(obj, "to_dict"):
        return _stripe_normalize_value(obj.to_dict())  # type: ignore[arg-type]
    try:
        return {k: _stripe_normalize_value(v) for k, v in obj.items()}  # type: ignore[attr-defined]
    except Exception:
        return {}


def _stripe_normalize_value(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _stripe_normalize_value(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_stripe_normalize_value(v) for v in value]
    if hasattr(value, "to_dict") or hasattr(value, "to_dict_recursive"):
        return _stripe_to_dict(value)
    return value


def address_from_stripe_session(session_obj: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    shipping_details = session_obj.get("shipping_details") or {}
    address = shipping_details.get("address") or {}
    if not address:
        customer_details = session_obj.get("customer_details") or {}
        address = customer_details.get("address") or {}
    if not address:
        return None
    normalized = dict(address)
    if shipping_details.get("name"):
        normalized["name"] = shipping_details.get("name")
    return normalized


def customer_from_stripe_session(session_obj: Dict[str, Any]) -> Dict[str, Any]:
    customer_details = session_obj.get("customer_details") or {}
    shipping_details = session_obj.get("shipping_details") or {}
    return {
        "name": customer_details.get("name") or shipping_details.get("name"),
        "email": customer_details.get("email") or session_obj.get("customer_email"),
        "phone": customer_details.get("phone"),
        "shipping_address": address_from_stripe_session(session_obj),
    }


def line_items_from_stripe(line_items: Any) -> List[Dict[str, Any]]:
    if isinstance(line_items, dict):
        data = line_items.get("data") or []
    else:
        data = getattr(line_items, "data", None) or []
    normalized = []
    for item in data:
        if not isinstance(item, dict):
            item = _stripe_to_dict(item)
        amount_total = item.get("amount_total")
        normalized.append({
            "product_id": (item.get("price") or {}).get("product") if isinstance(item.get("price"), dict) else None,
            "title_pt": item.get("description"),
            "title_en": item.get("description"),
            "description": item.get("description"),
            "quantity": item.get("quantity", 1),
            "unit_price": round(float(item.get("amount_subtotal", amount_total or 0)) / 100 / max(int(item.get("quantity") or 1), 1), 2),
            "line_total": round(float(amount_total or 0) / 100, 2),
            "selected_options": {},
        })
    return normalized


async def get_current_admin(credentials: HTTPAuthorizationCredentials = Depends(security)) -> str:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username = payload.get("sub")
        if username != ADMIN_USERNAME:
            raise HTTPException(status_code=401, detail="Invalid token")
        return username
    except JWTError as exc:
        logger.warning("JWT decode error: %s", exc)
        raise HTTPException(status_code=401, detail="Invalid token") from exc


async def calculate_cart(items: List[CartItem]) -> CartSummary:
    normalized_items: List[Dict[str, Any]] = []
    subtotal = 0.0

    for cart_item in items:
        product = await db.products.find_one({"id": cart_item.product_id}, {"_id": 0})
        if not product:
            raise HTTPException(status_code=404, detail=f"Product '{cart_item.product_id}' not found")

        unit_price = float(product["price"])
        line_total = round(unit_price * cart_item.quantity, 2)
        subtotal += line_total
        options = dict(cart_item.selected_options or {})
        custom_text = (options.get("custom_text") or "").strip()
        if custom_text:
            max_chars = int(product.get("max_chars") or 120)
            if len(custom_text) > max_chars:
                raise HTTPException(
                    status_code=422,
                    detail=f"O texto personalizado excede o limite de {max_chars} caracteres.",
                )
            options["custom_text"] = custom_text
        if options.get("notes"):
            options["notes"] = str(options["notes"]).strip()[:500]

        normalized_items.append(
            {
                "product_id": product["id"],
                "title_pt": product.get("title_pt"),
                "title_en": product.get("title_en"),
                "quantity": cart_item.quantity,
                "unit_price": unit_price,
                "line_total": line_total,
                "selected_options": options,
            }
        )

    return CartSummary(items=normalized_items, subtotal=round(subtotal, 2))


# ===========================================
# ADMIN LOGIN / VERIFY
# ===========================================

@api_router.post("/admin/login", response_model=Token)
async def admin_login(login_req: LoginRequest, request: Request):
    if not ADMIN_USERNAME or not ADMIN_PASSWORD_HASH:
        raise HTTPException(status_code=500, detail="Admin not configured")

    # Tiny in-memory rate limit so a leaked admin URL can't be brute forced.
    # 5 failed attempts in 60s per IP → 429 with Retry-After. Successful logins
    # do NOT reset the counter (only natural decay) — keeps the cost cheap.
    client_ip = (request.client.host if request.client else "unknown") or "unknown"
    now = _time_mod.monotonic()
    bucket = _LOGIN_FAIL_BUCKETS.get(client_ip)
    if bucket is None:
        bucket = deque()
        _LOGIN_FAIL_BUCKETS[client_ip] = bucket
    while bucket and (now - bucket[0]) > _LOGIN_FAIL_WINDOW_SECONDS:
        bucket.popleft()
    if len(bucket) >= _LOGIN_FAIL_LIMIT:
        retry_after = int(_LOGIN_FAIL_WINDOW_SECONDS - (now - bucket[0])) + 1
        raise HTTPException(
            status_code=429,
            detail="Too many failed login attempts. Try again later.",
            headers={"Retry-After": str(max(retry_after, 1))},
        )

    if login_req.username != ADMIN_USERNAME:
        bucket.append(now)
        raise HTTPException(status_code=401, detail="Invalid credentials")

    if not verify_password(login_req.password, ADMIN_PASSWORD_HASH):
        bucket.append(now)
        raise HTTPException(status_code=401, detail="Invalid credentials")

    token = create_access_token({"sub": login_req.username})
    return {"access_token": token, "token_type": "bearer"}


@api_router.get("/admin/verify")
async def verify_admin(_: str = Depends(get_current_admin)):
    return {
        "authenticated": True,
        "username": ADMIN_USERNAME,
        "token_expires_in_minutes": ACCESS_TOKEN_EXPIRE_MINUTES,
    }


# ===========================================
# PRODUCTS
# ===========================================





def with_public_product_id(product: Dict[str, Any]) -> Dict[str, Any]:
    normalized = dict(product)
    if not normalized.get("id") and normalized.get("_id") is not None:
        normalized["id"] = str(normalized.get("_id"))
    normalized.pop("_id", None)
    return normalized
def normalize_filter_value(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = str(value).strip()
    if not cleaned:
        return None
    if cleaned.lower() in {"all", "all products", "all-products", "all_products", "todos", "todas", "*", "null", "undefined", "none"}:
        return None
    return cleaned

async def _query_products(
    category: Optional[str] = None,
    subcategory: Optional[str] = None,
    search: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    is_bundle: Optional[bool] = None,
    limit: int = 2000,
    skip: int = 0,
):
    query: Dict[str, Any] = {}
    normalized_category = normalize_filter_value(category)
    normalized_subcategory = normalize_filter_value(subcategory)

    if is_bundle is not None:
        query["is_bundle"] = is_bundle
    if min_price is not None or max_price is not None:
        query["price"] = {}
        if min_price is not None:
            query["price"]["$gte"] = min_price
        if max_price is not None:
            query["price"]["$lte"] = max_price

    # Push filters down to Mongo so we don't scan + iterate in Python.
    if normalized_category:
        query["category"] = {"$regex": f"^{re.escape(normalized_category)}$", "$options": "i"}
    if normalized_subcategory:
        query["subcategory"] = {"$regex": f"^{re.escape(normalized_subcategory)}$", "$options": "i"}
    if search:
        term = re.escape(search.strip())
        if term:
            query["$or"] = [
                {"title_pt": {"$regex": term, "$options": "i"}},
                {"title_en": {"$regex": term, "$options": "i"}},
                {"description_pt": {"$regex": term, "$options": "i"}},
                {"description_en": {"$regex": term, "$options": "i"}},
            ]

    cursor = db.products.find(query)
    if skip:
        cursor = cursor.skip(skip)
    products = await cursor.to_list(limit)

    if not products and (normalized_category or normalized_subcategory):
        logger.warning(
            "Products filters returned zero results (category=%s subcategory=%s). Falling back to unfiltered list.",
            normalized_category,
            normalized_subcategory,
        )
        fallback_query: Dict[str, Any] = {}
        if is_bundle is not None:
            fallback_query["is_bundle"] = is_bundle
        if "price" in query:
            fallback_query["price"] = query["price"]
        if search:
            fallback_query["$or"] = query.get("$or", [])
        fb_cursor = db.products.find(fallback_query)
        if skip:
            fb_cursor = fb_cursor.skip(skip)
        products = await fb_cursor.to_list(limit)

    products = [with_public_product_id(p) for p in products]
    return sanitize_for_response(products)


@api_router.get("/products")
async def get_products(
    category: Optional[str] = Query(default=None),
    categoria: Optional[str] = Query(default=None),
    subcategory: Optional[str] = Query(default=None),
    subcategoria: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    min_price: Optional[float] = Query(default=None, ge=0),
    minPrice: Optional[float] = Query(default=None, ge=0),
    max_price: Optional[float] = Query(default=None, ge=0),
    maxPrice: Optional[float] = Query(default=None, ge=0),
    is_bundle: Optional[bool] = Query(default=None),
    bundle: Optional[bool] = Query(default=None),
    limit: int = Query(default=2000, ge=1, le=2000),
    skip: int = Query(default=0, ge=0),
):
    return await _query_products(
        category=category or categoria,
        subcategory=subcategory or subcategoria,
        search=search or q,
        min_price=min_price if min_price is not None else minPrice,
        max_price=max_price if max_price is not None else maxPrice,
        is_bundle=is_bundle if is_bundle is not None else bundle,
        limit=limit,
        skip=skip,
    )


@api_router.get("/products/filter")
async def get_products_filtered(
    category: Optional[str] = Query(default=None),
    categoria: Optional[str] = Query(default=None),
    subcategory: Optional[str] = Query(default=None),
    subcategoria: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    min_price: Optional[float] = Query(default=None, ge=0),
    minPrice: Optional[float] = Query(default=None, ge=0),
    max_price: Optional[float] = Query(default=None, ge=0),
    maxPrice: Optional[float] = Query(default=None, ge=0),
    is_bundle: Optional[bool] = Query(default=None),
    bundle: Optional[bool] = Query(default=None),
    limit: int = Query(default=2000, ge=1, le=2000),
    skip: int = Query(default=0, ge=0),
):
    return await _query_products(
        category=category or categoria,
        subcategory=subcategory or subcategoria,
        search=search or q,
        min_price=min_price if min_price is not None else minPrice,
        max_price=max_price if max_price is not None else maxPrice,
        is_bundle=is_bundle if is_bundle is not None else bundle,
        limit=limit,
        skip=skip,
    )


async def parse_request_payload(request: Request) -> Dict[str, Any]:
    content_type = (request.headers.get("content-type") or "").lower()
    payload: Dict[str, Any] = {}

    if "application/json" in content_type:
        data = await request.json()
        if isinstance(data, dict):
            payload = data
    elif "multipart/form-data" in content_type or "application/x-www-form-urlencoded" in content_type:
        form_data = await request.form()
        payload = dict(form_data)
    else:
        try:
            data = await request.json()
            if isinstance(data, dict):
                payload = data
        except Exception:
            payload = {}

    if "product" in payload and isinstance(payload["product"], dict):
        payload = payload["product"]
    elif "product" in payload and isinstance(payload["product"], str):
        try:
            decoded = json.loads(payload["product"])
            if isinstance(decoded, dict):
                payload = decoded
        except Exception:
            pass
    return payload


def normalize_product_payload(payload: Dict[str, Any]) -> Dict[str, Any]:
    normalized = dict(payload)

    # Common alias mapping used by some backoffice forms.
    if not normalized.get("title_pt"):
        normalized["title_pt"] = normalized.get("title") or normalized.get("name")
    if not normalized.get("title_en"):
        normalized["title_en"] = normalized.get("title") or normalized.get("name") or normalized.get("title_pt")
    if not normalized.get("description_pt"):
        normalized["description_pt"] = normalized.get("description")
    if not normalized.get("description_en"):
        normalized["description_en"] = normalized.get("description") or normalized.get("description_pt")
    if not normalized.get("category"):
        normalized["category"] = normalized.get("type") or normalized.get("collection")
    if not normalized.get("subcategory"):
        normalized["subcategory"] = normalized.get("subCategory") or normalized.get("sub_category")

    if "image" in normalized and "images" not in normalized:
        normalized["images"] = [normalized["image"]]
    if "imageUrl" in normalized and "images" not in normalized:
        normalized["images"] = [normalized["imageUrl"]]
    for image_field in ("image", "imageUrl"):
        field_value = normalized.get(image_field)
        if hasattr(field_value, "filename") and getattr(field_value, "filename", None):
            normalized[image_field] = f"/uploads/{field_value.filename}"

    for list_field in ("images", "bundle_items"):
        value = normalized.get(list_field)
        if hasattr(value, "filename") and getattr(value, "filename", None):
            normalized[list_field] = [f"/uploads/{value.filename}"]
            continue
        if isinstance(value, str):
            try:
                parsed = json.loads(value)
                if isinstance(parsed, list):
                    normalized[list_field] = parsed
                    continue
            except Exception:
                pass
            normalized[list_field] = [item.strip() for item in value.split(",") if item.strip()]

    variants = normalized.get("variants")
    if isinstance(variants, str):
        try:
            parsed = json.loads(variants)
            if isinstance(parsed, dict):
                normalized["variants"] = parsed
        except Exception:
            normalized["variants"] = {}

    price_value = normalized.get("price")
    if price_value in ("", None) and isinstance(normalized.get("price_cents"), (str, int, float)):
        try:
            normalized["price"] = float(normalized["price_cents"]) / 100
        except Exception:
            pass
    if isinstance(price_value, str):
        try:
            normalized["price"] = float(price_value.replace(",", "."))
        except Exception:
            pass

    original_price_value = normalized.get("original_price")
    if isinstance(original_price_value, str):
        try:
            normalized["original_price"] = float(original_price_value.replace(",", "."))
        except Exception:
            pass

    is_bundle_value = normalized.get("is_bundle")
    if isinstance(is_bundle_value, str):
        normalized["is_bundle"] = is_bundle_value.strip().lower() in {"true", "1", "yes", "on"}

    # Convert empty strings to None for optional fields.
    for key, value in list(normalized.items()):
        if isinstance(value, str) and not value.strip():
            normalized[key] = None

    return normalized


def sanitize_for_mongo(value: Any) -> Any:
    if isinstance(value, dict):
        safe_dict: Dict[str, Any] = {}
        for k, v in value.items():
            safe_key = str(k).replace(".", "_").replace("$", "_")
            safe_dict[safe_key] = sanitize_for_mongo(v)
        return safe_dict
    if isinstance(value, list):
        return [sanitize_for_mongo(v) for v in value]
    if hasattr(value, "filename") and getattr(value, "filename", None):
        return f"/uploads/{value.filename}"
    if value.__class__.__name__ == "ObjectId":
        return str(value)
    return value


def filter_product_document(document: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in document.items() if k in PRODUCT_ALLOWED_FIELDS}


def validate_product_subcategory(payload: ProductIn) -> None:
    if _normalize_category_key(payload.category) not in {"tshirts", "t-shirts"}:
        return

    if not payload.subcategory:
        raise HTTPException(
            status_code=422,
            detail=[{"field": "subcategory", "message": "Subcategory is required for t-shirts"}],
        )

    normalized_subcategory = payload.subcategory.strip().lower()
    if normalized_subcategory not in TSHIRT_SUBCATEGORIES_NORMALIZED:
        allowed = ", ".join(TSHIRT_SUBCATEGORY_OPTIONS)
        raise HTTPException(
            status_code=422,
            detail=[{"field": "subcategory", "message": f"Invalid subcategory. Allowed values: {allowed}"}],
        )


def validate_required_product_fields(payload: ProductIn) -> None:
    missing = []
    if not payload.title_pt:
        missing.append("title_pt")
    if not payload.title_en:
        missing.append("title_en")
    if not payload.description_pt:
        missing.append("description_pt")
    if not payload.description_en:
        missing.append("description_en")
    if not payload.category:
        missing.append("category")
    if payload.price is None:
        missing.append("price")

    if missing:
        raise HTTPException(
            status_code=422,
            detail=[{"field": field, "message": "Field is required"} for field in missing],
        )




def parse_object_id(value: Any) -> Optional[ObjectId]:
    try:
        return ObjectId(str(value))
    except (InvalidId, TypeError):
        return None


def normalize_order_items(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    normalized_items: List[Dict[str, Any]] = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise HTTPException(status_code=422, detail=f"Invalid items[{index}] payload")

        product_id = item.get("product_id")
        if not product_id:
            raise HTTPException(status_code=422, detail=f"Missing items[{index}].product_id")

        normalized_item = dict(item)
        normalized_item["product_id"] = str(product_id)
        product_ref = parse_object_id(product_id)
        if product_ref is not None:
            normalized_item["product_ref"] = product_ref
        normalized_items.append(normalized_item)

    return normalized_items


def build_order_response(order_doc: Dict[str, Any]) -> Dict[str, Any]:
    response = dict(order_doc)
    response.pop("_id", None)
    for item in response.get("items", []):
        if isinstance(item, dict):
            item.pop("product_ref", None)
    return sanitize_for_response(response)
def sanitize_for_response(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: sanitize_for_response(v) for k, v in value.items()}
    if isinstance(value, list):
        return [sanitize_for_response(v) for v in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, (datetime,)):
        return value.isoformat()
    if value.__class__.__name__ == "ObjectId":
        return str(value)
    return value


def normalize_product_for_response(product: Dict[str, Any]) -> Dict[str, Any]:
    normalized = dict(product)
    normalized["variants"] = _normalize_variants(normalized.get("category"), normalized.get("variants"))
    return normalized


@api_router.get("/products/{product_id}")
async def get_product(product_id: str):
    product = await db.products.find_one({"id": product_id})
    if not product:
        try:
            product = await db.products.find_one({"_id": ObjectId(product_id)})
        except (InvalidId, TypeError):
            product = None
    if not product:
        raise HTTPException(status_code=404, detail="Not found")
    return sanitize_for_response(with_public_product_id(product))


@api_router.post("/admin/products")
async def create_product(request: Request, _: str = Depends(get_current_admin)):
    raw_payload = normalize_product_payload(await parse_request_payload(request))
    try:
        payload = ProductIn(**raw_payload)
    except ValidationError as exc:
        logger.warning("Create product payload validation error: %s", exc)
        raise HTTPException(status_code=422, detail=exc.errors())
    validate_required_product_fields(payload)
    validate_product_subcategory(payload)
    title_source = payload.title_pt or payload.title_en or ""
    product_id = payload.id or slugify(title_source)
    if not product_id:
        product_id = f"product-{uuid.uuid4().hex[:8]}"

    exists = await db.products.find_one({"id": product_id}, {"_id": 1})
    if exists:
        product_id = f"{product_id}-{uuid.uuid4().hex[:4]}"

    document = sanitize_for_mongo(filter_product_document(payload.model_dump(exclude_none=True)))
    document["id"] = product_id
    document["created_at"] = now_iso()
    document["updated_at"] = now_iso()

    try:
        await db.products.insert_one(document)
        return sanitize_for_response(document)
    except Exception as exc:
        logger.exception("Create product database error: %s", exc)
        raise HTTPException(status_code=400, detail=f"Create product failed: {exc}")




@api_router.get("/admin/products/options")
async def get_admin_product_options(_: str = Depends(get_current_admin)):
    return {
        "subcategory_by_category": {
            "t-shirts": TSHIRT_SUBCATEGORY_OPTIONS,
        }
    }

@api_router.get("/admin/products")
async def list_admin_products(_: str = Depends(get_current_admin)):
    products = await db.products.find({}, {"_id": 0}).sort("updated_at", -1).to_list(2000)
    return sanitize_for_response([normalize_product_for_response(p) for p in products])


@api_router.put("/admin/products/{product_id}", response_model=ProductOut)
async def update_product(product_id: str, request: Request, _: str = Depends(get_current_admin)):
    raw_payload = normalize_product_payload(await parse_request_payload(request))
    try:
        payload = ProductIn(**raw_payload)
    except ValidationError as exc:
        logger.warning("Update product payload validation error: %s", exc)
        raise HTTPException(status_code=422, detail=exc.errors())
    validate_required_product_fields(payload)
    validate_product_subcategory(payload)
    existing = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")

    update_doc = sanitize_for_mongo(filter_product_document(payload.model_dump(exclude_none=True)))
    update_doc["id"] = product_id
    update_doc["created_at"] = existing.get("created_at", now_iso())
    update_doc["updated_at"] = now_iso()

    try:
        await db.products.update_one({"id": product_id}, {"$set": update_doc})
        return ProductOut(**update_doc)
    except Exception as exc:
        logger.exception("Update product database error: %s", exc)
        raise HTTPException(status_code=400, detail=f"Update product failed: {exc}")


@api_router.delete("/admin/products/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_product(product_id: str, _: str = Depends(get_current_admin)):
    result = await db.products.delete_one({"id": product_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")


@api_router.post("/products")
async def create_product_legacy(request: Request, admin: str = Depends(get_current_admin)):
    created = await create_product(request, admin)
    if isinstance(created, ProductOut):
        return created.model_dump()
    return created


@api_router.put("/products/{product_id}", response_model=ProductOut)
async def update_product_legacy(product_id: str, request: Request, _: str = Depends(get_current_admin)):
    return await update_product(product_id, request, _)


@api_router.delete("/products/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_product_legacy(product_id: str, _: str = Depends(get_current_admin)):
    await delete_product(product_id, _)


@api_router.patch("/admin/products/{product_id}", response_model=ProductOut)
async def patch_product(product_id: str, request: Request, _: str = Depends(get_current_admin)):
    raw_payload = normalize_product_payload(await parse_request_payload(request))
    try:
        payload = ProductIn(**raw_payload)
    except ValidationError as exc:
        logger.warning("Patch product payload validation error: %s", exc)
        raise HTTPException(status_code=422, detail=exc.errors())
    validate_product_subcategory(payload)
    existing = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")

    effective_category = payload.category or existing.get("category")
    effective_variants = payload.variants if payload.variants is not None else existing.get("variants")
    payload = payload.model_copy(update={
        "category": effective_category,
        "variants": _normalize_variants(effective_category, effective_variants),
    })

    validate_product_subcategory(payload)
    validate_product_variants(payload)

    patch_data = sanitize_for_mongo(filter_product_document(payload.model_dump(exclude_none=True)))
    if not patch_data:
        return ProductOut(**existing)
    patch_data["updated_at"] = now_iso()
    try:
        await db.products.update_one({"id": product_id}, {"$set": patch_data})
        updated = {**existing, **patch_data}
        return ProductOut(**updated)
    except Exception as exc:
        logger.exception("Patch product database error: %s", exc)
        raise HTTPException(status_code=400, detail=f"Patch product failed: {exc}")


@api_router.patch("/products/{product_id}", response_model=ProductOut)
async def patch_product_legacy(product_id: str, request: Request, _: str = Depends(get_current_admin)):
    return await patch_product(product_id, request, _)


# ===========================================
# CART / CHECKOUT
# ===========================================

@api_router.post("/cart/summary", response_model=CartSummary)
async def cart_summary(items: List[CartItem]):
    return await calculate_cart(items)


@api_router.post("/checkout/session", response_model=CheckoutResponse)
async def create_checkout_session(request: Request):
    raw_payload = await parse_request_payload(request)
    if "items" not in raw_payload and isinstance(raw_payload.get("cartItems"), list):
        raw_payload["items"] = raw_payload["cartItems"]
    if "items" not in raw_payload and raw_payload.get("order_id"):
        existing_order = await db.orders.find_one({"id": raw_payload["order_id"]}, {"_id": 0})
        if existing_order and isinstance(existing_order.get("items"), list):
            mapped_items = []
            for item in existing_order["items"]:
                product_id = item.get("product_id") or item.get("id")
                quantity = int(item.get("quantity", 1))
                if product_id:
                    mapped_items.append({"product_id": product_id, "quantity": max(quantity, 1), "selected_options": item.get("selected_options") or {}})
            raw_payload["items"] = mapped_items
            raw_payload.setdefault("customer_email", existing_order.get("customer_email") or (existing_order.get("customer") or {}).get("email"))
            raw_payload.setdefault("customer_name", existing_order.get("customer_name") or (existing_order.get("customer") or {}).get("name"))

    payload = CheckoutRequest(**raw_payload)
    cart = await calculate_cart(payload.items)
    submitted_shipping_address = normalize_shipping_address(
        payload.shipping_address
        or raw_payload.get("shippingAddress")
        or raw_payload.get("shipping_address")
        or raw_payload.get("address"),
        payload.customer_name,
        payload.phone or raw_payload.get("phone"),
    )
    shipping_config = build_checkout_shipping_config(
        payload.shipping_country
        or raw_payload.get("shippingCountry")
        or raw_payload.get("shipping_country")
        or raw_payload.get("country")
        or (submitted_shipping_address or {}).get("country"),
        cart.subtotal,
    )
    if submitted_shipping_address:
        submitted_shipping_address.setdefault("country", shipping_config["shipping_country"])
    order_id = raw_payload.get("order_id") or f"order_{uuid.uuid4().hex[:14]}"
    existing_order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    order_number = (existing_order or {}).get("order_number") or await generate_order_number()
    frontend_url = os.environ.get("FRONTEND_URL", "https://weloveloveletters.netlify.app")
    origin_url = raw_payload.get("origin_url") or frontend_url
    success_url = payload.success_url or f"{origin_url.rstrip('/')}/success?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = payload.cancel_url or f"{origin_url.rstrip('/')}/checkout"
    now = now_iso()

    # Phone resolved from every plausible source the frontend may send.
    customer_phone = (
        payload.phone
        or raw_payload.get("phone")
        or (raw_payload.get("customer") or {}).get("phone")
        or (submitted_shipping_address or {}).get("phone")
        or raw_payload.get("phoneNumber")
    )

    order_doc = {
        "id": order_id,
        "order_number": order_number,
        "status": "pending",
        "items": cart.items,
        "subtotal": cart.subtotal,
        "shipping_total": shipping_config["shipping_total"],
        "total": round(cart.subtotal + shipping_config["shipping_total"], 2),
        "currency": cart.currency,
        "customer_email": str(payload.customer_email) if payload.customer_email else None,
        "customer_name": payload.customer_name,
        "customer": {
            "email": str(payload.customer_email) if payload.customer_email else None,
            "name": payload.customer_name,
            "phone": customer_phone,
            "shipping_address": submitted_shipping_address,
        },
        "shipping_address": submitted_shipping_address,
        "shipping_country": shipping_config["shipping_country"],
        "shipping_method": shipping_config["shipping_method"],
        "shipping_note": shipping_config["shipping_note"],
        "unread": True,
        "created_at": (existing_order or {}).get("created_at", now),
        "updated_at": now,
    }

    if stripe.api_key:
        stripe_customer_id = await create_stripe_customer_for_checkout(
            payload, submitted_shipping_address, phone_override=customer_phone,
        )
        customer_kwargs = {"customer": stripe_customer_id} if stripe_customer_id else {}
        if not stripe_customer_id and payload.customer_email:
            customer_kwargs["customer_email"] = payload.customer_email
        try:
            session = stripe.checkout.Session.create(
                mode="payment",
                line_items=[
                    {
                        "price_data": {
                            "currency": "eur",
                            "product_data": {
                                "name": item.get("title_en") or item.get("title_pt") or item["product_id"],
                            },
                            "unit_amount": int(round(float(item["unit_price"]) * 100)),
                        },
                        "quantity": item["quantity"],
                    }
                    for item in cart.items
                ],
                success_url=success_url,
                cancel_url=cancel_url,
                **customer_kwargs,
                metadata={"order_id": order_id, "order_number": order_number},
                shipping_address_collection={"allowed_countries": shipping_config["allowed_countries"]},
                shipping_options=shipping_config["shipping_options"],
                custom_text={"shipping_address": {"message": shipping_config["shipping_note"]}},
                phone_number_collection={"enabled": True},
            )
        except Exception as exc:
            logger.exception("Stripe checkout creation failed: %s", exc)
            raise HTTPException(
                status_code=400,
                detail="Stripe checkout session could not be created. Validate Stripe keys and URLs.",
            ) from exc

        order_doc["stripe_session_id"] = session.id
        await db.orders.update_one({"id": order_id}, {"$set": order_doc}, upsert=True)

        return CheckoutResponse(
            checkout_session_id=session.id,
            checkout_url=session.url,
            url=session.url,
            payment_provider="stripe",
            order_id=order_id,
            order_number=order_number,
            payment_configured=True,
        )

    mock_session_id = f"mock_session_{uuid.uuid4().hex[:10]}"
    order_doc["stripe_session_id"] = mock_session_id
    order_doc["status"] = "awaiting_stripe_config"
    await db.orders.update_one({"id": order_id}, {"$set": order_doc}, upsert=True)

    return CheckoutResponse(
        checkout_session_id=mock_session_id,
        checkout_url=None,
        url=f"{origin_url.rstrip('/')}/success?session_id={mock_session_id}",
        payment_provider="stripe",
        order_id=order_id,
        order_number=order_number,
        payment_configured=False,
    )


@api_router.post("/create-checkout-session", response_model=CheckoutResponse)
async def create_checkout_session_legacy(request: Request):
    return await create_checkout_session(request)


@api_router.get("/checkout/status/{session_id}")
async def get_checkout_status(session_id: str):
    order = await db.orders.find_one({"stripe_session_id": session_id}, {"_id": 0})
    if not stripe.api_key:
        return {
            "session_id": session_id,
            "status": (order or {}).get("status", "awaiting_stripe_config"),
            "payment_status": "unpaid",
            "paid": False,
            "configured": False,
            "order_id": (order or {}).get("id"),
            "order_number": (order or {}).get("order_number"),
            "order": sanitize_for_response(order) if order else None,
        }

    # Short-circuit: if our local DB already has the order in a terminal paid
    # state AND we already sent the confirmation email, there is no value in
    # hitting Stripe again. This avoids a Stripe round-trip per /success poll
    # and protects us from sporadic Stripe API failures on archived sessions.
    if order and order.get("status") in {"paid", "processing", "shipped", "delivered"} \
            and order.get("confirmation_email_sent_at"):
        return {
            "session_id": session_id,
            "status": "complete",
            "payment_status": "paid",
            "paid": True,
            "configured": True,
            "order_id": order.get("id"),
            "order_number": order.get("order_number"),
            "order": sanitize_for_response(order),
            "confirmation_email_sent_at": order.get("confirmation_email_sent_at"),
            "source": "local_db_short_circuit",
        }

    # Best-effort: retrieve from Stripe. If session is archived/expired/unknown,
    # fall back to local DB data instead of returning 500 / 404.
    session = None
    stripe_error: Optional[str] = None
    try:
        session = stripe.checkout.Session.retrieve(session_id, expand=["line_items"])
    except Exception as exc:
        stripe_error = str(exc)
        logger.warning("Stripe checkout retrieve failed for %s: %s", session_id, exc)

    if session is None:
        # No Stripe data available — rely on local order if we have it.
        if not order:
            return {
                "session_id": session_id,
                "status": "unknown",
                "payment_status": "unknown",
                "paid": False,
                "configured": True,
                "order_id": None,
                "order_number": None,
                "order": None,
                "stripe_error": stripe_error,
            }
        order_status = order.get("status")
        local_paid = order_status in {"paid", "processing", "shipped", "delivered"}
        return {
            "session_id": session_id,
            "status": "complete" if local_paid else (order_status or "unknown"),
            "payment_status": "paid" if local_paid else "unknown",
            "paid": local_paid,
            "configured": True,
            "order_id": order.get("id"),
            "order_number": order.get("order_number"),
            "order": sanitize_for_response(order),
            "confirmation_email_sent_at": order.get("confirmation_email_sent_at"),
            "stripe_error": stripe_error,
            "source": "local_db_fallback",
        }

    session_status = getattr(session, "status", None)
    payment_status = getattr(session, "payment_status", None)
    if payment_status == "paid":
        try:
            order = await fulfill_paid_checkout_session(session_id, session)
        except Exception as exc:
            logger.exception("fulfill_paid_checkout_session failed for %s: %s", session_id, exc)
            order = await db.orders.find_one({"stripe_session_id": session_id}, {"_id": 0})

    return {
        "session_id": getattr(session, "id", session_id),
        "status": session_status,
        "payment_status": payment_status,
        "paid": payment_status == "paid",
        "configured": True,
        "order_id": (order or {}).get("id"),
        "order_number": (order or {}).get("order_number"),
        "order": sanitize_for_response(order) if order else None,
        "confirmation_email_sent_at": (order or {}).get("confirmation_email_sent_at"),
    }


@api_router.get("/orders/by-session/{session_id}")
async def get_order_by_session(session_id: str):
    """Convenience endpoint for the success page: looks up an order by Stripe session id
    and forces fulfillment if the session is paid but webhook hasn't fired yet."""
    order = await db.orders.find_one({"stripe_session_id": session_id}, {"_id": 0})
    if stripe.api_key:
        try:
            session = stripe.checkout.Session.retrieve(session_id, expand=["line_items"])
            if getattr(session, "payment_status", None) == "paid":
                order = await fulfill_paid_checkout_session(session_id, session) or order
        except Exception as exc:
            logger.warning("get_order_by_session: stripe retrieve failed for %s: %s", session_id, exc)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found for this checkout session")
    return sanitize_for_response(order)


async def fulfill_paid_checkout_session(session_id: str, session_obj: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    session_data: Dict[str, Any]
    if session_obj is None:
        session = stripe.checkout.Session.retrieve(session_id, expand=["line_items"])
        session_data = _stripe_to_dict(session)
    else:
        session_data = _stripe_to_dict(session_obj)
        if not session_data.get("line_items"):
            try:
                session = stripe.checkout.Session.retrieve(session_id, expand=["line_items"])
                session_data = _stripe_to_dict(session)
            except Exception as exc:
                logger.warning("Could not expand Stripe line items for %s: %s", session_id, exc)

    metadata = session_data.get("metadata") or {}
    order_id = metadata.get("order_id")
    existing_order = await db.orders.find_one({"id": order_id}, {"_id": 0}) if order_id else None
    if not order_id:
        order_id = f"order_{uuid.uuid4().hex[:14]}"
    order_number = (existing_order or {}).get("order_number") or metadata.get("order_number") or await generate_order_number()
    line_items = line_items_from_stripe(session_data.get("line_items") or {})
    customer = customer_from_stripe_session(session_data)
    customer_email = customer.get("email") or (existing_order or {}).get("customer_email")
    total = round(float(session_data.get("amount_total") or 0) / 100, 2)
    subtotal = round(float(session_data.get("amount_subtotal") or session_data.get("amount_total") or 0) / 100, 2)
    shipping_address = customer.get("shipping_address") or (existing_order or {}).get("shipping_address")
    now = now_iso()

    patch = {
        "id": order_id,
        "order_number": order_number,
        "status": "paid",
        "payment_status": session_data.get("payment_status"),
        "items": (existing_order or {}).get("items") or line_items,
        "subtotal": (existing_order or {}).get("subtotal", subtotal),
        "shipping_total": round(float(((session_data.get("total_details") or {}).get("amount_shipping") or 0)) / 100, 2),
        "total": (existing_order or {}).get("total", total) or total,
        "currency": (session_data.get("currency") or (existing_order or {}).get("currency") or "eur").lower(),
        "customer": {**((existing_order or {}).get("customer") or {}), **{k: v for k, v in customer.items() if v is not None}},
        "customer_email": customer_email,
        "customer_name": customer.get("name") or (existing_order or {}).get("customer_name"),
        "shipping_address": shipping_address,
        "shipping_country": normalize_shipping_country((shipping_address or {}).get("country")) if shipping_address else (existing_order or {}).get("shipping_country"),
        "shipping_method": (existing_order or {}).get("shipping_method") or "Envio Europa",
        "stripe_session_id": session_id,
        "stripe_payment_intent": session_data.get("payment_intent"),
        "unread": True,
        "created_at": (existing_order or {}).get("created_at", now),
        "updated_at": now,
    }
    await db.orders.update_one({"id": order_id}, {"$set": sanitize_for_mongo(patch)}, upsert=True)
    # Race-free email enqueueing: use a single atomic find_one_and_update with
    # a CAS filter (confirmation_email_queued_at must still be null). Whichever
    # concurrent caller wins becomes the one responsible for enqueueing the
    # confirmation + admin emails. The loser gets None back and skips.
    now = now_iso()
    locked = await db.orders.find_one_and_update(
        {
            "id": order_id,
            "$or": [
                {"confirmation_email_queued_at": {"$exists": False}},
                {"confirmation_email_queued_at": None},
            ],
        },
        {"$set": {
            "confirmation_email_queued_at": now,
            "admin_notification_queued_at": now,
        }},
        return_document=ReturnDocument.AFTER,
        projection={"_id": 0},
    )
    if locked is None:
        # Another caller already queued the emails. Bail out and re-read the
        # canonical doc for the response.
        logger.info(
            "fulfill_paid_checkout_session: another worker already queued emails "
            "for order_id=%s session_id=%s (CAS lost, skipping send).",
            order_id, session_id,
        )
        return await db.orders.find_one({"id": order_id}, {"_id": 0})

    updated = locked
    logger.info(
        "fulfill_paid_checkout_session CAS won session_id=%s order_id=%s order_number=%s "
        "customer_email=%s existing_status=%s",
        session_id, order_id, order_number, customer_email,
        (existing_order or {}).get("status"),
    )
    customer_ok = False
    admin_ok = False
    try:
        customer_ok = await notify_order_customer(
            updated,
            f"Confirmação da encomenda {order_number}",
            "Obrigada pela sua compra na Love Letters. Recebemos o pagamento da sua encomenda.",
            on_sent_field="confirmation_email_sent_at",
            template_key="order_confirmation_customer",
        )
    except Exception as exc:
        logger.exception("notify_order_customer crashed for order=%s: %s", order_id, exc)
        await record_outbox_failure(
            customer_email or "(unknown)",
            f"[CRASH] Confirmação da encomenda {order_number}",
            f"notify_order_customer crashed: {exc}",
            context={"kind": "order_customer_notification",
                     "order_id": order_id, "template_key": "order_confirmation_customer",
                     "stage": "fulfill_paid_checkout_session"},
        )
    if not customer_ok and customer_email:
        logger.warning("notify_order_customer returned False for order=%s email=%s — investigate.",
                       order_id, customer_email)

    try:
        admin_ok = await notify_admin_order(updated, f"Nova encomenda paga {order_number}")
    except Exception as exc:
        logger.exception("notify_admin_order crashed for order=%s: %s", order_id, exc)
        await record_outbox_failure(
            ORDERS_NOTIFY_EMAIL or CONTACT_EMAIL or "(unknown)",
            f"[CRASH] Nova encomenda paga {order_number}",
            f"notify_admin_order crashed: {exc}",
            context={"kind": "order_admin_notification",
                     "order_id": order_id,
                     "stage": "fulfill_paid_checkout_session"},
        )
    if not admin_ok:
        logger.warning("notify_admin_order returned False for order=%s — investigate.", order_id)

    logger.info(
        "fulfill_paid_checkout_session emails queued order_id=%s customer_ok=%s admin_ok=%s",
        order_id, customer_ok, admin_ok,
    )
    return updated


@api_router.post("/webhook/stripe")
@api_router.post("/webhooks/stripe")
async def stripe_webhook(request: Request, stripe_signature: Optional[str] = Header(default=None, alias="stripe-signature")):
    payload = await request.body()
    logger.info(
        "stripe_webhook hit: path=%s ip=%s body_size=%d has_signature=%s",
        request.url.path, request.client.host if request.client else "?",
        len(payload), bool(stripe_signature),
    )

    if not stripe.api_key or not STRIPE_WEBHOOK_SECRET:
        logger.warning("stripe_webhook called but stripe_key/webhook_secret not configured.")
        return {
            "received": False,
            "configured": False,
            "message": "Stripe webhook secret and API key are not configured yet.",
        }

    try:
        event = stripe.Webhook.construct_event(payload, stripe_signature, STRIPE_WEBHOOK_SECRET)
    except ValueError as exc:
        logger.warning("stripe_webhook invalid payload: %s", exc)
        raise HTTPException(status_code=400, detail="Invalid payload")
    except stripe.error.SignatureVerificationError as exc:
        logger.warning("stripe_webhook signature verification failed: %s", exc)
        raise HTTPException(status_code=400, detail="Invalid signature")

    event_type = event.get("type")
    event_id = event.get("id")
    logger.info("stripe_webhook event id=%s type=%s", event_id, event_type)

    try:
        if event_type == "checkout.session.completed":
            session_obj = event["data"]["object"]
            session_id = session_obj.get("id")
            logger.info("stripe_webhook -> fulfill_paid_checkout_session(%s)", session_id)
            await fulfill_paid_checkout_session(session_id, session_obj)
        elif event_type == "checkout.session.async_payment_succeeded":
            # Same handling as completed — Stripe fires this for async methods
            # (Multibanco, SEPA debit, etc.) and the user's session may have
            # already been redirected without payment_status==paid.
            session_obj = event["data"]["object"]
            session_id = session_obj.get("id")
            logger.info("stripe_webhook -> async_payment_succeeded fulfill(%s)", session_id)
            await fulfill_paid_checkout_session(session_id, session_obj)
        elif event_type == "checkout.session.expired":
            session_obj = event["data"]["object"]
            order_id = (session_obj.get("metadata") or {}).get("order_id")
            if order_id:
                await db.orders.update_one({"id": order_id}, {"$set": {"status": "expired", "updated_at": now_iso(), "unread": True}})
        elif event_type == "payment_intent.payment_failed":
            intent = event["data"]["object"]
            await db.orders.update_one(
                {"stripe_payment_intent": intent.get("id")},
                {"$set": {"status": "payment_failed", "updated_at": now_iso(), "unread": True}},
            )
        else:
            logger.debug("stripe_webhook event type ignored: %s", event_type)
    except Exception as exc:
        # We never want to swallow webhook errors silently — log + persist a
        # failure marker so the author sees it in the backoffice outbox.
        logger.exception("stripe_webhook handler crashed for event %s (%s): %s",
                         event_id, event_type, exc)
        try:
            await record_outbox_failure(
                ORDERS_NOTIFY_EMAIL or CONTACT_EMAIL or "(unknown)",
                f"[CRASH] Stripe webhook {event_type}",
                f"event_id={event_id}: {exc}",
                context={"kind": "stripe_webhook_crash", "event_type": event_type, "event_id": event_id},
            )
        except Exception:
            pass
        # Return 500 so Stripe retries.
        raise

    return {"received": True, "configured": True, "event_type": event_type, "event_id": event_id}


@api_router.get("/orders/{order_id}")
async def get_order(
    order_id: str,
    token: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
):
    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    is_admin = False
    if authorization and authorization.lower().startswith("bearer "):
        try:
            payload = jwt.decode(authorization.split(" ", 1)[1], SECRET_KEY, algorithms=[ALGORITHM])
            is_admin = payload.get("sub") == ADMIN_USERNAME
        except JWTError:
            is_admin = False

    stored_token = order.get("proof_token") or ""
    token_ok = bool(token and stored_token and secrets.compare_digest(token, stored_token))
    if not is_admin and not token_ok:
        raise HTTPException(status_code=403, detail="Access denied")

    safe_order = dict(order)
    if not is_admin:
        safe_order.pop("proof_token", None)
    return sanitize_for_response(safe_order)


@api_router.post("/orders")
async def create_order(request: Request, _: str = Depends(get_current_admin)):
    raw_payload = await parse_request_payload(request)
    payload = CreateOrderRequest(**raw_payload)

    order_id = f"order_{uuid.uuid4().hex[:14]}"
    order_number = await generate_order_number()
    now = now_iso()
    total = payload.total
    if total is None and payload.items:
        total = round(sum(float(item.get("line_total") or item.get("total") or 0) for item in payload.items), 2)
    customer = payload.customer or {}
    if payload.customer_email:
        customer["email"] = str(payload.customer_email)
    if payload.customer_name:
        customer["name"] = payload.customer_name
    if payload.shipping_address:
        customer["shipping_address"] = payload.shipping_address
    order_doc = {
        "id": order_id,
        "order_number": order_number,
        "status": "created",
        "items": payload.items,
        "customer": customer,
        "customer_email": str(payload.customer_email) if payload.customer_email else customer.get("email"),
        "customer_name": payload.customer_name or customer.get("name"),
        "shipping_address": payload.shipping_address,
        "subtotal": total,
        "shipping_total": 0.0,
        "total": total,
        "currency": payload.currency,
        "unread": True,
        "created_at": now,
        "updated_at": now,
    }
    await db.orders.insert_one(sanitize_for_mongo(order_doc))
    await notify_admin_order(order_doc, f"Nova encomenda {order_number}")
    return sanitize_for_response(order_doc)


@api_router.get("/admin/orders")
async def admin_orders(include_archived: bool = Query(default=False), _: str = Depends(get_current_admin)):
    query = {} if include_archived else {"archived": {"$ne": True}}
    orders = await db.orders.find(query, {"_id": 0}).sort("created_at", -1).to_list(2000)
    return sanitize_for_response(orders)


@api_router.patch("/admin/orders/{order_id}")
async def update_admin_order(order_id: str, payload: OrderUpdateRequest, _: str = Depends(get_current_admin)):
    existing = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    patch: Dict[str, Any] = {"updated_at": now_iso()}
    status_changed = False
    tracking_changed = False

    if payload.status is not None:
        normalized_status = payload.status.strip().lower()
        if normalized_status not in ALLOWED_ORDER_STATUSES:
            allowed = ", ".join(sorted(ALLOWED_ORDER_STATUSES))
            raise HTTPException(status_code=422, detail=f"Invalid order status. Allowed values: {allowed}")
        patch["status"] = normalized_status
        status_changed = normalized_status != existing.get("status")

    if payload.tracking_number is not None:
        patch["tracking_number"] = payload.tracking_number.strip() or None
        tracking_changed = patch["tracking_number"] != existing.get("tracking_number")
    if payload.tracking_url is not None:
        patch["tracking_url"] = payload.tracking_url.strip() or None
        tracking_changed = tracking_changed or patch["tracking_url"] != existing.get("tracking_url")

    if payload.archived is not None:
        patch["archived"] = payload.archived
        if payload.archived:
            patch["unread"] = False

    if payload.mark_read is not None:
        patch["unread"] = not payload.mark_read
    elif status_changed or tracking_changed:
        patch["unread"] = False

    await db.orders.update_one({"id": order_id}, {"$set": sanitize_for_mongo(patch)})
    updated = await db.orders.find_one({"id": order_id}, {"_id": 0})

    if payload.notify_customer and (status_changed or tracking_changed):
        subject = f"Atualização da encomenda {updated.get('order_number') or updated.get('id')}"
        intro = "A sua encomenda foi atualizada."
        asyncio.create_task(send_and_record_order_update(order_id, updated, subject, intro))
        await db.orders.update_one({"id": order_id}, {"$set": {"last_customer_notification_queued_at": now_iso()}})
        updated = await db.orders.find_one({"id": order_id}, {"_id": 0})

    return sanitize_for_response(updated)


@api_router.patch("/admin/orders/{order_id}/status")
async def update_admin_order_status(order_id: str, payload: OrderUpdateRequest, _: str = Depends(get_current_admin)):
    return await update_admin_order(order_id, payload, _)


@api_router.post("/admin/orders/{order_id}/mark-read")
async def mark_order_read(order_id: str, _: str = Depends(get_current_admin)):
    result = await db.orders.update_one({"id": order_id}, {"$set": {"unread": False, "updated_at": now_iso()}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Order not found")
    return {"success": True}


@api_router.post("/admin/orders/{order_id}/archive")
async def archive_order(order_id: str, _: str = Depends(get_current_admin)):
    result = await db.orders.update_one({"id": order_id}, {"$set": {"archived": True, "unread": False, "updated_at": now_iso()}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Order not found")
    return {"success": True}


@api_router.patch("/admin/orders/{order_id}/archive")
async def patch_archive_order(order_id: str, _: str = Depends(get_current_admin)):
    return await archive_order(order_id, _)


@api_router.post("/admin/orders/{order_id}/unarchive")
async def unarchive_order(order_id: str, _: str = Depends(get_current_admin)):
    result = await db.orders.update_one({"id": order_id}, {"$set": {"archived": False, "updated_at": now_iso()}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Order not found")
    return {"success": True}


@api_router.patch("/admin/orders/{order_id}/unarchive")
async def patch_unarchive_order(order_id: str, _: str = Depends(get_current_admin)):
    return await unarchive_order(order_id, _)


@api_router.get("/admin/orders/archived")
async def list_archived_orders(_: str = Depends(get_current_admin)):
    orders = await db.orders.find({"archived": True}, {"_id": 0}).sort("updated_at", -1).to_list(2000)
    return sanitize_for_response(orders)


@api_router.delete("/admin/orders/{order_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_order(order_id: str, _: str = Depends(get_current_admin)):
    result = await db.orders.delete_one({"id": order_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Order not found")


@api_router.delete("/orders/{order_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_order_legacy(order_id: str, _: str = Depends(get_current_admin)):
    await delete_order(order_id, _)


@api_router.post("/contact")
async def submit_contact(payload: ContactRequest, request: Request):
    client_ip = (request.client.host if request.client else "unknown") or "unknown"
    _enforce_rate_limit(_CONTACT_RATE_BUCKETS, client_ip, limit=5, window_seconds=300)
    doc = payload.model_dump()
    doc["id"] = f"contact_{uuid.uuid4().hex[:10]}"
    doc["read"] = False
    doc["webmail_url"] = WEBMAIL_URL
    doc["created_at"] = now_iso()
    await db.contacts.insert_one(sanitize_for_mongo(doc))
    asyncio.create_task(send_and_record_contact_notification(doc["id"], payload))
    return {
        "success": True,
        "id": doc["id"],
        "email_queued": True,
        "reply_mailto": contact_reply_mailto(doc),
        "webmail_url": WEBMAIL_URL,
    }


@api_router.get("/admin/contacts")
async def list_contacts(include_archived: bool = Query(default=False), _: str = Depends(get_current_admin)):
    query = {} if include_archived else {"archived": {"$ne": True}}
    contacts = await db.contacts.find(query, {"_id": 0}).sort("created_at", -1).to_list(2000)
    return sanitize_for_response([normalize_contact_for_response(contact) for contact in contacts])


@api_router.patch("/admin/contacts/{contact_id}")
async def update_contact(contact_id: str, payload: ContactUpdateRequest, _: str = Depends(get_current_admin)):
    patch: Dict[str, Any] = {"updated_at": now_iso()}
    if payload.read is not None:
        patch["read"] = payload.read
    if payload.archived is not None:
        patch["archived"] = payload.archived
    result = await db.contacts.update_one({"id": contact_id}, {"$set": patch})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Contact not found")
    contact = await db.contacts.find_one({"id": contact_id}, {"_id": 0})
    return sanitize_for_response(normalize_contact_for_response(contact))


@api_router.post("/admin/contacts/{contact_id}/mark-read")
async def mark_contact_read(contact_id: str, _: str = Depends(get_current_admin)):
    result = await db.contacts.update_one({"id": contact_id}, {"$set": {"read": True, "updated_at": now_iso()}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Contact not found")
    return {"success": True}


@api_router.post("/admin/contacts/{contact_id}/reply")
async def reply_contact(contact_id: str, request: Request, _: str = Depends(get_current_admin)):
    t_start = _time_mod.monotonic()
    contact = await db.contacts.find_one({"id": contact_id}, {"_id": 0})
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    content_type = (request.headers.get("content-type") or "").lower()
    subject: Optional[str] = None
    message_text: Optional[str] = None
    attachments: List[Dict[str, Any]] = []

    if "multipart/form-data" in content_type or "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        subject = (form.get("subject") or "").strip() or None
        message_text = (form.get("message") or "").strip() or None
        for key in ("attachment", "attachments", "file", "files"):
            files = form.getlist(key) if hasattr(form, "getlist") else [form.get(key)]
            for upload in files:
                if upload is None:
                    continue
                if hasattr(upload, "read"):
                    content = await upload.read()
                    if not content:
                        continue
                    attachments.append({
                        "filename": getattr(upload, "filename", None) or "attachment.bin",
                        "content_type": getattr(upload, "content_type", None) or "application/octet-stream",
                        "content": content,
                    })
    else:
        try:
            data = await request.json()
        except Exception:
            data = {}
        if isinstance(data, dict):
            subject = (data.get("subject") or "").strip() or None
            message_text = (data.get("message") or "").strip() or None
            raw_attachments = data.get("attachments") or []
            if isinstance(raw_attachments, list):
                import base64
                for item in raw_attachments:
                    if not isinstance(item, dict):
                        continue
                    content = item.get("content") or item.get("data")
                    if not content:
                        continue
                    if isinstance(content, str):
                        try:
                            content = base64.b64decode(content)
                        except Exception:
                            content = content.encode("utf-8")
                    attachments.append({
                        "filename": item.get("filename") or item.get("name") or "attachment.bin",
                        "content_type": item.get("content_type") or item.get("mime") or "application/octet-stream",
                        "content": content,
                    })

    if not message_text:
        raise HTTPException(status_code=422, detail="message is required")

    t_after_parse = _time_mod.monotonic()
    final_subject = subject or "Re: A sua mensagem para Love Letters"

    # Persist the reply record first; the outbox worker will send the email
    # durably (retries on failure, survives process restarts).
    queued_at = now_iso()
    reply_record = {
        "subject": final_subject,
        "message": message_text,
        "attachments": [
            {"filename": a["filename"], "content_type": a["content_type"], "size": len(a["content"])}
            for a in attachments
        ],
        "sent": False,
        "queued_at": queued_at,
        "sent_at": None,
    }

    await db.contacts.update_one(
        {"id": contact_id},
        {
            "$set": {
                "last_reply_queued_at": queued_at,
                "read": True,
                "updated_at": queued_at,
            },
            "$push": {"replies": reply_record},
        },
    )

    # The customer receives the clean message (just subject + body + attachments).
    # The admin BCC copy gets a prepended header that clearly identifies it as
    # an OUTGOING reply from the backoffice, so it doesn't get confused with the
    # incoming-contact notification in the inbox.
    customer_email = str(contact.get("email"))
    admin_marker = (
        "─────────────────────────────────────────────────────\n"
        " CÓPIA: ESTA É UMA RESPOSTA ENVIADA PELA LOVE LETTERS\n"
        f" Destinatário (cliente): {contact.get('name', '')} <{customer_email}>\n"
        f" Mensagem original do cliente em: contact_id={contact_id}\n"
        " Enviado a partir do backoffice via hello@weloveloveletters.com\n"
        "─────────────────────────────────────────────────────\n\n"
    )

    queued_id = await enqueue_email(
        customer_email,
        final_subject,
        message_text,
        reply_to=CONTACT_EMAIL,
        attachments=attachments or None,
        context={"kind": "contact_reply_customer", "contact_id": contact_id, "queued_at": queued_at},
        on_sent={
            "collection": "contacts",
            "filter": {"id": contact_id, "replies.queued_at": queued_at},
            "set": {
                "replies.$[reply].sent": True,
                "replies.$[reply].sent_at": "$now",
                "last_reply_sent_at": "$now",
                "last_reply_success": True,
            },
            "array_filters": [{"reply.queued_at": queued_at}],
        },
    )

    # Separate enqueue for the admin archive copy with the clarifying header.
    await enqueue_email(
        CONTACT_EMAIL,
        f"[Cópia da nossa resposta] {final_subject} → {customer_email}",
        admin_marker + message_text,
        reply_to=customer_email,
        attachments=attachments or None,
        context={"kind": "contact_reply_admin_copy", "contact_id": contact_id, "queued_at": queued_at},
    )

    t_end = _time_mod.monotonic()
    parse_ms = int((t_after_parse - t_start) * 1000)
    enqueue_ms = int((t_end - t_after_parse) * 1000)
    total_ms = int((t_end - t_start) * 1000)
    attach_total_bytes = sum(len(a.get("content") or b"") for a in attachments)
    logger.info(
        "reply_contact contact_id=%s parse_ms=%d enqueue_ms=%d total_ms=%d attachments=%d attach_bytes=%d",
        contact_id, parse_ms, enqueue_ms, total_ms, len(attachments), attach_total_bytes,
    )

    return {
        "success": True,
        "sent": False,
        "queued": True,
        "queued_at": queued_at,
        "outbox_id": queued_id,
        "webmail_url": WEBMAIL_URL,
        "reply_mailto": contact_reply_mailto(contact),
        "attachments_count": len(attachments),
        "timing_ms": {"parse": parse_ms, "enqueue": enqueue_ms, "total": total_ms},
    }


@api_router.post("/admin/contacts/{contact_id}/archive")
async def archive_contact(contact_id: str, _: str = Depends(get_current_admin)):
    result = await db.contacts.update_one({"id": contact_id}, {"$set": {"archived": True, "read": True, "updated_at": now_iso()}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Contact not found")
    return {"success": True}


@api_router.post("/admin/contacts/{contact_id}/unarchive")
async def unarchive_contact(contact_id: str, _: str = Depends(get_current_admin)):
    result = await db.contacts.update_one({"id": contact_id}, {"$set": {"archived": False, "updated_at": now_iso()}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Contact not found")
    return {"success": True}


@api_router.get("/admin/contacts/archived")
async def list_archived_contacts(_: str = Depends(get_current_admin)):
    contacts = await db.contacts.find({"archived": True}, {"_id": 0}).sort("updated_at", -1).to_list(2000)
    return sanitize_for_response([normalize_contact_for_response(c) for c in contacts])


@api_router.delete("/admin/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_contact(contact_id: str, _: str = Depends(get_current_admin)):
    result = await db.contacts.delete_one({"id": contact_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Contact not found")


@api_router.get("/admin/notifications")
async def admin_notifications(_: str = Depends(get_current_admin)):
    unread_orders = await db.orders.count_documents({"unread": True, "archived": {"$ne": True}})
    unread_contacts = await db.contacts.count_documents({"read": {"$ne": True}, "archived": {"$ne": True}})
    return {
        "orders": unread_orders,
        "messages": unread_contacts,
        "contacts": unread_contacts,
        "total": unread_orders + unread_contacts,
    }


@api_router.get("/admin/notification-counts")
async def admin_notification_counts(_: str = Depends(get_current_admin)):
    return await admin_notifications(_)


@api_router.get("/admin/dashboard-summary")
async def admin_dashboard_summary(_: str = Depends(get_current_admin)):
    notifications = await admin_notifications(_)
    recent_orders = await db.orders.find({"archived": {"$ne": True}}, {"_id": 0}).sort("created_at", -1).to_list(5)
    recent_messages = await db.contacts.find({"archived": {"$ne": True}}, {"_id": 0}).sort("created_at", -1).to_list(5)
    return {
        "notifications": notifications,
        "recent_orders": sanitize_for_response(recent_orders),
        "recent_messages": sanitize_for_response(recent_messages),
    }


@api_router.post("/admin/email/test")
async def test_admin_email(_: str = Depends(get_current_admin)):
    subject = "Teste de email Love Letters"
    body = (
        "Este é um email de teste enviado pelo backend Love Letters.\n\n"
        f"FROM_EMAIL: {FROM_EMAIL}\n"
        f"CONTACT_EMAIL: {CONTACT_EMAIL}\n"
        f"ORDERS_NOTIFY_EMAIL: {ORDERS_NOTIFY_EMAIL}\n"
        f"SMTP_HOST: {SMTP_HOST}\n"
    )
    queued_id = await enqueue_email(
        unique_recipients(CONTACT_EMAIL, ORDERS_NOTIFY_EMAIL),
        subject,
        body,
        context={"kind": "admin_email_test"},
    )
    return {
        "success": bool(queued_id),
        "queued": bool(queued_id),
        "outbox_id": queued_id,
        "email_configured": email_configured(),
        "recipients": unique_recipients(CONTACT_EMAIL, ORDERS_NOTIFY_EMAIL),
    }


# ===========================================
# MAIL OUTBOX — admin endpoints
# ===========================================

def _scrub_outbox_doc(doc: Dict[str, Any], truncate_body: bool = False) -> Dict[str, Any]:
    """Remove heavy attachment binary payloads before returning to admin UI.

    When ``truncate_body`` is True (used by the list endpoint) the ``body`` and
    ``html_body`` fields are truncated to 500 chars so that listings stay light
    even if an admin queues a giant message. The full body is always available
    via GET /api/admin/mail-outbox/{id}.
    """
    scrubbed = {k: v for k, v in doc.items() if k != "_id"}
    attachments = scrubbed.get("attachments") or []
    scrubbed["attachments"] = [
        {"filename": a.get("filename"), "content_type": a.get("content_type"), "size": a.get("size")}
        for a in attachments
    ]
    if truncate_body:
        for key in ("body", "html_body"):
            value = scrubbed.get(key)
            if isinstance(value, str) and len(value) > 500:
                scrubbed[key] = value[:500] + "…[truncated]"
                scrubbed[f"{key}_truncated"] = True
                scrubbed[f"{key}_full_length"] = len(value)
    return scrubbed


@api_router.get("/admin/mail-outbox")
async def list_mail_outbox(
    status: Optional[str] = Query(default=None, description="pending | processing | sent | failed | cancelled | trashed"),
    kind: Optional[str] = Query(default=None, description="Filter by context.kind (e.g. contact_reply_customer)"),
    include_trashed: bool = Query(default=False, description="Include items in trash. Ignored when status=trashed."),
    limit: int = Query(default=100, ge=1, le=500),
    _: str = Depends(get_current_admin),
):
    query: Dict[str, Any] = {}
    if status:
        query["status"] = status
    elif not include_trashed:
        query["status"] = {"$ne": "trashed"}
    if kind:
        query["context.kind"] = kind
    items = await db.mail_outbox.find(query).sort("created_at", -1).to_list(limit)
    return sanitize_for_response([_scrub_outbox_doc(item, truncate_body=True) for item in items])


@api_router.get("/admin/mail-outbox/stats")
async def mail_outbox_stats(_: str = Depends(get_current_admin)):
    pipeline = [{"$group": {"_id": "$status", "count": {"$sum": 1}}}]
    cursor = db.mail_outbox.aggregate(pipeline)
    by_status: Dict[str, int] = {}
    async for row in cursor:
        by_status[row["_id"]] = row["count"]
    return {
        "by_status": by_status,
        "total": sum(by_status.values()),
        "trashed": by_status.get("trashed", 0),
        "worker_id": WORKER_ID,
        "poll_interval_seconds": OUTBOX_POLL_INTERVAL_SECONDS,
        "batch_size": OUTBOX_BATCH_SIZE,
        "max_attempts": OUTBOX_MAX_ATTEMPTS,
    }


@api_router.get("/admin/mail-outbox/{outbox_id}")
async def get_mail_outbox_item(outbox_id: str, _: str = Depends(get_current_admin)):
    doc = await db.mail_outbox.find_one({"id": outbox_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Outbox item not found")
    return sanitize_for_response(_scrub_outbox_doc(doc))


@api_router.post("/admin/mail-outbox/{outbox_id}/retry")
async def retry_mail_outbox(outbox_id: str, _: str = Depends(get_current_admin)):
    result = await db.mail_outbox.update_one(
        {"id": outbox_id, "status": {"$in": ["failed", "pending", "processing"]}},
        {"$set": {
            "status": "pending",
            "attempts": 0,
            "next_attempt_at": now_iso(),
            "last_error": None,
            "claimed_by": None,
            "claimed_at": None,
            "updated_at": now_iso(),
        }},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Outbox item not found")
    return {"success": True, "id": outbox_id}


@api_router.post("/admin/mail-outbox/{outbox_id}/cancel")
async def cancel_mail_outbox(outbox_id: str, _: str = Depends(get_current_admin)):
    result = await db.mail_outbox.update_one(
        {"id": outbox_id, "status": {"$in": ["pending", "failed"]}},
        {"$set": {
            "status": "cancelled",
            "claimed_by": None,
            "claimed_at": None,
            "updated_at": now_iso(),
        }},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Outbox item not found or already sent")
    return {"success": True, "id": outbox_id}


@api_router.post("/admin/mail-outbox/retry-all")
async def retry_all_failed_mail(_: str = Depends(get_current_admin)):
    """Re-queues every failed or stuck-pending email with attempts reset."""
    result = await db.mail_outbox.update_many(
        {"status": {"$in": ["failed", "pending"]}},
        {"$set": {
            "status": "pending",
            "attempts": 0,
            "next_attempt_at": now_iso(),
            "last_error": None,
            "claimed_by": None,
            "claimed_at": None,
            "updated_at": now_iso(),
        }},
    )
    return {"success": True, "requeued": result.modified_count}


# -----------------------------------------------------------------------------
# Outbox TRASH — soft delete, restore, bulk operations, empty trash.
# Items in the trash are NEVER picked up by the worker (status="trashed").
# -----------------------------------------------------------------------------

class OutboxBulkIdsRequest(BaseModel):
    ids: List[str] = Field(default_factory=list)


_TRASH_ELIGIBLE_STATUSES = ["sent", "failed", "cancelled", "pending", "processing"]


async def _trash_outbox_ids(ids: List[str]) -> Dict[str, int]:
    if not ids:
        return {"trashed": 0}
    # Use an aggregation update so we can copy current status -> previous_status
    # atomically. `$match` is illegal in update pipelines, so the filter goes
    # as the first arg only.
    pipeline = [
        {"$set": {
            "previous_status": "$status",
            "status": "trashed",
            "trashed_at": now_iso(),
            "updated_at": now_iso(),
            "claimed_by": None,
            "claimed_at": None,
        }},
    ]
    result = await db.mail_outbox.update_many(
        {"id": {"$in": ids}, "status": {"$ne": "trashed"}},
        pipeline,
    )
    return {"trashed": result.modified_count}


async def _restore_outbox_ids(ids: List[str]) -> Dict[str, int]:
    if not ids:
        return {"restored": 0}
    # When restoring, we set status back to the previous one if available,
    # otherwise default to "cancelled" (safe — never auto-retries).
    items = await db.mail_outbox.find(
        {"id": {"$in": ids}, "status": "trashed"},
        {"id": 1, "previous_status": 1},
    ).to_list(len(ids))
    restored = 0
    for item in items:
        prev = item.get("previous_status") or "cancelled"
        if prev == "processing":
            prev = "pending"
        await db.mail_outbox.update_one(
            {"id": item["id"], "status": "trashed"},
            {"$set": {
                "status": prev,
                "updated_at": now_iso(),
            }, "$unset": {"trashed_at": "", "previous_status": ""}},
        )
        restored += 1
    return {"restored": restored}


@api_router.post("/admin/mail-outbox/{outbox_id}/trash")
async def trash_mail_outbox(outbox_id: str, _: str = Depends(get_current_admin)):
    res = await _trash_outbox_ids([outbox_id])
    if res["trashed"] == 0:
        raise HTTPException(status_code=404, detail="Outbox item not found or already trashed")
    return {"success": True, "id": outbox_id}


@api_router.post("/admin/mail-outbox/{outbox_id}/restore")
async def restore_mail_outbox(outbox_id: str, _: str = Depends(get_current_admin)):
    res = await _restore_outbox_ids([outbox_id])
    if res["restored"] == 0:
        raise HTTPException(status_code=404, detail="Outbox item not found in trash")
    return {"success": True, "id": outbox_id}


@api_router.post("/admin/mail-outbox/bulk-trash")
async def bulk_trash_mail_outbox(payload: OutboxBulkIdsRequest, _: str = Depends(get_current_admin)):
    res = await _trash_outbox_ids(payload.ids or [])
    return {"success": True, **res}


@api_router.post("/admin/mail-outbox/bulk-restore")
async def bulk_restore_mail_outbox(payload: OutboxBulkIdsRequest, _: str = Depends(get_current_admin)):
    res = await _restore_outbox_ids(payload.ids or [])
    return {"success": True, **res}


@api_router.delete("/admin/mail-outbox/{outbox_id}", status_code=status.HTTP_204_NO_CONTENT)
async def hard_delete_mail_outbox(outbox_id: str, _: str = Depends(get_current_admin)):
    """Hard delete a single outbox item. Only allowed if item is in trash."""
    result = await db.mail_outbox.delete_one({"id": outbox_id, "status": "trashed"})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Item must be moved to trash before being permanently deleted.")
    return None


@api_router.post("/admin/mail-outbox/trash/empty")
async def empty_mail_outbox_trash(_: str = Depends(get_current_admin)):
    """Permanently delete every mail-outbox item currently in trash."""
    result = await db.mail_outbox.delete_many({"status": "trashed"})
    return {"success": True, "deleted": result.deleted_count}


@api_router.post("/admin/mail-outbox/bulk-delete")
async def bulk_delete_mail_outbox(payload: OutboxBulkIdsRequest, _: str = Depends(get_current_admin)):
    """Hard delete a list of ids. Only items already in trash are removed."""
    if not payload.ids:
        return {"success": True, "deleted": 0}
    result = await db.mail_outbox.delete_many({"id": {"$in": payload.ids}, "status": "trashed"})
    return {"success": True, "deleted": result.deleted_count}


# ===========================================
# EMAIL TEMPLATES — admin endpoints
# ===========================================

class EmailTemplatePayload(BaseModel):
    subject: Optional[str] = None
    html_body: Optional[str] = None
    text_body: Optional[str] = None


class EmailTemplatePreviewRequest(BaseModel):
    subject: Optional[str] = None
    html_body: Optional[str] = None
    text_body: Optional[str] = None
    context: Optional[Dict[str, Any]] = None


def _sample_template_context(key: str) -> Dict[str, Any]:
    """Return realistic sample data so the author can preview templates."""
    base_order = {
        "order_number": "LL-20260608-ABC123",
        "order_id": "order_sample123",
        "customer_name": "Maria Silva",
        "customer_email": "maria@example.com",
        "status": "paid",
        "status_label": ORDER_STATUS_LABELS.get("paid", "paga"),
        "total": 42.5,
        "total_formatted": format_money(42.5),
        "subtotal": 34.5,
        "subtotal_formatted": format_money(34.5),
        "shipping_total": 8.0,
        "shipping_formatted": format_money(8.0),
        "currency": "eur",
        "items": [
            {"title": "Livro 'Era uma vez'", "quantity": 1,
             "unit_price": 18.0, "unit_price_formatted": format_money(18.0),
             "line_total": 18.0, "line_total_formatted": format_money(18.0),
             "selected_options": {}},
            {"title": "T-shirt 'Dare to' — M", "quantity": 1,
             "unit_price": 16.5, "unit_price_formatted": format_money(16.5),
             "line_total": 16.5, "line_total_formatted": format_money(16.5),
             "selected_options": {"size": "M", "color": "white"}},
        ],
        "shipping_address_text": "Maria Silva\nRua das Flores 12, 3 dto.\n1100-001 Lisboa\nPT",
        "tracking_number": "RR123456789PT",
        "tracking_url": "https://www.ctt.pt/feapl_2/app/open/objectSearch/objectSearch.jspx?objects=RR123456789PT",
        "contact_email": CONTACT_EMAIL,
        "webmail_url": WEBMAIL_URL,
    }
    if key in ("order_confirmation_customer", "order_status_update_customer"):
        return base_order
    if key == "contact_acknowledgement_customer":
        return {
            "customer_name": "Maria Silva",
            "customer_email": "maria@example.com",
            "message": "Boa tarde, gostava de saber se enviam para fora da Europa.\nObrigada!",
            "contact_email": CONTACT_EMAIL,
        }
    return {"contact_email": CONTACT_EMAIL}


@api_router.get("/admin/email-templates")
async def list_email_templates(_: str = Depends(get_current_admin)):
    """List every editable template with metadata and current values (custom or default)."""
    custom_docs = {doc["key"]: doc async for doc in db.email_templates.find({}, {"_id": 0})}
    out: List[Dict[str, Any]] = []
    for key, meta in EMAIL_TEMPLATE_KEYS.items():
        default = DEFAULT_EMAIL_TEMPLATES.get(key, {})
        custom = custom_docs.get(key) or {}
        out.append({
            "key": key,
            "name": meta["name"],
            "description": meta["description"],
            "variables": meta["variables"],
            "has_custom": bool(custom),
            "updated_at": custom.get("updated_at"),
            "subject": custom.get("subject") or default.get("subject", ""),
            "html_body": custom.get("html_body") or default.get("html_body", ""),
            "text_body": custom.get("text_body") or default.get("text_body", ""),
            "default_subject": default.get("subject", ""),
            "default_html_body": default.get("html_body", ""),
            "default_text_body": default.get("text_body", ""),
        })
    return out


@api_router.get("/admin/email-templates/{key}")
async def get_email_template(key: str, _: str = Depends(get_current_admin)):
    meta = EMAIL_TEMPLATE_KEYS.get(key)
    if not meta:
        raise HTTPException(status_code=404, detail="Unknown template key")
    default = DEFAULT_EMAIL_TEMPLATES.get(key, {})
    custom = await db.email_templates.find_one({"key": key}, {"_id": 0}) or {}
    return {
        "key": key,
        "name": meta["name"],
        "description": meta["description"],
        "variables": meta["variables"],
        "has_custom": bool(custom),
        "updated_at": custom.get("updated_at"),
        "subject": custom.get("subject") or default.get("subject", ""),
        "html_body": custom.get("html_body") or default.get("html_body", ""),
        "text_body": custom.get("text_body") or default.get("text_body", ""),
        "default_subject": default.get("subject", ""),
        "default_html_body": default.get("html_body", ""),
        "default_text_body": default.get("text_body", ""),
    }


@api_router.put("/admin/email-templates/{key}")
async def upsert_email_template(key: str, payload: EmailTemplatePayload, _: str = Depends(get_current_admin)):
    if key not in EMAIL_TEMPLATE_KEYS:
        raise HTTPException(status_code=404, detail="Unknown template key")
    # Validate Jinja2 syntax up-front so the author sees errors immediately.
    test_ctx = _sample_template_context(key)
    for label, src in [("subject", payload.subject or ""),
                       ("html_body", payload.html_body or ""),
                       ("text_body", payload.text_body or "")]:
        if not src:
            continue
        try:
            env = Environment(loader=BaseLoader(), autoescape=(label == "html_body"))
            env.from_string(src).render(**test_ctx)
        except TemplateError as exc:
            raise HTTPException(
                status_code=422,
                detail=f"Erro no template ({label}): {exc}",
            ) from exc
    doc = {
        "key": key,
        "subject": payload.subject or "",
        "html_body": payload.html_body or "",
        "text_body": payload.text_body or "",
        "updated_at": now_iso(),
    }
    await db.email_templates.update_one({"key": key}, {"$set": doc}, upsert=True)
    return {"success": True, **doc}


@api_router.delete("/admin/email-templates/{key}", status_code=status.HTTP_204_NO_CONTENT)
async def reset_email_template(key: str, _: str = Depends(get_current_admin)):
    """Remove the custom override so the default template is used again."""
    if key not in EMAIL_TEMPLATE_KEYS:
        raise HTTPException(status_code=404, detail="Unknown template key")
    await db.email_templates.delete_one({"key": key})
    return None


@api_router.post("/admin/email-templates/{key}/preview")
async def preview_email_template(
    key: str,
    payload: Optional[EmailTemplatePreviewRequest] = None,
    _: str = Depends(get_current_admin),
):
    """Render a template with sample data (or with the body the admin is currently
    editing). Returns {subject, html_body, text_body, sample_context}.

    If ``payload`` provides subject/html_body/text_body, those are used in place
    of the stored values — letting the frontend preview unsaved drafts."""
    if key not in EMAIL_TEMPLATE_KEYS:
        raise HTTPException(status_code=404, detail="Unknown template key")
    sample_ctx = _sample_template_context(key)
    if payload and payload.context:
        sample_ctx = {**sample_ctx, **payload.context}

    if payload and (payload.subject is not None or payload.html_body is not None or payload.text_body is not None):
        tpl = {
            "subject": payload.subject or "",
            "html_body": payload.html_body or "",
            "text_body": payload.text_body or "",
        }
    else:
        tpl = await _get_template_doc(key)

    try:
        rendered_subject = _render_template_string(tpl["subject"], sample_ctx, html=False)
        rendered_html = _render_template_string(tpl["html_body"], sample_ctx, html=True)
        rendered_text = _render_template_string(tpl["text_body"], sample_ctx, html=False)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Erro a renderizar template: {exc}") from exc

    return {
        "subject": rendered_subject,
        "html_body": rendered_html,
        "text_body": rendered_text,
        "sample_context": sample_ctx,
    }


@api_router.post("/admin/email-templates/{key}/send-test")
async def send_test_email_template(
    key: str,
    payload: Optional[EmailTemplatePreviewRequest] = None,
    _: str = Depends(get_current_admin),
):
    """Render the template with sample data and enqueue an email to the
    backoffice contact address so the author can check the live result."""
    if key not in EMAIL_TEMPLATE_KEYS:
        raise HTTPException(status_code=404, detail="Unknown template key")
    sample_ctx = _sample_template_context(key)
    if payload and payload.context:
        sample_ctx = {**sample_ctx, **payload.context}
    if payload and (payload.subject is not None or payload.html_body is not None or payload.text_body is not None):
        tpl = {
            "subject": payload.subject or "",
            "html_body": payload.html_body or "",
            "text_body": payload.text_body or "",
        }
    else:
        tpl = await _get_template_doc(key)

    rendered_subject = _render_template_string(tpl["subject"], sample_ctx, html=False) or f"[Teste] {key}"
    rendered_html = _render_template_string(tpl["html_body"], sample_ctx, html=True)
    rendered_text = _render_template_string(tpl["text_body"], sample_ctx, html=False) or "(sem texto)"
    outbox_id = await enqueue_email(
        CONTACT_EMAIL,
        f"[Teste template] {rendered_subject}",
        rendered_text,
        html_body=rendered_html or None,
        context={"kind": "email_template_test", "template_key": key},
    )
    return {"success": True, "queued": bool(outbox_id), "outbox_id": outbox_id}


# ===========================================
# ORDER EMAIL — manual diagnostic endpoints
# ===========================================

@api_router.post("/admin/orders/{order_id}/resend-confirmation")
async def resend_order_confirmation(order_id: str, _: str = Depends(get_current_admin)):
    """Force a confirmation email (customer + admin) for an existing order. Useful
    for orders that should have triggered the email but didn't (eg. webhook lost,
    Stripe redirect bypassed)."""
    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    order_number = order.get("order_number") or order.get("id")
    customer_ok = await notify_order_customer(
        order,
        f"Confirmação da encomenda {order_number}",
        "Obrigada pela sua compra na Love Letters. Recebemos o pagamento da sua encomenda.",
        on_sent_field="confirmation_email_sent_at",
        template_key="order_confirmation_customer",
    )
    admin_ok = await notify_admin_order(order, f"Nova encomenda paga {order_number}")
    await db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "confirmation_email_queued_at": now_iso(),
            "admin_notification_queued_at": now_iso(),
        }},
    )
    return {"success": True, "customer_queued": customer_ok, "admin_queued": admin_ok}


@api_router.post("/admin/orders/{order_id}/fulfill-from-stripe")
async def admin_fulfill_from_stripe(order_id: str, _: str = Depends(get_current_admin)):
    """Re-run the paid-checkout fulfillment using the Stripe session attached to
    an order. Lets the admin recover a missed webhook without touching Stripe."""
    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    session_id = order.get("stripe_session_id")
    if not session_id:
        raise HTTPException(status_code=422, detail="Order has no Stripe session id")
    if not stripe.api_key:
        raise HTTPException(status_code=422, detail="Stripe API key not configured on the server")
    # Reset queued flag so emails fire again.
    await db.orders.update_one(
        {"id": order_id},
        {"$unset": {"confirmation_email_queued_at": "", "admin_notification_queued_at": ""}},
    )
    try:
        updated = await fulfill_paid_checkout_session(session_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Stripe fulfill failed: {exc}") from exc
    return {"success": True, "order": sanitize_for_response(updated)}


def _smtp_diagnose_sync(socket_timeout: float) -> Dict[str, Any]:
    """Run the SMTP probe synchronously. Returns a structured dict.

    Each step (connect → EHLO → STARTTLS → AUTH → MAIL FROM/RCPT/QUIT) reports
    its own status so the operator can see exactly where the handshake failed.
    The whole probe is also guarded by a hard ``asyncio.wait_for`` at the
    caller, so even a frozen Titan socket cannot keep us hanging.
    """
    import smtplib as _smtplib
    import ssl as _ssl
    import time as _time

    result: Dict[str, Any] = {
        "ok": False,
        "connection": "skipped",
        "server_greeting": None,
        "auth_methods": [],
        "auth": "skipped",
        "send": "skipped",
        "error": None,
        "error_type": None,
        "smtp_host": SMTP_HOST,
        "smtp_port": SMTP_PORT,
        "smtp_use_tls": SMTP_USE_TLS,
        "auth_user": SMTP_USERNAME or None,
        "from_email": FROM_EMAIL,
        "contact_email": CONTACT_EMAIL,
        "password_present": bool(SMTP_PASSWORD),
        "password_length": len(SMTP_PASSWORD) if SMTP_PASSWORD else 0,
    }

    started = _time.monotonic()
    smtp = None
    use_ssl_implicit = int(SMTP_PORT) == 465
    try:
        if use_ssl_implicit:
            smtp = _smtplib.SMTP_SSL(
                SMTP_HOST,
                SMTP_PORT,
                timeout=socket_timeout,
                context=_ssl.create_default_context(),
            )
            result["connection"] = "ok"
            result["transport"] = "SMTP_SSL (implicit TLS)"
        else:
            smtp = _smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=socket_timeout)
            ehlo_code, ehlo_msg = smtp.ehlo()
            if SMTP_USE_TLS:
                smtp.starttls(context=_ssl.create_default_context())
                smtp.ehlo()
                result["transport"] = "SMTP + STARTTLS"
            else:
                result["transport"] = "SMTP plain"
            result["connection"] = "ok"

        # Server greeting & advertised auth methods.
        greeting = smtp.ehlo_resp.decode("utf-8", errors="replace") if smtp.ehlo_resp else ""
        result["server_greeting"] = greeting[:300]
        auth_features = smtp.esmtp_features.get("auth", "") if hasattr(smtp, "esmtp_features") else ""
        if isinstance(auth_features, bytes):
            auth_features = auth_features.decode("utf-8", errors="replace")
        result["auth_methods"] = [m for m in str(auth_features).strip().split() if m]

        # AUTH
        try:
            smtp.login(SMTP_USERNAME, SMTP_PASSWORD)
            result["auth"] = "ok"
        except Exception as auth_exc:
            result["auth"] = "fail"
            result["error_type"] = type(auth_exc).__name__
            result["error"] = str(auth_exc)[:500]
            try:
                smtp.quit()
            except Exception:
                try:
                    smtp.close()
                except Exception:
                    pass
            return result

        # MAIL FROM / RCPT TO / DATA — send a tiny no-op message to ourselves.
        from email.message import EmailMessage as _EM
        msg = _EM()
        msg["Subject"] = "[diagnose] backend SMTP probe"
        msg["From"] = FROM_EMAIL
        msg["To"] = CONTACT_EMAIL
        msg.set_content("Probe from /api/admin/email/diagnose — if you read this, live SMTP works.")
        try:
            refused = smtp.send_message(msg)
            result["send"] = "ok"
            result["refused"] = refused or {}
            result["ok"] = True
        except Exception as send_exc:
            result["send"] = "fail"
            result["error_type"] = type(send_exc).__name__
            result["error"] = str(send_exc)[:500]
        finally:
            try:
                smtp.quit()
            except Exception:
                try:
                    smtp.close()
                except Exception:
                    pass
    except (_smtplib.SMTPServerDisconnected, ConnectionError, OSError, TimeoutError) as net_exc:
        # Includes socket timeouts (socket.timeout subclasses OSError on py3.10+).
        result["connection"] = "timeout" if isinstance(net_exc, TimeoutError) or "timed out" in str(net_exc).lower() else "error"
        result["error_type"] = type(net_exc).__name__
        result["error"] = str(net_exc)[:500] or "connection failed"
    except Exception as exc:
        result["connection"] = result.get("connection") if result.get("connection") != "skipped" else "error"
        result["error_type"] = type(exc).__name__
        result["error"] = str(exc)[:500]
    finally:
        if smtp is not None and result.get("ok") is not True and result.get("send") == "skipped":
            # Best-effort cleanup if we never reached the explicit quit branch.
            try:
                smtp.close()
            except Exception:
                pass
        result["duration_ms"] = int((_time.monotonic() - started) * 1000)

    return result


async def _diagnose_resend() -> Dict[str, Any]:
    """Probe the Resend HTTPS API: validate the API key by listing domains,
    then send a no-op email to CONTACT_EMAIL. Returns a payload with the SAME
    shape as the SMTP diagnose so the existing frontend renders without
    changes (connect / auth / send badges)."""
    started = _time_mod.monotonic()
    result: Dict[str, Any] = {
        "ok": False,
        "provider": "resend",
        "connection": "skipped",       # for the Resend branch: "API reachable"
        "server_greeting": None,
        "auth_methods": ["api_key"],
        "auth": "skipped",
        "send": "skipped",
        "error": None,
        "error_type": None,
        "from_email": RESEND_FROM,
        "contact_email": CONTACT_EMAIL,
        "smtp_host": "api.resend.com",
        "smtp_port": 443,
        "smtp_use_tls": True,
        "auth_user": RESEND_FROM,
        "password_present": bool(RESEND_API_KEY),
        "password_length": len(RESEND_API_KEY) if RESEND_API_KEY else 0,
    }

    if not RESEND_API_KEY:
        result["error"] = "RESEND_API_KEY not configured"
        result["error_type"] = "ConfigError"
        result["duration_ms"] = 0
        return result

    def _probe() -> Dict[str, Any]:
        import resend as _resend
        _resend.api_key = RESEND_API_KEY
        # Auth ping: try a cheap admin call (Domains.list). If the key has
        # "Sending access" only (recommended), this returns 401/403 — that's
        # NOT a real failure, it just means the key is correctly scoped.
        # We continue to the actual send probe, which is the real test.
        try:
            domains = _resend.Domains.list()
            result["auth"] = "ok"
            result["connection"] = "ok"
            if isinstance(domains, dict) and domains.get("data"):
                items = domains["data"]
            elif isinstance(domains, list):
                items = domains
            else:
                items = []
            result["resend_domains"] = [
                {"name": d.get("name"), "status": d.get("status")} for d in items if isinstance(d, dict)
            ]
        except Exception as exc:
            err_str = str(exc).lower()
            # "restricted to only send emails" is the expected message for a
            # sending-only key — treat as auth OK, just no admin scope.
            if "restricted" in err_str or "send emails" in err_str or "403" in err_str or "401" in err_str:
                result["auth"] = "ok"
                result["connection"] = "ok"
                result["auth_scope"] = "sending_only"
            else:
                result["auth"] = "fail"
                result["connection"] = "ok"  # network reached, auth refused
                result["error_type"] = type(exc).__name__
                result["error"] = str(exc)[:500]
                return result

        # Real send to the contact mailbox (idempotent probe).
        try:
            send_params = {
                "from": RESEND_FROM or "onboarding@resend.dev",
                "to": [CONTACT_EMAIL],
                "subject": "[diagnose] Resend probe from backend",
                "text": "Probe from /api/admin/email/diagnose — if you read this, Resend works.",
            }
            resp = _resend.Emails.send(send_params)
            result["send"] = "ok"
            result["resend_id"] = (resp or {}).get("id") if isinstance(resp, dict) else None
            result["ok"] = True
        except Exception as exc:
            result["send"] = "fail"
            result["error_type"] = type(exc).__name__
            result["error"] = str(exc)[:500]

        return result

    try:
        await asyncio.wait_for(asyncio.to_thread(_probe), timeout=15.0)
    except asyncio.TimeoutError:
        result["error_type"] = "TimeoutError"
        result["error"] = "Resend diagnose timed out (15s)"
        result["connection"] = "timeout"
    result["duration_ms"] = int((_time_mod.monotonic() - started) * 1000)
    return result



@api_router.post("/admin/email/diagnose")
async def diagnose_smtp(_: str = Depends(get_current_admin)):
    """Run a probe against the active mail provider and return a structured
    report. ALWAYS responds HTTP 200 — even on full failure. Hard 15 s deadline."""
    import time as _time

    provider = _resolve_mail_provider()

    # === RESEND ===
    if provider == "resend":
        return await _diagnose_resend()

    # === LEGACY SMTP ===
    if not email_configured():
        return {
            "ok": False,
            "connection": "skipped",
            "server_greeting": None,
            "auth_methods": [],
            "auth": "skipped",
            "send": "skipped",
            "error": "SMTP not configured (missing env vars)",
            "error_type": "ConfigError",
            "smtp_host": SMTP_HOST,
            "smtp_port": SMTP_PORT,
            "smtp_use_tls": SMTP_USE_TLS,
            "auth_user": SMTP_USERNAME or None,
            "from_email": FROM_EMAIL,
            "contact_email": CONTACT_EMAIL,
            "password_present": bool(SMTP_PASSWORD),
            "password_length": len(SMTP_PASSWORD) if SMTP_PASSWORD else 0,
            "duration_ms": 0,
        }

    # Hard 15 s wall-clock budget — even if smtplib decides to wedge on a
    # half-open TCP connection, asyncio.wait_for will reclaim the request.
    hard_deadline_seconds = 15.0
    socket_timeout = 10.0  # individual socket ops; leaves headroom inside the 15s budget
    started = _time.monotonic()
    try:
        result = await asyncio.wait_for(
            asyncio.to_thread(_smtp_diagnose_sync, socket_timeout),
            timeout=hard_deadline_seconds,
        )
        return result
    except asyncio.TimeoutError:
        elapsed_ms = int((_time.monotonic() - started) * 1000)
        return {
            "ok": False,
            "connection": "timeout",
            "server_greeting": None,
            "auth_methods": [],
            "auth": "skipped",
            "send": "skipped",
            "error": f"Connection timed out ({int(hard_deadline_seconds)}s)",
            "error_type": "TimeoutError",
            "smtp_host": SMTP_HOST,
            "smtp_port": SMTP_PORT,
            "smtp_use_tls": SMTP_USE_TLS,
            "auth_user": SMTP_USERNAME or None,
            "from_email": FROM_EMAIL,
            "contact_email": CONTACT_EMAIL,
            "password_present": bool(SMTP_PASSWORD),
            "password_length": len(SMTP_PASSWORD) if SMTP_PASSWORD else 0,
            "duration_ms": elapsed_ms,
        }
    except Exception as exc:
        elapsed_ms = int((_time.monotonic() - started) * 1000)
        logger.exception("SMTP diagnose unexpected failure")
        return {
            "ok": False,
            "connection": "error",
            "server_greeting": None,
            "auth_methods": [],
            "auth": "skipped",
            "send": "skipped",
            "error": str(exc)[:500],
            "error_type": type(exc).__name__,
            "smtp_host": SMTP_HOST,
            "smtp_port": SMTP_PORT,
            "smtp_use_tls": SMTP_USE_TLS,
            "auth_user": SMTP_USERNAME or None,
            "from_email": FROM_EMAIL,
            "contact_email": CONTACT_EMAIL,
            "password_present": bool(SMTP_PASSWORD),
            "password_length": len(SMTP_PASSWORD) if SMTP_PASSWORD else 0,
            "duration_ms": elapsed_ms,
        }


def _tcp_probe(host: str, port: int, timeout_s: float) -> Dict[str, Any]:
    """Pure TCP connect — no SMTP, no TLS. Tells us if the port is reachable
    at all from this process. Useful to isolate firewall/Render egress issues
    from SMTP/Titan auth problems."""
    import socket as _socket
    started = _time_mod.monotonic()
    sock = None
    try:
        sock = _socket.create_connection((host, port), timeout=timeout_s)
        sock.settimeout(2.0)
        try:
            banner = sock.recv(256).decode("utf-8", errors="replace").strip()
        except Exception:
            banner = ""
        return {
            "host": host,
            "port": port,
            "reachable": True,
            "banner": banner[:200],
            "duration_ms": int((_time_mod.monotonic() - started) * 1000),
        }
    except Exception as exc:
        return {
            "host": host,
            "port": port,
            "reachable": False,
            "error_type": type(exc).__name__,
            "error": str(exc)[:200],
            "duration_ms": int((_time_mod.monotonic() - started) * 1000),
        }
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass


def _dns_resolve(host: str) -> Dict[str, Any]:
    import socket as _socket
    try:
        infos = _socket.getaddrinfo(host, None, type=_socket.SOCK_STREAM)
        addresses = sorted({info[4][0] for info in infos})
        return {"host": host, "resolved": True, "addresses": addresses}
    except Exception as exc:
        return {"host": host, "resolved": False, "error": str(exc)[:200], "error_type": type(exc).__name__}


def _classify_network_failure(dns: Dict[str, Any], probes: List[Dict[str, Any]]) -> str:
    if not dns.get("resolved"):
        return "dns_failure"
    reachable = [p for p in probes if p.get("reachable")]
    if not reachable:
        return "all_ports_blocked"
    with_banner = [p for p in reachable if p.get("banner")]
    if not with_banner:
        return "ports_open_but_no_smtp_banner"
    return "tcp_ok_check_smtp_layer"


@api_router.post("/admin/email/diagnose-network")
async def diagnose_smtp_network(_: str = Depends(get_current_admin)):
    """Deep-network probe — bypasses smtplib entirely.

    Tells you, in one round-trip, whether the Render box can reach Titan at all
    and on which ports. This separates failure modes that look identical from
    the frontend's perspective:
      1. dns_failure                       → DNS / egress problem on Render
      2. all_ports_blocked                 → outbound firewall blocking
      3. ports_open_but_no_smtp_banner     → Titan refusing TLS handshake
      4. tcp_ok_check_smtp_layer           → it's auth/TLS, not network
    Always responds 200 with a structured payload, even on full failure.
    Hard 20 s wall-clock budget."""
    started = _time_mod.monotonic()
    host = SMTP_HOST or "smtp.titan.email"

    async def _run_probes() -> Dict[str, Any]:
        dns = await asyncio.to_thread(_dns_resolve, host)
        ports = [465, 587, 25]
        probes = await asyncio.gather(*[
            asyncio.to_thread(_tcp_probe, host, p, 5.0) for p in ports
        ])
        any_reachable = any(p.get("reachable") for p in probes)
        any_with_banner = any(p.get("reachable") and p.get("banner") for p in probes)
        return {
            "host": host,
            "configured_port": SMTP_PORT,
            "configured_use_tls": SMTP_USE_TLS,
            "auth_user": SMTP_USERNAME or None,
            "password_present": bool(SMTP_PASSWORD),
            "password_length": len(SMTP_PASSWORD) if SMTP_PASSWORD else 0,
            "dns": dns,
            "tcp_probes": probes,
            "summary": {
                "dns_ok": dns.get("resolved", False),
                "any_port_reachable": any_reachable,
                "any_port_with_banner": any_with_banner,
                "likely_cause": _classify_network_failure(dns, probes),
            },
        }

    try:
        result = await asyncio.wait_for(_run_probes(), timeout=20.0)
    except asyncio.TimeoutError:
        result = {
            "host": host,
            "configured_port": SMTP_PORT,
            "configured_use_tls": SMTP_USE_TLS,
            "error": "Network diagnose timed out (20s)",
            "error_type": "TimeoutError",
            "summary": {"likely_cause": "timeout"},
        }
    result["duration_ms"] = int((_time_mod.monotonic() - started) * 1000)
    return result



@api_router.get("/contact-info")
async def contact_info():
    return {
        "email": CONTACT_EMAIL,
        "mailto": f"mailto:{CONTACT_EMAIL}",
        "shipping_note": SHIPPING_NOTE,
    }


# ===========================================
# HEALTH
# ===========================================

@api_router.get("/config")
async def public_config():
    """Public configuration consumed by the frontend (banners, thresholds, etc.)."""
    return {
        "currency": "EUR",
        "free_shipping_threshold": FREE_SHIPPING_THRESHOLD,
        "free_shipping_banner": f"Envio gratuito na Europa em compras acima de {int(FREE_SHIPPING_THRESHOLD)}€",
        "shipping_note": SHIPPING_NOTE,
        "contact_email": CONTACT_EMAIL,
    }



@api_router.get("/health")
async def health():
    return {
        "status": "ok",
        "build": APP_BUILD,
        "stripe_configured": bool(stripe.api_key),
        "email_configured": email_configured(),
        "cloudinary_configured": CLOUDINARY_CONFIGURED,
        "bank_transfer_configured": bool(BANK_TRANSFER_IBAN),
    }

async def _upload_to_cloudinary(content: bytes, folder: str, resource_type: str = "image") -> Dict[str, Any]:
    if not CLOUDINARY_CONFIGURED:
        raise HTTPException(status_code=503, detail="Cloudinary não está configurado no servidor.")
    try:
        return await asyncio.to_thread(
            cloudinary.uploader.upload,
            content,
            folder=folder,
            resource_type=resource_type,
        )
    except Exception as exc:
        logger.exception("Cloudinary upload failed: %s", exc)
        raise HTTPException(status_code=502, detail="Falha ao carregar ficheiro.") from exc


@api_router.post("/admin/upload-image")
async def admin_upload_image(
    file: UploadFile = File(...),
    _: str = Depends(get_current_admin),
):
    if (file.content_type or "").lower() not in ALLOWED_IMAGE_MIMES:
        raise HTTPException(status_code=422, detail="Formato inválido. Usa JPG, PNG, WEBP ou GIF.")
    content = await file.read()
    if not content or len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=422, detail="Ficheiro vazio ou acima do limite de 5 MB.")
    uploaded = await _upload_to_cloudinary(content, folder="loveletters/products", resource_type="image")
    return {
        "url": uploaded.get("secure_url"),
        "public_id": uploaded.get("public_id"),
    }


@api_router.post("/checkout/bank-transfer")
async def create_bank_transfer_order(request: Request):
    raw_payload = await parse_request_payload(request)
    if "items" not in raw_payload and isinstance(raw_payload.get("cartItems"), list):
        raw_payload["items"] = raw_payload["cartItems"]
    payload = CheckoutRequest(**raw_payload)
    if not payload.customer_email:
        raise HTTPException(status_code=422, detail="O e-mail do cliente é obrigatório.")

    cart = await calculate_cart(payload.items)
    submitted_shipping_address = normalize_shipping_address(
        payload.shipping_address or raw_payload.get("shipping_address"),
        payload.customer_name,
        payload.phone or raw_payload.get("phone"),
    )
    shipping_config = build_checkout_shipping_config(
        payload.shipping_country
        or raw_payload.get("shippingCountry")
        or (submitted_shipping_address or {}).get("country"),
        cart.subtotal,
    )
    if submitted_shipping_address:
        submitted_shipping_address.setdefault("country", shipping_config["shipping_country"])

    order_id = f"order_{uuid.uuid4().hex[:14]}"
    order_number = await generate_order_number()
    proof_token = secrets.token_urlsafe(24)
    now = now_iso()
    total = round(cart.subtotal + shipping_config["shipping_total"], 2)
    customer_phone = payload.phone or raw_payload.get("phone") or (submitted_shipping_address or {}).get("phone")

    order_doc = {
        "id": order_id,
        "order_number": order_number,
        "payment_method": "bank_transfer",
        "payment_status": "unpaid",
        "status": "awaiting_transfer_proof",
        "proof_token": proof_token,
        "items": cart.items,
        "subtotal": cart.subtotal,
        "shipping_total": shipping_config["shipping_total"],
        "total": total,
        "currency": cart.currency,
        "customer_email": str(payload.customer_email),
        "customer_name": payload.customer_name,
        "customer_phone": customer_phone,
        "customer": {
            "email": str(payload.customer_email),
            "name": payload.customer_name,
            "phone": customer_phone,
            "shipping_address": submitted_shipping_address,
        },
        "shipping_address": submitted_shipping_address,
        "shipping_country": shipping_config["shipping_country"],
        "shipping_method": shipping_config["shipping_method"],
        "shipping_note": shipping_config["shipping_note"],
        "unread": True,
        "created_at": now,
        "updated_at": now,
    }
    await db.orders.insert_one(sanitize_for_mongo(order_doc))

    frontend_url = os.environ.get("FRONTEND_URL", "https://weloveloveletters.netlify.app").rstrip("/")
    proof_page_url = f"{frontend_url}/success?order_id={order_id}&token={proof_token}"
    iban_info = BANK_TRANSFER_IBAN or f"(solicitar via {CONTACT_EMAIL})"

    customer_intro = (
        "Obrigada pela sua encomenda na Love Letters!\n\n"
        "Para concluirmos e iniciarmos a produção (5–10 dias úteis), efectue a transferência bancária com os seguintes dados:\n"
        f"- Titular: {BANK_TRANSFER_HOLDER}\n"
        f"- IBAN: {iban_info}\n"
        f"- Valor: {format_money(total, cart.currency)}\n"
        f"- Descrição / Referência: {order_number}\n\n"
        f"Envie o comprovativo directamente aqui: {proof_page_url}\n"
        f"(ou em resposta para {CONTACT_EMAIL})."
    )
    await enqueue_email(
        str(payload.customer_email),
        f"Dados de transferência — Encomenda {order_number}",
        build_order_email_body(order_doc, customer_intro, include_tracking=False),
        reply_to=CONTACT_EMAIL,
        context={"kind": "bank_transfer_instructions", "order_id": order_id},
    )
    await notify_admin_order(order_doc, f"Nova encomenda (Transferência Bancária) {order_number}")

    return {
        "order_id": order_id,
        "order_number": order_number,
        "proof_token": proof_token,
        "status": "awaiting_transfer_proof",
        "payment_method": "bank_transfer",
        "subtotal": cart.subtotal,
        "shipping_total": shipping_config["shipping_total"],
        "total": total,
        "currency": cart.currency,
        "bank_transfer": {
            "iban": BANK_TRANSFER_IBAN,
            "holder": BANK_TRANSFER_HOLDER,
            "reference": order_number,
        },
    }


@api_router.post("/orders/{order_id}/transfer-proof")
async def upload_transfer_proof(
    order_id: str,
    request: Request,
    token: str = Form(...),
    file: UploadFile = File(...),
):
    client_ip = (request.client.host if request.client else "unknown") or "unknown"
    _enforce_rate_limit(_PROOF_RATE_BUCKETS, client_ip, limit=10, window_seconds=300)

    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Encomenda não encontrada.")

    stored_token = order.get("proof_token") or ""
    if not stored_token or not secrets.compare_digest(token.strip(), stored_token):
        raise HTTPException(status_code=403, detail="Token de encomenda inválido.")

    if (file.content_type or "").lower() not in ALLOWED_PROOF_MIMES:
        raise HTTPException(status_code=422, detail="Formato inválido. Envia PDF, JPG, PNG ou WEBP.")

    content = await file.read()
    if not content or len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=422, detail="Ficheiro vazio ou acima do limite de 5 MB.")

    uploaded = await _upload_to_cloudinary(content, folder="loveletters/proofs", resource_type="auto")
    proof_url = uploaded.get("secure_url")
    now = now_iso()

    await db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "transfer_proof_url": proof_url,
            "transfer_proof_filename": file.filename or "comprovativo",
            "transfer_proof_uploaded_at": now,
            "status": "proof_submitted",
            "unread": True,
            "updated_at": now,
        }},
    )

    order_number = order.get("order_number") or order_id
    await enqueue_email(
        unique_recipients(ORDERS_NOTIFY_EMAIL, CONTACT_EMAIL),
        f"[Comprovativo recebido] Encomenda {order_number}",
        f"O cliente submeteu o comprovativo de transferência para a encomenda {order_number}.\n\n"
        f"Cliente: {order.get('customer_name') or ''} ({order.get('customer_email') or ''})\n"
        f"Valor: {format_money(order.get('total'), order.get('currency', 'eur'))}\n"
        f"Ver comprovativo: {proof_url}\n\n"
        "O comprovativo também já se encontra disponível no backoffice.",
        context={"kind": "transfer_proof_uploaded", "order_id": order_id},
    )

    return {
        "success": True,
        "order_id": order_id,
        "order_number": order_number,
        "status": "proof_submitted",
        "transfer_proof_url": proof_url,
    }

# ===========================================
# ROUTER
# ===========================================

app.include_router(api_router)


# ===========================================
# MAIL OUTBOX WORKER — startup & shutdown
# ===========================================

@app.on_event("startup")
async def _start_mail_outbox_worker() -> None:
    try:
        await db.mail_outbox.create_index(
            [("status", 1), ("next_attempt_at", 1)],
            name="status_next_attempt",
        )
        await db.mail_outbox.create_index([("id", 1)], unique=True, name="id_unique")
    except Exception as exc:
        logger.warning("Could not create mail_outbox indexes: %s", exc)

    # Best-effort indexes on hot lookup paths. Wrapped per-call so a single
    # failure (e.g. legacy duplicate) doesn't block the others.
    hot_indexes = [
        ("orders", [("id", 1)], {"unique": True, "name": "id_unique"}),
        ("orders", [("stripe_session_id", 1)], {"name": "stripe_session_id", "sparse": True}),
        ("orders", [("order_number", 1)], {"name": "order_number", "sparse": True}),
        ("orders", [("created_at", -1)], {"name": "created_at_desc"}),
        ("orders", [("archived", 1), ("created_at", -1)], {"name": "archived_created"}),
        ("contacts", [("id", 1)], {"unique": True, "name": "id_unique"}),
        ("contacts", [("archived", 1), ("created_at", -1)], {"name": "archived_created"}),
        ("products", [("id", 1)], {"unique": True, "name": "id_unique"}),
        ("products", [("category", 1), ("subcategory", 1)], {"name": "category_subcategory"}),
        ("products", [("is_bundle", 1)], {"name": "is_bundle", "sparse": True}),
    ]
    for collection_name, keys, kwargs in hot_indexes:
        try:
            await db[collection_name].create_index(keys, **kwargs)
        except Exception as exc:
            logger.warning("Could not create index on %s %s: %s", collection_name, keys, exc)

    app.state.outbox_worker_task = asyncio.create_task(_outbox_worker_loop())


@app.on_event("shutdown")
async def _stop_mail_outbox_worker() -> None:
    task = getattr(app.state, "outbox_worker_task", None)
    if task and not task.done():
        task.cancel()
        try:
            await task
        except (asyncio.CancelledError, Exception):
            pass


# ===========================================
# SECURITY HEADERS
# ===========================================

class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        return response


app.add_middleware(SecurityHeadersMiddleware)


def _is_origin_allowed(origin: Optional[str]) -> bool:
    if not origin:
        return False
    if CORS_ALLOW_ALL:
        return True
    if origin.rstrip("/") in _build_allowed_origins():
        return True
    return bool(re.fullmatch(ALLOWED_ORIGIN_REGEX, origin))


def _cors_headers_for(request: Request) -> Dict[str, str]:
    origin = request.headers.get("origin")
    if not _is_origin_allowed(origin):
        return {}
    return {
        "Access-Control-Allow-Origin": origin,
        "Vary": "Origin",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "*",
    }

@app.exception_handler(RequestValidationError)
async def _validation_error_handler(request: Request, exc: RequestValidationError):
    """Return Pydantic validation errors as 422 WITH the proper CORS headers,
    otherwise the browser surfaces a generic CORS error and the frontend
    cannot show the user what was wrong with their input."""
    response = JSONResponse(
        status_code=422,
        content={"detail": exc.errors(), "body": exc.body if hasattr(exc, "body") else None},
    )
    for header, value in _cors_headers_for(request).items():
        response.headers[header] = value
    return response


@app.middleware("http")
async def unhandled_error_middleware(request: Request, call_next):
    try:
        return await call_next(request)
    except (HTTPException, StarletteHTTPException) as exc:
        response = JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
        for h, v in _cors_headers_for(request).items():
            response.headers[h] = v
        return response
    except Exception as exc:
        logger.exception("Unhandled API error on %s: %s", request.url.path, exc)
        response = JSONResponse(status_code=500, content={"detail": "Internal server error"})
        for h, v in _cors_headers_for(request).items():
            response.headers[h] = v
        return response