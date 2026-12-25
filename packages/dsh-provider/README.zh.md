# @openlux/dsh-provider

[English](README.md) | 中文

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）的 [OpenLux](https://www.openlux.ai/?channel=c_ucdz5wxa&utm_source=deepseek-harness) 模型提供商插件：把 OpenLux 的模型加进 DSH 的模型选择器。

OpenLux 是一个 API 网关，一把密钥就能通过 OpenAI 和 Anthropic 兼容接口调用 Claude、GPT、Gemini、DeepSeek 等模型。

## 安装

桌面应用：**插件 → 添加插件**，输入 `@openlux/dsh-provider`。

命令行：

```sh
dsh plugin --profile web add @openlux/dsh-provider@0.1.0
```

其他 profile 换成 `--profile tui` 或 `--profile headless`。请按包名安装，不要用 GitHub 地址：DSH 只给从 npm 安装的插件推送更新。

需要 DSH `>=0.2.1-rc.1 <0.3.0`。

## 设置密钥

1. 打开 **插件 → OpenLux**。
2. 粘贴 API 密钥，点 **验证并保存**。密钥以 `sk-` 开头，在 [OpenLux 控制台](https://www.openlux.ai/?channel=c_ucdz5wxa&utm_source=deepseek-harness) 创建。
3. 回到对话，点输入框右下角的模型名，在 **OpenLux** 分组里选一个模型。不用重启。

**设置 → 模型** 的 OpenLux 一行里也有同样的输入框。密钥保存前会先拿去 OpenLux 验证，保存在 DSH 的凭据库里（名字是 `OPENLUX_DSH_API_KEY`），不会写进配置文件。

无界面或脚本场景，也可以在启动 DSH 的环境里设置：

```sh
export OPENLUX_API_KEY=sk-your-openlux-key
```

## 功能

- **模型按你的密钥列出。** 列表取自 `GET /v1/models`，只显示这把密钥能用的对话模型。缓存 10 分钟并存到磁盘，重启后马上可用。
- **每个模型走 OpenLux 提供的协议。** Claude 走 `/v1/messages`（Anthropic Messages）；GPT 在 OpenLux 支持时走 `/v1/responses`；其他对话模型走 `/v1/chat/completions`。
- **思考档位和上下文长度** 按 DSH 自带的模型目录（pi-ai）里同名模型来定，和内置通道表现一致。目录里没有的模型按纯文本、不带思考档位提供，需要的话在 `models` 里补充。
- **流式输出、工具调用、思考回放** 由 DSH 自带的 pi-ai 适配器处理。
- **DSH 用量统计里花费显示为 0。** 不同分组价格不同、也会调整，所以插件里不写价格；每次请求花了多少，以 OpenLux 控制台为准。

向量、绘图、视频、音频模型不列出：这一版只支持对话模型。

路由名是 `openlux-api`，不会和 OpenLux 桌面端自带的 `openlux` 路由冲突。在 OpenLux 桌面端里插件不会启用，因为桌面端已经内置了 OpenLux。

## 配置

全部可选。在 profile 的 `cordis.patch.yml` 里覆盖插件这一行：

```yaml
- id: openlux
  config:
    sites:
      openlux-api:
        models:                   # 不为空时只提供这些模型
          - id: some-new-model
            contextWindow: 256000
            input: [text, image]
            reasoningLevels: [off, low, high]
```

字段说明见 [英文 README](README.md#configuration)。

## 开发

插件放在 [openlux-integrations](https://github.com/Cognis-AI-Pte-Ltd/openlux-integrations) 仓库里。根目录 `npm run check` 跑类型检查和单元测试；`npm run smoke:e2e -w @openlux/dsh-provider` 会把打好的包装进真实的 DSH，对着本地模拟的 OpenLux 接口跑一遍。安全问题请按 [SECURITY.md](https://github.com/Cognis-AI-Pte-Ltd/openlux-integrations/blob/main/SECURITY.md) 报告。

部分代码改编自 [@model-go/dsh-modelgo-provider](https://github.com/modelgo/dsh-modelgo-provider)（MIT），见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
