# Contributing

Thanks for helping improve the OpenLux integrations. Bug reports, fixes and new integrations are welcome.

## Layout

- `packages/<name>/` — one folder per published plugin, each with its own `package.json`, README and tests.
- `examples/<tool>/` — copy-paste configs for tools that only need a base URL and a key.

Model names, base URLs and API formats should be defined once and shared, not copied into each package.

## Pull requests

- Keep each pull request to one change, and add or update tests for it.
- CI must pass. It includes a secret scan of the full history.
- Never commit a real API key, not even an expired one. Use `OPENLUX_API_KEY` and placeholders such as `sk-your-openlux-key`.
- Write README text in plain English.

## Reporting problems

Open an issue with the package or example, its version, the host tool and version, what you did, and what came back. For security problems, follow [SECURITY.md](SECURITY.md) instead.
