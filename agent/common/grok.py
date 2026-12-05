"""One place for the xAI (Grok) client. Reads XAI_API_KEY and model names from the environment or .env."""
from __future__ import annotations

import os

from agent.common import db

try:
    from dotenv import load_dotenv
    load_dotenv(db.ROOT / ".env")
except ImportError:
    pass


def model(kind: str = "text") -> str | None:
    """kind: text (chat, report reading) or vision (scanned pages). Text falls back to the vision model."""
    if kind == "vision":
        return os.environ.get("GROK_VISION_MODEL")
    return os.environ.get("GROK_TEXT_MODEL") or os.environ.get("GROK_VISION_MODEL")


def ready(kind: str = "text") -> bool:
    return bool(os.environ.get("XAI_API_KEY") and model(kind))


def client():
    from openai import OpenAI
    if not os.environ.get("XAI_API_KEY"):
        raise RuntimeError("Set XAI_API_KEY (see .env.example).")
    return OpenAI(api_key=os.environ["XAI_API_KEY"], base_url=os.environ.get("XAI_BASE_URL", "https://api.x.ai/v1"))
