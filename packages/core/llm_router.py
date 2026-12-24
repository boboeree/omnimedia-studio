"""Unified OpenAI-compatible LLM router reading configuration from SQLite settings."""

from __future__ import annotations

import json
import os
import re
from typing import Any

import httpx

from .database import get_setting

_PROVIDER_DEFAULTS: dict[str, tuple[str, str]] = {
    "openai": ("https://api.openai.com/v1", "gpt-4o-mini"),
    "openai_compatible": ("https://api.openai.com/v1", "gpt-4o-mini"),
    "deepseek": ("https://api.deepseek.com/v1", "deepseek-chat"),
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash"),
    "qwen": ("https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-plus"),
    "siliconflow": ("https://api.siliconflow.cn/v1", "Qwen/Qwen2.5-72B-Instruct"),
    "ollama": ("http://127.0.0.1:11434/v1", "qwen2.5:14b"),
}


def _strip_code_fence(text: str) -> str:
    cleaned = text.strip()
    match = re.match(r"^```(?:json)?\s*\n(.*?)\n```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if match:
        return match.group(1).strip()
    return cleaned


def _extract_json(text: str) -> Any:
    cleaned = _strip_code_fence(text)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    for open_ch, close_ch in (("{", "}"), ("[", "]")):
        start = cleaned.find(open_ch)
        end = cleaned.rfind(close_ch)
        if start != -1 and end > start:
            try:
                return json.loads(cleaned[start : end + 1])
            except json.JSONDecodeError:
                continue
    return None


def resolve_llm_config() -> dict[str, str]:
    """Resolve effective LLM provider endpoint, model, and API key from settings or env."""
    provider = (get_setting("llm_provider", "openai_compatible") or "openai_compatible").strip().lower()
    default_base, default_model = _PROVIDER_DEFAULTS.get(provider, _PROVIDER_DEFAULTS["openai_compatible"])

    base_url = (get_setting("llm_base_url", "") or os.getenv("LLM_BASE_URL", "") or os.getenv("OPENAI_BASE_URL", "")).strip()
    if not base_url and provider in _PROVIDER_DEFAULTS:
        # Only use default endpoint automatically when an API key or local Ollama provider is set
        base_url = default_base

    api_key = (
        get_setting("llm_api_key", "")
        or os.getenv("LLM_API_KEY", "")
        or os.getenv("OPENAI_API_KEY", "")
        or os.getenv("DEEPSEEK_API_KEY", "")
        or os.getenv("GEMINI_API_KEY", "")
    ).strip()

    model = (get_setting("llm_model", "") or os.getenv("LLM_MODEL", "") or default_model).strip()
    return {
        "provider": provider,
        "base_url": base_url.rstrip("/"),
        "model": model,
        "api_key": api_key,
    }


def is_llm_configured() -> bool:
    """Return True if an LLM call can be attempted (key set or local Ollama endpoint configured)."""
    cfg = resolve_llm_config()
    if cfg["provider"] == "ollama" and cfg["base_url"]:
        return True
    if cfg["base_url"].startswith(("http://127.0.0.1", "http://localhost")) and cfg["base_url"]:
        return True
    return bool(cfg["base_url"] and cfg["api_key"])


def call_llm(
    prompt: str,
    system_prompt: str = "",
    json_mode: bool = False,
    max_tokens: int = 1800,
    temperature: float | None = None,
    timeout: float = 45.0,
) -> Any:
    """Call the configured OpenAI-compatible chat endpoint; return None gracefully if unconfigured or failing."""
    if not is_llm_configured():
        return None

    cfg = resolve_llm_config()
    endpoint = cfg["base_url"]
    if not endpoint.endswith("/chat/completions"):
        endpoint = f"{endpoint}/chat/completions"

    if temperature is None:
        try:
            temperature = float(get_setting("llm_temperature", "0.5") or 0.5)
        except ValueError:
            temperature = 0.5

    messages: list[dict[str, str]] = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": prompt})

    payload: dict[str, Any] = {
        "model": cfg["model"],
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    if json_mode and cfg["provider"] != "ollama":
        payload["response_format"] = {"type": "json_object"}

    headers = {"Content-Type": "application/json"}
    if cfg["api_key"]:
        headers["Authorization"] = f"Bearer {cfg['api_key']}"

    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(endpoint, json=payload, headers=headers)
            if resp.status_code >= 400 and json_mode and "response_format" in payload:
                # Some compatible endpoints reject response_format; retry once without it.
                payload.pop("response_format", None)
                resp = client.post(endpoint, json=payload, headers=headers)
            if resp.status_code >= 400:
                return None
            data = resp.json()
    except (httpx.HTTPError, ValueError, KeyError):
        return None

    choices = data.get("choices") if isinstance(data, dict) else None
    if not choices or not isinstance(choices, list):
        return None
    content = choices[0].get("message", {}).get("content", "")
    if not isinstance(content, str) or not content.strip():
        return None

    if json_mode:
        parsed = _extract_json(content)
        return parsed if parsed is not None else None
    return content.strip()
