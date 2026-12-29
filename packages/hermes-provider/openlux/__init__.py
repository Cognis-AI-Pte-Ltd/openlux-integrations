"""OpenLux provider profile for Hermes Agent.

Registers OpenLux (https://www.openlux.ai) as a provider over its
OpenAI-compatible Chat Completions endpoint. Credential resolution, the
``/model`` picker, ``hermes doctor`` and the ``--provider`` flag all wire up
from the provider registry. The plugin is written against the public
``hermes_sdk`` surface only and touches no core files.

Two OpenLux-specific behaviours:

* The ``/v1/models`` catalog also lists image, video, speech and embedding
  models. Hermes is an agent, so the picker keeps only chat models OpenLux
  tags as tool-capable on the OpenAI-compatible route. When the catalog is
  unreachable, or the filter leaves nothing, it falls back to the generic
  unfiltered listing, so a degraded picker never becomes an empty one.
* Hermes' reasoning setting is sent as the top-level ``reasoning_effort``
  (``low`` / ``medium`` / ``high``). With no setting the field is omitted and
  the model's own default applies.

The catalog request carries the API key, so it never follows a redirect: a
3xx answer counts as an unreachable catalog and the key stays with
``api.openlux.ai``. ``/model --refresh`` drops the per-key catalog cache.

Maintained by OpenLux.
"""

from __future__ import annotations

import dataclasses
import hashlib
import json
import logging
import urllib.request
from typing import Any

from hermes_sdk import Plugin
from hermes_sdk.providers import ProviderProfile

logger = logging.getLogger(__name__)

PROVIDER_ID = "openlux"
API_KEY_ENV = "OPENLUX_API_KEY"
BASE_URL_ENV = "OPENLUX_BASE_URL"

OPENAI_BASE_URL = "https://api.openlux.ai/v1"
MODELS_URL = OPENAI_BASE_URL + "/models"
SIGNUP_URL = "https://www.openlux.ai/?channel=c_dn7wd0z8&utm_source=hermes-agent"

# The catalog tags each model with comma-separated capability labels.
# "工具" is the tool-calling label; the English spellings are accepted in case
# the catalog is localised later.
_TOOL_TAGS = frozenset({"工具", "tools", "tool", "function_calling"})
# Name of the OpenAI-compatible Chat Completions route in ``supported_endpoint_types``.
_CHAT_ROUTE = "openai"

# Effort levels the Chat Completions route accepts (measured on Claude, GPT,
# Gemini, DeepSeek and GLM models), and the ladder used to clamp other levels
# down to the nearest weaker one. Never escalates.
_WIRE_EFFORTS = ("low", "medium", "high")
_EFFORT_LADDER = ("minimal", "low", "medium", "high", "xhigh", "max")

