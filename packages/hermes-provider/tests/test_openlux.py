"""Unit tests for the OpenLux Hermes provider profile.

Run from a Hermes Agent >= 1.1.0 checkout's environment (the plugin imports
``hermes_sdk``), e.g. ``python -m pytest packages/hermes-provider/tests``.
"""

from __future__ import annotations

import importlib.util
import io
import json
import sys
from pathlib import Path

import pytest

PLUGIN_DIR = Path(__file__).resolve().parents[1] / "openlux"


def _load():
    spec = importlib.util.spec_from_file_location("openlux_hermes_plugin", PLUGIN_DIR / "__init__.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load()

CATALOG = {
    "data": [
        {"id": "claude-sonnet-5-6", "supported_endpoint_types": ["anthropic", "openai"], "model_type": "对话", "tags": "对话,识图,工具,1M"},
        {"id": "deepseek-v4.1-flash", "supported_endpoint_types": ["openai"], "model_type": "对话", "tags": "对话,工具,思考,1M"},
        {"id": "deepseek-v4.1-flash", "supported_endpoint_types": ["openai"], "model_type": "对话", "tags": "对话,工具"},
        {"id": "gpt-4o", "supported_endpoint_types": ["openai"], "model_type": "对话", "tags": "对话,识图"},
        {"id": "gemini-only-native", "supported_endpoint_types": ["gemini"], "model_type": "对话", "tags": "对话,工具"},
        {"id": "doubao-seedance-2-6", "supported_endpoint_types": ["Doubao video"], "model_type": "音视频", "tags": "视频,异步"},
        {"id": "list-tags", "supported_endpoint_types": ["openai"], "tags": ["chat", "Tools"]},
        {"id": "no-tags", "supported_endpoint_types": ["openai"]},
        "not-a-dict",
    ]
}


class _Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


@pytest.fixture(autouse=True)
def _clear_cache():
    plugin._CATALOG_CACHE.clear()
    yield
    plugin._CATALOG_CACHE.clear()


@pytest.fixture
def catalog(monkeypatch):
    calls = []

    def fake_urlopen(request, timeout=None):
        calls.append(request)
        return _Response(json.dumps(CATALOG).encode())

    monkeypatch.setattr(plugin.urllib.request, "urlopen", fake_urlopen)
    return calls


def test_profile_identity():
    profile = plugin.openlux
    assert profile.name == "openlux"
    assert profile.base_url == "https://api.openlux.ai/v1"
    assert profile.env_vars == ("OPENLUX_API_KEY", "OPENLUX_BASE_URL")
    assert profile.signup_url == "https://www.openlux.ai/?channel=c_dn7wd0z8&utm_source=hermes-agent"
    assert profile.api_mode == "chat_completions"
    assert profile.auth_type == "api_key"
    assert profile.default_aux_model in profile.fallback_models


def test_fetch_models_keeps_tool_capable_chat_models(catalog):
    models = plugin.openlux.fetch_models(api_key="sk-test")
    assert models == ["claude-sonnet-5-6", "deepseek-v4.1-flash", "list-tags"]
    request = catalog[0]
    assert request.full_url == "https://api.openlux.ai/v1/models"
    assert request.get_header("Authorization") == "Bearer sk-test"


def test_fetch_models_caches_per_key(catalog):
    first = plugin.openlux.fetch_models(api_key="sk-a")
    first.append("mutated")
    assert plugin.openlux.fetch_models(api_key="sk-a") == ["claude-sonnet-5-6", "deepseek-v4.1-flash", "list-tags"]
    assert len(catalog) == 1
    plugin.openlux.fetch_models(api_key="sk-b")
    assert len(catalog) == 2
    assert all("sk-" not in key for key in plugin._CATALOG_CACHE)


def test_fetch_models_falls_back_when_catalog_unreachable(monkeypatch):
    def boom(request, timeout=None):
        raise OSError("offline")

    monkeypatch.setattr(plugin.urllib.request, "urlopen", boom)
    sentinel = ["generic"]
    monkeypatch.setattr(plugin.ProviderProfile, "fetch_models", lambda self, **kw: sentinel)
    assert plugin.openlux.fetch_models(api_key="sk-test") == sentinel


def test_fetch_models_falls_back_when_filter_empty(monkeypatch):
    monkeypatch.setattr(
        plugin.urllib.request,
        "urlopen",
        lambda request, timeout=None: _Response(json.dumps({"data": [{"id": "x", "supported_endpoint_types": ["openai"]}]}).encode()),
    )
    monkeypatch.setattr(plugin.ProviderProfile, "fetch_models", lambda self, **kw: ["generic"])
    assert plugin.openlux.fetch_models(api_key="sk-test") == ["generic"]


def test_custom_base_url_defers_to_generic_listing(catalog, monkeypatch):
    seen = {}

    def generic(self, **kw):
        seen.update(kw)
        return ["proxy-model"]

    monkeypatch.setattr(plugin.ProviderProfile, "fetch_models", generic)
    assert plugin.openlux.fetch_models(api_key="sk-test", base_url="https://proxy.example.com/v1") == ["proxy-model"]
    assert seen["base_url"] == "https://proxy.example.com/v1"
    assert catalog == []


def test_default_base_url_with_trailing_slash_uses_filter(catalog):
    assert plugin.openlux.fetch_models(api_key="sk-test", base_url="https://api.openlux.ai/v1/")[0] == "claude-sonnet-5-6"


@pytest.mark.parametrize(
    ("config", "expected"),
    [
        (None, {}),
        ({}, {}),
        ({"enabled": False, "effort": "high"}, {}),
        ({"enabled": True, "effort": "low"}, {"reasoning_effort": "low"}),
        ({"enabled": True, "effort": "medium"}, {"reasoning_effort": "medium"}),
        ({"enabled": True, "effort": "high"}, {"reasoning_effort": "high"}),
        ({"enabled": True, "effort": "HIGH "}, {"reasoning_effort": "high"}),
        ({"enabled": True, "effort": "xhigh"}, {"reasoning_effort": "high"}),
        ({"enabled": True, "effort": "max"}, {"reasoning_effort": "high"}),
        ({"enabled": True, "effort": "minimal"}, {}),
        ({"enabled": True, "effort": "none"}, {}),
        ({"enabled": True, "effort": "bogus"}, {}),
        ({"enabled": True}, {}),
    ],
)
def test_reasoning_effort_mapping(config, expected):
    extra_body, top_level = plugin.openlux.build_api_kwargs_extras(reasoning_config=config, model="claude-sonnet-5-6")
    assert extra_body == {}
    assert top_level == expected


def test_supported_kwargs_drops_unknown_fields():
    kept = plugin._supported_kwargs(plugin.OpenLuxProfile, {"name": "x", "not_a_field": 1})
    assert kept == {"name": "x"}


def test_publishes_profile_through_sdk_plugin():
    from hermes_sdk import Plugin

    assert isinstance(plugin.plugin, Plugin)
    assert plugin.plugin.providers == (plugin.openlux,)
    assert plugin.openlux.display_name == "OpenLux"
