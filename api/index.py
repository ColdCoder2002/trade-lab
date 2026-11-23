"""Vercel entry point: every /api/* request is routed here (see vercel.json)."""

from backend.main import app

__all__ = ["app"]
