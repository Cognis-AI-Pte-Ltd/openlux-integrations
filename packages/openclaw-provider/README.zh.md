# OpenClaw 的 OpenLux 模型插件

[English](README.md)

在 [OpenClaw](https://openclaw.ai) 里用一个 [OpenLux](https://www.openlux.ai/?channel=c_fq4uysaz&utm_source=openclaw) Key 调用 Claude、GPT、Gemini、DeepSeek 等模型。插件会实时读取你的 Key 能调用的对话模型。

## 安装

需要 OpenClaw `2026.12.7` 或更新版本（旧版本先运行 `openclaw update`）。

```bash
openclaw plugins install @openlux/openclaw-provider
openclaw gateway restart
```

安装时 OpenClaw 会让你确认插件权限（脚本里加 `--accept-capabilities`）。

## 设置 Key

先在 <https://www.openlux.ai/?channel=c_fq4uysaz&utm_source=openclaw> 创建 Key，然后在 `openclaw onboard` 里选 **OpenLux API key**，或者不经提示直接传入：

```bash
openclaw onboard --non-interactive --accept-risk \
  --auth-choice openlux-api-key \
  --openlux-api-key sk-your-openlux-key
```

也可以在启动 OpenClaw 前设置环境变量：

```bash
export OPENLUX_API_KEY=sk-your-openlux-key
```

然后选择模型：

```bash
openclaw models list --provider openlux
openclaw models set openlux/claude-sonnet-5-5
```

## 模型

启动时插件用你的 Key 读取 `GET https://api.openlux.ai/v1/models`，只列出其中的对话模型（图像、视频、音频、向量模型不列）。读不到时（没网、Key 存在密钥库里、网关出错），改为列出内置的常用模型，具体错误由请求本身报告。

每个模型走适合它的接口：

| 模型 | 接口 | 地址 |
| --- | --- | --- |
| 支持 Anthropic Messages 的 `claude-*` | Anthropic Messages | `https://api.openlux.ai` |
| 厂商用 Responses 接口、且 OpenLux 也支持的 GPT 模型 | OpenAI Responses | `https://api.openlux.ai/v1` |
| 其余模型 | OpenAI Chat Completions | `https://api.openlux.ai/v1` |

思考档位、输出上限和接口细节取自构建本插件时那一版 OpenClaw 自带的厂商模型条目，且只在模型走该厂商接口时使用。没有厂商条目的模型按最保守的方式提供：只收文本、不提供思考档位、上下文 128K。

## 为什么价格显示 0

OpenLux 按账户计费，价格随账户分组不同、也会调整，所以插件把所有价格报为 0，并让 OpenClaw 不套用厂商官网价，OpenClaw 里 OpenLux 的用量不显示费用。实际用量和费用请在 OpenLux 控制台查看。

## 配置

| 设置 | 默认值 | 作用 |
| --- | --- | --- |
| `OPENLUX_API_KEY` | — | API Key（没在 onboard 时保存的话） |
| `OPENLUX_BASE_URL` | `https://api.openlux.ai` | API 地址，例如代理。只能 https（localhost 可用 http），末尾带 `/v1` 也可以 |
| `models.providers.openlux.baseUrl` | — | 同 `OPENLUX_BASE_URL`，写在 OpenClaw 配置里，优先级更高 |

## 许可

MIT
