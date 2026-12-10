# Security Policy

## Reporting a vulnerability

Please do not open a public issue for security problems.

Report them privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. We will reply there.

Useful details: which package or example, its version, the host tool and its version, the steps to reproduce, and what you expected to happen. Never include your API key or other secrets in a report.

## Scope

This repository holds plugins and configs that run on your own machine. Problems with the OpenLux service itself (website, API, billing) are also welcome through the same channel.

## How the plugins handle your key

- The key is read from the `OPENLUX_API_KEY` environment variable, or from the host tool's own secret store where it has one. It is never written to logs or tool output.
- The key is sent only to the configured OpenLux base URL, which must be `https://`.
- No file in this repository contains a real key. Examples use placeholders only.
