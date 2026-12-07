# 语音通话配置教程（推荐 OpenRouter Fish Audio）

RokBot 支持实时语音通话与语音输入，其中：
- **语音识别（ASR）**：将你的说话内容实时转为文字，发给当前 Bot 的大模型与工具链。
- **语音合成（TTS）**：将 Bot 回复按句流式合成为语音播报给客户端。

**推荐方案**：通过 **OpenRouter** 统一的 OpenAI 兼容接口接入 **Fish Audio** 语音模型（提供 `:free` 免费额度模型，只需一把 OpenRouter API Key 即可同时打通识别与合成，也支持随时切换付费通道）。

## 前置准备

1. **获取 OpenRouter API Key**：注册并登录 [OpenRouter](https://openrouter.ai/)，在 API Keys 页面生成一把 Key。
2. **挑选音色 ID**：打开 [Fish Audio 音色库](https://fish.audio/)，挑选任意喜欢的音色并打开其详情页，复制网页 URL 末尾的 **32 位十六进制音色 ID**（例如 `7f92f8afb8ec43bf81429cc1c9199cb1`），后续作为默认音色或候选音色使用。

## 第一步：配置语音识别（ASR）

打开 Host 管理后台 → 左侧菜单 **「语音」** → **「语音识别」**：

| 表单项 | 推荐填写值 | 说明 |
| --- | --- | --- |
| 启用语音识别 | 开启 | 开启后语音输入与实时通话才可用 |
| 服务 | `OpenAI 兼容` | 走 OpenAI `/audio/transcriptions` 协议 |
| 接口地址 | `https://openrouter.ai/api/v1/audio/transcriptions` | OpenRouter 音频转录接口 |
| API Key | 你的 OpenRouter API Key | 写入后仅后台保存、不回显 |
| 模型 | `fish-audio/transcribe-2-pro:free` | 免费通道；如遇限流可改为付费 `fish-audio/transcribe-2-pro` 或 `fish-audio/transcribe-1` |
| 识别语言 | `zh`（或留空自动检测） | 中文场景建议填 `zh` 提高稳定性 |

点击 **「保存」**，然后在下方 **「测试识别」** 中上传一段短音频（WAV / MP3 / M4A / WebM），点击 **「开始识别」**，确认能正确返回识别文本。

## 第二步：配置语音通话（TTS）与默认音色

在同一个 **「语音」** 页面向下滚动到 **「语音通话」** 与 **「默认音色」**：

| 表单项 | 推荐填写值 | 说明 |
| --- | --- | --- |
| 启用语音通话 | 开启 | 使用当前 Bot 的模型、上下文与工具 |
| 合成服务 | `OpenAI 兼容` | 走 OpenAI `/audio/speech` 协议 |
| 接口地址 | `https://openrouter.ai/api/v1/audio/speech` | OpenRouter 语音合成接口 |
| API Key | 填入同一个 OpenRouter API Key | 注：仅 `Fish Audio` 原生模式支持「使用识别服务的 API Key」开关，`OpenAI 兼容` 请直接粘贴 |
| 语音模型 | `fish-audio/s3-pro:free` | 免费通道；如需更高并发可改为付费 `fish-audio/s3-pro` 或 `fish-audio/s2-pro` |
| 语速 | `1×`（默认） | 通话时可在客户端按 Bot 实时调节（`0.5×–2.0×`） |
| 默认音色 | 32 位 Fish Audio 音色 ID | 填入前置准备中复制的音色 ID |

点击页面底部 **「保存」**，然后到 **「试听」** 区域点击 **「试听默认音色」**，确认可以正常生成并播放语音。

## 第三步：配置候选音色与客户端使用

- **多音色候选**：在 **「默认音色」** 下方可以添加多个常用音色（填写显示名称与对应的 32 位 Fish Audio 音色 ID，并可配置自动匹配的关键词和语言），保存后可逐条点击播放按钮试听。
- **开始语音通话**：在桌面端、Web 或 Android 客户端打开任意 Bot 对话，点击语音通话按钮即可开始实时对话；点击通话栏齿轮或进入 Bot 编辑页「语音通话」卡片，可按 Bot 独立切换音色与语速（下次回复立即生效）。

## 限流说明与替代方案

- **关于 OpenRouter `:free` 通道限流**：免费模型存在并发速率限制。`v2026.12.06` 起 Host 默认采用单并发顺延预取（`prefetch=1`）、合并后续分句与可中断的 HTTP 429 自动重试来降低限流卡顿；如果高频率通话仍偶发延迟，可将模型名末尾 `:free` 去掉切换为付费按量通道。
- **直连 Fish Audio 官方服务**：如果你持有 Fish Audio 官方 Key，识别「服务」与通话「合成服务」均选择 **「Fish Audio」**（默认地址分别为 `https://api.fish.audio/v1/asr` 与 `https://api.fish.audio/v1/tts`），合成侧可开启 **「使用识别服务的 API Key」**，并可直接在 **「默认音色」** 中点击 **「读取音色」** 搜索公开音色库。