# Per-key catalog cache. The catalog depends on the key's group, so entries are
# keyed by a hash of the key (the key itself is never stored).
_CATALOG_CACHE: dict[str, list[str]] = {}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Refuse every redirect: urllib then raises ``HTTPError`` for the 3xx answer.

    urllib would otherwise re-send the ``Authorization`` header to whatever
    host the ``Location`` names.
    """

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: D102
        return None


_CATALOG_OPENER = urllib.request.build_opener(_NoRedirect)


def _open_catalog(request: urllib.request.Request, timeout: float):
    """Open the credentialed catalog request without following redirects."""
    return _CATALOG_OPENER.open(request, timeout=timeout)


def _tags(entry: dict[str, Any]) -> set[str]:
    raw = entry.get("tags")
    if isinstance(raw, str):
        items = raw.split(",")
    elif isinstance(raw, list):
        items = [item for item in raw if isinstance(item, str)]
    else:
        return set()
    return {item.strip().lower() for item in items if item.strip()}


def _tool_capable(entry: dict[str, Any]) -> bool:
    """True for a chat model tagged as tool-capable on the Chat Completions route."""
    routes = entry.get("supported_endpoint_types")
    if not isinstance(routes, list) or _CHAT_ROUTE not in routes:
        return False
    return bool(_TOOL_TAGS & _tags(entry))


def _cache_key(api_key: str | None) -> str:
    return hashlib.sha256((api_key or "").encode()).hexdigest()


def _clamp_effort(effort: str) -> str | None:
    """Nearest supported level at or below *effort*; None when there is none."""
    if effort in _WIRE_EFFORTS:
        return effort
    if effort not in _EFFORT_LADDER:
        return None
    for level in reversed(_EFFORT_LADDER[: _EFFORT_LADDER.index(effort)]):
        if level in _WIRE_EFFORTS:
            return level
    return None


def _supported_kwargs(cls: type, kwargs: dict[str, Any]) -> dict[str, Any]:
    """Drop profile fields the installed Hermes build does not define.

    ``ProviderProfile`` gains fields over time; passing an unknown one raises
    ``TypeError`` at import and the provider silently fails to register.
    """
    try:
        known = {field.name for field in dataclasses.fields(cls)}
    except TypeError:  # pragma: no cover - non-dataclass profile base
        return dict(kwargs)
    dropped = sorted(set(kwargs) - known)
    if dropped:
        logger.debug("openlux: this Hermes build has no profile field(s) %s - skipping", ", ".join(dropped))
    return {key: value for key, value in kwargs.items() if key in known}


class OpenLuxProfile(ProviderProfile):
    """OpenLux gateway: tool-capable catalog filter and top-level reasoning_effort."""

    def fetch_models(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        timeout: float = 8.0,
    ) -> list[str] | None:
        """Tool-capable model ids from the OpenLux catalog.

        A caller ``base_url`` other than the default means the user pointed
        Hermes at a proxy, whose catalog is not ours to interpret, so the
        generic ``/models`` path handles it.
        """
        caller_base = (base_url or "").strip()
        if caller_base and caller_base.rstrip("/") != self.base_url.rstrip("/"):
            return super().fetch_models(api_key=api_key, base_url=base_url, timeout=timeout)

        key = _cache_key(api_key)
        cached = _CATALOG_CACHE.get(key)
        if cached is not None:
            return list(cached)

        models = self._fetch_tool_capable(api_key=api_key, timeout=timeout)
        if models:
            _CATALOG_CACHE[key] = models
            return list(models)
        return super().fetch_models(api_key=api_key, base_url=base_url, timeout=timeout)

    def _fetch_tool_capable(self, *, api_key: str | None, timeout: float) -> list[str] | None:
        request = urllib.request.Request(MODELS_URL)
        if api_key:
            request.add_header("Authorization", f"Bearer {api_key}")
        request.add_header("Accept", "application/json")
        try:
            with _open_catalog(request, timeout) as response:
                payload = json.loads(response.read().decode())
        except Exception as exc:
            logger.debug("fetch_models(openlux): catalog request failed: %s", type(exc).__name__)
            return None

        entries = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(entries, list):
            logger.debug("fetch_models(openlux): unexpected catalog shape")
            return None

        seen: set[str] = set()
        models: list[str] = []
        for entry in entries:
            if not isinstance(entry, dict) or not _tool_capable(entry):
                continue
            model_id = entry.get("id")
            if isinstance(model_id, str) and model_id and model_id not in seen:
                seen.add(model_id)
                models.append(model_id)
        if not models:
            logger.debug("fetch_models(openlux): catalog filtered to zero models")
            return None
        return models

    def invalidate_catalog_cache(self) -> None:
        """Drop the per-key catalog cache (``/model --refresh``, ``hermes model --refresh``)."""
        _CATALOG_CACHE.clear()

    def build_api_kwargs_extras(
        self, *, reasoning_config: dict | None = None, **context: Any
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """Map Hermes' reasoning setting to the top-level ``reasoning_effort``.

        Unset or disabled reasoning omits the field, leaving each model's own
        default in charge.
        """
        if not isinstance(reasoning_config, dict) or reasoning_config.get("enabled") is False:
            return {}, {}
        effort = str(reasoning_config.get("effort") or "").strip().lower()
        clamped = _clamp_effort(effort) if effort else None
        return ({}, {"reasoning_effort": clamped}) if clamped else ({}, {})


PROFILE_FIELDS: dict[str, Any] = {
    "name": PROVIDER_ID,
    "aliases": ("openlux-ai", "openlux.ai"),
    "display_name": "OpenLux",
    "description": "OpenLux — one key for Claude, GPT, Gemini, DeepSeek, GLM, Qwen and more (OpenAI-compatible)",
    "signup_url": SIGNUP_URL,
    "env_vars": (API_KEY_ENV, BASE_URL_ENV),
    "base_url": OPENAI_BASE_URL,
    "hostname": "api.openlux.ai",
    "auth_type": "api_key",
    "api_mode": "chat_completions",
    # OpenLux forwards OpenAI-style image parts to the upstream serving the model.
    "supports_vision": True,
    # Cheap and tool-capable: suits compression, titles and other auxiliary calls.
    "default_aux_model": "deepseek-v4.1-flash",
    # Shown only when the live catalog is unreachable.
    "fallback_models": (
        "claude-sonnet-5-6",
        "claude-opus-5-6",
        "gpt-6.2-sol",
        "gemini-3.5-flash",
        "deepseek-v4.1-flash",
        "glm-5.3",
        "qwen3.8-max",
        "kimi-k3",
    ),
}

openlux = OpenLuxProfile(**_supported_kwargs(OpenLuxProfile, PROFILE_FIELDS))

plugin = Plugin()
plugin.provider(openlux)
