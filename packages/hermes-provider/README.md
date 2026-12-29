# OpenLux provider for Hermes Agent

[OpenLux](https://www.openlux.ai/?channel=c_dn7wd0z8&utm_source=hermes-agent) provider profile for
[Hermes Agent](https://github.com/NousResearch/hermes-agent).

Registers OpenLux as a provider over its OpenAI-compatible Chat Completions
endpoint, so it shows up in `hermes model`, `hermes setup`, `hermes doctor` and
the `--provider` flag like a built-in provider. The plugin uses only the
public `hermes_sdk` API and touches no core files. Requires Hermes Agent
1.1.0 or later.

## Install

```bash
hermes plugins install openlux
```

Or straight from this repository (`owner/repo/subdirectory` shorthand):

```bash
hermes plugins install Cognis-AI-Pte-Ltd/openlux-integrations/packages/hermes-provider/openlux
```

`hermes plugins install` takes a catalog name, a Git URL or `owner/repo`, not
a plain directory path. To install from a local clone, pass it as a `file://`
Git URL with the plugin directory after `#` (Hermes warns about `file://`
sources; the clone must have the change committed):

```bash
hermes plugins install "file:///path/to/openlux-integrations#packages/hermes-provider/openlux"
```

## Configure

Create an API key at <https://www.openlux.ai/console/token?channel=c_dn7wd0z8&utm_source=hermes-agent>, then:

```bash
export OPENLUX_API_KEY=sk-your-openlux-key
```

Pick OpenLux in `hermes model`, or select a model directly:

```bash
hermes --provider openlux --model claude-sonnet-5-6
```

Model ids are the plain OpenLux names (`claude-sonnet-5-6`, `gpt-6.2-sol`,
`gemini-3.5-flash`, `deepseek-v4.1-flash`, `glm-5.3`, `qwen3.8-max`). Browse
the live list at <https://www.openlux.ai/console/models?channel=c_dn7wd0z8&utm_source=hermes-agent>.

Optional: set `OPENLUX_BASE_URL` to route through your own proxy (defaults to
`https://api.openlux.ai/v1`).

## Behaviour

- **Tool-capable picker.** The OpenLux catalog also lists image, video, speech
  and embedding models. Hermes is an agent, so the picker keeps only chat
  models that OpenLux tags as tool-capable on the Chat Completions route. If
  the catalog is unreachable or the filter leaves nothing, the plugin falls
  back to the unfiltered `/v1/models` list. With `OPENLUX_BASE_URL` set to a
  proxy, the proxy's own `/models` list is used unfiltered.
- **Reasoning effort.** Hermes' reasoning setting is sent as the top-level
  `reasoning_effort` (`low` / `medium` / `high`; `xhigh` and `max` are clamped
  to `high`). With reasoning unset or turned off the field is omitted and the
  model's own default applies.

## What it touches

- Registers one `ProviderProfile` named `openlux` (aliases `openlux-ai`,
  `openlux.ai`).
- Reads `OPENLUX_API_KEY` / `OPENLUX_BASE_URL` through Hermes' credential
  routes.
- Sends your prompts, tool results and API key to `api.openlux.ai`, which
  forwards them to the upstream vendor serving the chosen model. Usage is
  billed to your OpenLux account.
- Makes one request to `https://api.openlux.ai/v1/models` to list models
  (cached per key for the session; `/model --refresh` or
  `hermes model --refresh` clears the cache). The request carries your key and
  never follows a redirect; a redirect is treated like an unreachable catalog.
- No files read or written, no shell commands, no telemetry.

## Development

The tests import `hermes_sdk`, so run them from a Hermes Agent (1.1.0 or
later) checkout's environment:

```bash
cd /path/to/hermes-agent
uv run --group dev python -m pytest /path/to/openlux-integrations/packages/hermes-provider/tests
uv run hermes plugins validate --require-sdk /path/to/openlux-integrations/packages/hermes-provider/openlux
```

## License

MIT
