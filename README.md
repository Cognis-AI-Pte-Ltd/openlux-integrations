# OpenLux Integrations

Official plugins and configs for using [OpenLux](https://openlux.ai) with open-source AI agent tools. One endpoint works with both the OpenAI and the Anthropic API formats.

> Work in progress. Nothing here is published yet.

## What's here

| Path | What it is |
| --- | --- |
| [`packages/openclaw-provider`](packages/) | Provider plugin for OpenClaw, published to ClawHub |
| [`packages/dsh-provider`](packages/dsh-provider) | Provider plugin for DeepSeek Harness, published to npm |
| [`packages/hermes-provider`](packages/hermes-provider) | Provider plugin for Hermes Agent, listed in the Hermes plugin catalog |
| [`examples/`](examples/) | Configs for Claude Code, Codex, OpenAI SDK and Anthropic SDK |

For the OpenLux MCP server, see [openlux-mcp](https://github.com/Cognis-AI-Pte-Ltd/openlux-mcp).

## Your API key

Create a key in the OpenLux console and put it in the `OPENLUX_API_KEY` environment variable. The plugins and examples read it from there; none of them ask you to paste the key into a config file that you might commit.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
