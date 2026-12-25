# OpenLux provider for OpenClaw

[中文](README.zh.md)

Use [OpenLux](https://www.openlux.ai/?channel=c_fq4uysaz&utm_source=openclaw) models in [OpenClaw](https://openclaw.ai) with one API key: Claude, GPT, Gemini, DeepSeek and more. The plugin lists the chat models your key can call, read live from OpenLux.

## Install

Requires OpenClaw `2026.12.7` or newer (run `openclaw update` first on older hosts).

```bash
openclaw plugins install @openlux/openclaw-provider
openclaw gateway restart
```

OpenClaw asks you to confirm the plugin's capabilities during install (`--accept-capabilities` in scripts).

## Set your key

Create a key at <https://www.openlux.ai/?channel=c_fq4uysaz&utm_source=openclaw>, then pick **OpenLux API key** during `openclaw onboard`, or pass it without prompts:

```bash
openclaw onboard --non-interactive --accept-risk \
  --auth-choice openlux-api-key \
  --openlux-api-key sk-your-openlux-key
```

Or export it before starting OpenClaw:

```bash
export OPENLUX_API_KEY=sk-your-openlux-key
```

Then choose a model:

```bash
openclaw models list --provider openlux
openclaw models set openlux/claude-sonnet-5-5
```

## Models

On start the plugin reads `GET https://api.openlux.ai/v1/models` with your key and offers the chat models it returns; image, video, audio and embedding models are left out. If the list cannot be read (no network, key kept in a secret store, gateway error), a built-in list of popular models is offered instead, and requests report the real error.

Each model is sent on the API that suits it:

| Models | API | Base URL |
| --- | --- | --- |
| `claude-*` served on Anthropic Messages | Anthropic Messages | `https://api.openlux.ai` |
| GPT models whose vendor uses the Responses API, when OpenLux serves it | OpenAI Responses | `https://api.openlux.ai/v1` |
| Everything else | OpenAI Chat Completions | `https://api.openlux.ai/v1` |

Thinking levels, output limits and wire details come from the vendor's own model entry in the OpenClaw release this plugin was built against, used only when the model goes out on that vendor's API. Models no vendor entry describes are offered plain: text input, no thinking levels, 128K context.

## Why prices show 0

OpenLux bills your account, not the client, and prices depend on your account group and change over time. The plugin therefore reports every price as 0 and tells OpenClaw not to borrow the vendors' list prices, so OpenClaw shows no cost for OpenLux usage. See your real usage and cost on the OpenLux console.

## Configuration

| Setting | Default | What it does |
| --- | --- | --- |
| `OPENLUX_API_KEY` | — | API key, if not stored during onboarding |
| `OPENLUX_BASE_URL` | `https://api.openlux.ai` | API address, e.g. a proxy. https only (http for localhost); a trailing `/v1` is accepted |
| `models.providers.openlux.baseUrl` | — | Same as `OPENLUX_BASE_URL`, set in the OpenClaw config; takes precedence |

## License

MIT
