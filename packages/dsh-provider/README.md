# @openlux/dsh-provider

English | [中文](README.zh.md)

[OpenLux](https://www.openlux.ai/?channel=c_ucdz5wxa&utm_source=deepseek-harness) model provider for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (dsh): adds OpenLux models to the DSH model picker.

OpenLux is an API gateway that serves Claude, GPT, Gemini, DeepSeek and other models through OpenAI- and Anthropic-compatible endpoints with one key.

## Install

Desktop app: **Plugins → Add plugin**, enter `@openlux/dsh-provider`.

Command line:

```sh
dsh plugin --profile web add @openlux/dsh-provider@0.1.0
```

Use `--profile tui` or `--profile headless` for those profiles. Install by package name, not by GitHub address: DSH offers updates only for plugins installed from npm.

Requires DSH `>=0.2.1-rc.1 <0.3.0`.

## Set your key

1. Open **Plugins → OpenLux**.
2. Paste your API key and click **Verify and save**. Keys start with `sk-` and are created in the [OpenLux console](https://www.openlux.ai/?channel=c_ucdz5wxa&utm_source=deepseek-harness).
3. In a conversation, click the model name at the bottom right of the composer and pick a model from the **OpenLux** group. No restart is needed.

The same field is in the OpenLux row of **Settings → Models**. The key is checked against OpenLux before it is saved and kept in the DSH credential store under `OPENLUX_DSH_API_KEY`; it is never written to a config file.

For headless or scripted use, set the key in the environment that starts DSH instead:

```sh
export OPENLUX_API_KEY=sk-your-openlux-key
```

## What it does

- **Models come from your key.** The list is read from `GET /v1/models`, so you see the chat models your key may use. It is cached for 10 minutes and kept on disk, so it is available at once after a restart.
- **Each model uses the protocol OpenLux serves it on.** Claude models go to `/v1/messages` (Anthropic Messages); GPT models go to `/v1/responses` when OpenLux serves them there; other chat models go to `/v1/chat/completions`.
- **Reasoning levels and context windows** follow the model catalog that ships with DSH (pi-ai) for the same model id, so a model behaves as it does on the built-in provider. Models the catalog does not know are offered as plain text models without reasoning levels; add them under `models` to say more.
- **Streaming, tool calls and reasoning replay** are handled by the pi-ai adapter that DSH itself ships.
- **Costs show as 0** in DSH usage views. Prices differ by account group and change over time, so they are not copied into the plugin; your OpenLux console shows what each request cost.

Embedding, image, video and audio models are not listed: this version covers chat models only.

The route is named `openlux-api`, so it never collides with the `openlux` route of the OpenLux desktop app. In the desktop app the plugin stays idle, because OpenLux is already built in.

## Configuration

Everything is optional. Override the plugin row in your profile's `cordis.patch.yml`:

```yaml
- id: openlux
  config:
    sites:
      openlux-api:
        models:                   # non-empty: serve exactly these models
          - id: some-new-model
            contextWindow: 256000
            input: [text, image]
            reasoningLevels: [off, low, high]
```

| Field | Default | Meaning |
|---|---|---|
| `sites.openlux-api.apiKeyEnv` | `OPENLUX_DSH_API_KEY` | Credential reference holding the key (`OPENLUX_API_KEY` in the environment is also read) |
| `sites.openlux-api.baseURL` | `https://api.openlux.ai` | API address; must be https |
| `sites.openlux-api.displayName` | `OpenLux` | Group heading in the picker |
| `sites.openlux-api.headers` | none | Extra HTTP headers |
| `sites.openlux-api.models` | `[]` | Empty serves every chat model your key can call; a list serves exactly those |
| `catalogTtlMs` | `600000` | How long a fetched model list is reused |
| `streamIdleTimeoutMs` | `300000` | Abort a stream that stays silent this long |
| `retryPolicy` | DSH default | Retry policy for model requests |

A model entry takes `id`, and optionally `name`, `contextWindow`, `maxTokens`, `input`, `reasoningLevels` and `api` (`openai-completions`, `anthropic-messages` or `openai-responses`).

## Development

The plugin lives in the [openlux-integrations](https://github.com/Cognis-AI-Pte-Ltd/openlux-integrations) monorepo. `npm run check` at the repository root runs the type check and unit tests; `npm run smoke:e2e -w @openlux/dsh-provider` installs the packed plugin into a real DSH against a local mock of the OpenLux API. Report security issues as described in [SECURITY.md](https://github.com/Cognis-AI-Pte-Ltd/openlux-integrations/blob/main/SECURITY.md).

Parts of the plugin are adapted from [@model-go/dsh-modelgo-provider](https://github.com/modelgo/dsh-modelgo-provider) (MIT); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
