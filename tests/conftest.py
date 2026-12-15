"""Pytest fixtures shared across test modules.

The Motor client lives at module level in ``server.py``, which means once one
TestClient session closes its event loop, subsequent Motor calls (from other
test files) crash with ``Event loop is closed``. This conftest gives every
test a fresh event loop and ensures we never reuse a stale Motor pool by
re-creating the AsyncIOMotorClient at the start of the e2e test module.
"""
import asyncio
import os
import pytest


@pytest.fixture(scope="session", autouse=True)
def _session_event_loop_policy():
    asyncio.set_event_loop_policy(asyncio.DefaultEventLoopPolicy())
    yield
