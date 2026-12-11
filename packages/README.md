# Packages

Plugins that are published to a registry live here, one folder per package.

| Folder | Target | Published to |
| --- | --- | --- |
| `openclaw-provider/` | [OpenClaw](https://github.com/openclaw/openclaw) | ClawHub (`@openlux/openclaw-provider`) |
| `dsh-provider/` | [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | npm (`@openlux/dsh-provider`), listed in awesome-dsh-plugin |
| `shared/` | Constants, default model list and helpers used by both plugins | Not published; bundled into each plugin |

The two plugins are work in progress.

## Shared code

`shared/` holds what both plugins need, so it is written once:

- the API origin (`https://api.openlux.ai`), the `OPENLUX_API_KEY` variable and the three API formats (Chat Completions, Responses, Anthropic Messages);
- key and URL checks (https only, a pasted `Bearer ` prefix is removed);
- the default model list in `shared/models.json`, generated from the public OpenLux catalog with `npm run sync-models`;
- `fetchAvailableModels`, which asks `GET /v1/models` which models the user's key can call.

