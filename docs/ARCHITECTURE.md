# 技术文档

[English](ARCHITECTURE.en.md) · [部署手册](AI-INSTALL.md) · [兼容与重命名说明](REBRAND_COMPAT.md)

RokBot 的原理、各部分的实现、目录、测试与维护，以及已知限制。

## 原理

原版 Grok Bot 的服务端在官方云端，分两部分：Host 负责对话、调度 Agent 和保存记录；云电脑是一台 Linux 桌面，Agent 在上面实际操作。本项目把两部分都搬到你自己的机器上，尽量直接使用原版程序：

- **Host**：原版 Node.js 程序，只替换和官方服务绑定的部分，外面再加一层管理服务；
- **执行电脑**：官方 Linux 桌面镜像，原样运行在 Docker 里。也可以让 Agent 操作你自己的电脑；
- **客户端**：原版界面不变，补丁让它只连接你的 Host。

```mermaid
flowchart LR
  Win[Windows 客户端] --> Admin
  Mac[Mac 客户端] --> Admin
  iOS[iOS 客户端] --> Admin
  And[Android 客户端] --> Admin
  Web[网页版<br/>任何浏览器] --> Admin
  subgraph Host 容器
    Admin[管理服务 :8000<br/>登录 / 配对 / 配置 / 代理] --> Core[原版 Host 127.0.0.1:1340<br/>Agent / 工具 / 上下文]
    Core --> Adapter[模型适配层]
  end
  Adapter --> Model[你的模型接口<br/>Chat / Responses / Anthropic]
  Core --> Box[box 容器<br/>官方 Linux 桌面]
  Core -.经客户端反向连接.-> PC[你的 Mac / Windows 电脑]
  Admin --> Push[APNs / Bark]
  Admin <--> Tailcat[Tailcat 内置组网]
```

补丁工具从你提供（或自动下载）的原版文件里复制字节，加入本项目的修改，生成新的客户端或镜像。补丁只有「复制」和「新增」两种操作，每一段都校验原文件哈希，不反编译、不重写原版程序。

## 功能对照

🟢 保留原版　🔁 换成你自己的服务　⛔ 已关闭

| 功能 | 这里怎么做 | 你需要准备 |
| --- | --- | --- |
| 🔁 登录 | 不需要账号。管理页生成 6 位配对码，客户端输入 Host 地址和配对码 | — |
| 🔁 Host 和执行电脑 | Host 按服务器架构构建，执行桌面保持原版 | amd64 / arm64 Linux，amd64 桌面可独立部署 |
| 🔁 对话模型 | 多个模型服务和档案，三种接口格式；默认路由或单个 Bot 路由指定模型、思考强度和备用顺序 | 模型接口地址和 API Key |
| 🟢 电脑和浏览器操作、记忆、上下文压缩、定时任务、操作审批、人工接管 | 保留原版，改用你的模型和本地计时 | 操作电脑需要能看图的模型 |
| 🔁 自动审查 | 用你的模型判断操作能不能执行，规则可以自己写 | — |
| 🔁 演示任务（Teach a task） | 录制保留原版，整理成技能用你的模型 | 能看图的模型 |
| 🔁 操作你的电脑 | 经你的 Host，电脑不需要开放端口。Mac 支持命令与图形控制；Windows 支持本机命令 | Mac 或 Windows 客户端 |
| 🔁 Bot 资料库、用户资料、技能 | 保存在 Host 上；技能可以查看版本、对比和恢复 | — |
| 🔁 连接应用 | Host 自己的应用目录：代码应用、远程 MCP 或纯技能，支持 OAuth、API Key；Bot 也能自己写应用 | 应用自己的凭据 |
| 🔁 复杂编程 | 交给已连接的 Mac 或 Windows 上的 Codex，用这台电脑的 Codex 登录和模型 | 装好并登录 Codex CLI |
| 🔁 Bot 和技能分享、多 Bot 协作 | 发布到自己的 Host、导出 ZIP；把任务交给其他 Host 上的 Bot | 另一个 Host |
| 🔁 语音输入、实时通话 | Fish Audio、OpenAI 兼容的转写，或 Mac 本地模型；通话的识别和合成分别接你的服务（实验） | 语音服务 |
| 🔁 图片和视频生成 | OpenAI 兼容图片接口（按比例出图、参考图修图）、WaveSpeed 等 | 供应商的 Key |
| 🔁 联网搜索 | Claude 或 OpenAI Responses 自带的联网，或 DeepSeek、HTTP JSON 搜索服务 | 可选 |
| 🔁 手机推送 | iOS 用 APNs 或 Bark；Android App 自己保持连接；网页版在页面打开时用浏览器通知 | iOS 需要 Bark，或 Apple 开发者账号和 .p8 |
| 🔁 外网访问 | IP 地址、Tailscale、HTTPS 反向代理，或内置的 Tailcat | 视情况准备域名 |
| ⛔ 遥测、错误上报、自动更新 | 已关闭，补丁固定在支持的版本 | — |

未提供的原版功能：虚拟卡、外部消息草稿、产品反馈和通行密钥转发。

继承自上游自托管版本并演进的增强能力（出处与兼容说明见 [REBRAND_COMPAT.md](REBRAND_COMPAT.md#historical-attribution)）：应用（一个 JSON 文件，见[应用开发](#app-development)）、Webhook 触发任务、用量统计、提示词管理（可恢复原版）、按模型设置上下文、管理网页（中英文、深浅色、手机屏幕）、[分机部署](AI-INSTALL.md#split-host)和[卷备份恢复](AI-INSTALL.md#volume-recovery)。

## 各部分的实现

### Host 与管理服务

原版 Host 只替换了和官方服务绑定的四部分：身份验证、Agent 身份、模型调用和 MCP 配置；原版定时任务由官方后端触发，这里补上了本地计时。外面的管理服务负责管理员登录、设备配对、配置和推送，并把客户端请求转给原版 Host。

- **`host` 容器**：管理服务监听 8000，映射到宿主机 `${ROKBOT_LISTEN_ADDRESS:-127.0.0.1}:${ROKBOT_PUBLIC_PORT:-18080}`；原版 Host 只监听容器内的 `127.0.0.1:1340`。
- **`box` 容器**：官方 Linux 桌面，VNC 端口只在容器网络内可见。

| 数据 | 内容 |
| --- | --- |
| 卷 `host-data`（`/data`） | 管理员（`auth.json`）、设备、Bot、对话、用量和配置。模型 Key 在 `model.env`，联网在 `web-services.json`，图片在 `media.json` |
| `/data/setup-key` | 初始化码，初始化完成后自动删除 |
| 卷 `box-home`、`box-workspace` | 执行电脑的家目录和工作区 |

`.env` 里的 `ROKBOT_PUBLIC_URL` 是对外地址：客户端配对时校验地址是否一致，管理接口的 Origin 也以它为准，只能是整个域名或 IP，不能带路径。`TZ` 影响定时任务和用量统计。

管理接口：管理员密码用 scrypt 保存（12–128 位），登录后用 Cookie 会话；非 GET 请求必须带 `x-rokbot-csrf: 1`，带 `Origin` 时必须和对外地址一致；登录、初始化、模型测试按 IP 每分钟限 5 次；配对码 6 位、5 分钟有效、只能用一次，配对后设备拿到独立令牌，可在管理页吊销。`host/tools/host-admin.mjs` 在命令行完成初始化、配置并测试模型、生成配对码和查看状态。

「添加新设备」：已配对的设备用 `POST /local/pairing-codes` 给自己的账号生成同样的配对码（不能指定其他账号；每台设备、每个账号 10 分钟 10 次；设备被吊销或账号停用即作废），`GET /local/pairing-codes/<id>` 查是否已用，管理员开关在 `/admin/api/self-pairing`（`device-self-pairing.mjs`，见[客户端界面 §18](client-ux-v2.md)）。

[凭证保险箱](vault.md) 将 `box-env` 凭证卡片和管理员录入的值按条加密；主密钥单独存放，不进日常卷备份。P1 的 Box 环境变量注入仅用于过渡，不提供 Bot 之间的凭证隔离。

### 模型适配层

原版的模型请求发给官方分类器。本项目在 Host 发出请求前接手：把原版 Harness 的消息转换成三种接口之一，再把流式回复转换回原版格式。工具调用、子 Agent、上下文管理仍是原版逻辑。

| 文件 | 职责 |
| --- | --- |
| `host/runtime/model-session.mjs` | 入口，按 `apiFormat`（`openai` / `openai-responses` / `anthropic`）分派，负责主/备切换 |
| `host/runtime/model-routing.mjs` | 校验服务、档案和路由配置，解析默认或 Bot 路由及备用链 |
| `host/runtime/openai-chat.mjs` | Chat Completions（`/chat/completions`）。`[DONE]` 和 `finish_reason` 有一个就算结束；`stop` 但带了工具调用时照常执行；空参数只对没有必填参数的工具当 `{}` |
| `host/runtime/openai-responses.mjs` | Responses（`/responses`），无状态调用 |
| `host/runtime/anthropic-messages.mjs` | Messages，地址写根地址或 `/v1` 都可以 |
| `host/runtime/model-common.mjs` | SSE 解析、错误归一、图片和文件转换、推理来源标记、可选参数回退 |
| `host/runtime/model-policy.mjs` | 思考强度档位和各模型的参考档位表 |
| `host/server/models.mjs` | 保存配置、读取模型列表、连接测试（和正式对话走同一条代码路径） |

| 能力 | OpenAI Chat | OpenAI Responses | Anthropic Messages |
| --- | --- | --- | --- |
| 思考强度 | `reasoning_effort`；DeepSeek 另加 `thinking` 开关 | `reasoning.effort`，附推理摘要和加密推理 | Claude 4.6 起用自适应思考加 `output_config.effort`，更早的型号用思考预算 |
| 多轮推理接续 | 回传同一模型的 `reasoning_content` | `store: false`，回传加密推理 | 回传带签名的思考块 |
| 图片和文件 | 图片、PDF、文本文件 | 工具结果中带图，PDF | 工具结果中带图，PDF 和文本文档 |

- **思考强度**：`none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`，以及 `default`（不发送）。优先用接口 `/models` 返回的档位，没有时用内置参考表。
- **Bot 路由**：服务保存格式、地址和 Key；档案绑定服务、模型 ID、思考强度和上下文策略。单个 Bot 可定义主档案和最多 8 个备用档案，不调用 Jev；子代理继承父 Bot 的路由。Key 只写入私有 `model.env`。
- **主/备切换**：主模型尚未发出文字或工具调用时，402、408、429、5xx、网络错误或上游 I/O 空闲超时（默认 300 秒）转到下一个备用；Harness 自己还有 150 秒首字停滞超时，多数首字停滞会先由它结束本轮。400、认证错误和调用方取消不触发备用。只有明确的额度耗尽才跳过共用同一 Key 的备用。已经发出文字或工具调用后绝不切换，避免重复输出和工具副作用。
- **推理来源标记**：不同格式、不同服务商的推理互相读不了。每段推理在 `providerOptions.rokbot` 记下格式和服务 ID，回放时只交给同源的模型。
- **上下文容量**：只有服务商目录提供容量时才自动带入；未知模型为 `0`，不猜测。手动设置非零容量和摘要阈值会启用自动摘要。
- **可选参数回退**：服务商用 400 拒绝某个可选参数（例如 `reasoning.summary`、`max_tokens`）时，去掉它重试一次并在本次会话内记住，日志打印 `[model] … retrying without …`。
- **已知网关问题**：有的聚合网关用 Responses 格式转发 Claude 时，带工具就返回 `native_thinking_replay_mismatch`。Claude 请用 Anthropic 格式。

三种接口都只在收到完整终止标记后发布工具调用；中途 EOF、损坏编码和取消都按失败处理。

### 自动审查

Bot 做有风险的操作前，原版会问官方分类服务。这里改用你配置的模型判断，沿用原版的分类提示词和结果格式（`host/runtime/host-auto-review.mjs`）。模型不按格式回答时重试一次，仍失败才拒绝；每次失败都在日志里写 `Local auto-review failed: <原因>`。

### 联网与生成图片

原版的 `WebSearch`、`WebFetch`、`GenerateImage` 由 Host 提供，没有配置服务商时不会出现。

| 文件 | 作用 |
| --- | --- |
| `host/runtime/web-services.mjs` | 联网适配器：`anthropic-tools`（模型自带的 `web_search` / `web_fetch`）、`responses-search`（只能搜索）、`deepseek-tools`、`http-json` |
| `host/server/media-providers.mjs` | 图片适配器：`openai-images`、`wavespeed`、`http-json` |
| `host/runtime/media-services.mjs` | 生成任务记录、结果落盘、防止重复提交 |

本项目的修复：

- 开启思考的 Claude 不接受强制工具调用。`anthropic-tools` 收到这类 400 后改用自动调用，并对这个模型记住；
- 并行搜索里有一路返回 `max_uses_exceeded` 时，只要有一路成功就采用；
- 原版工具传 `aspect_ratio`，OpenAI 图片接口只认 `size`：Host 从模型参数定义的 `size` 列表选比例最接近的一项，没有列表时用 `1024x1024`、`1536x1024`、`1024x1536`；
- 带参考图时改为 multipart 请求 `/images/edits`。

图片模型可以在 `PUT /admin/api/media` 的 `models[].inputSchema` 里写参数定义：只有含 `images` 属性的模型才接收参考图；`size` 列表要同时有横版和竖版。联网和图片供应商的地址一律以 `/v1` 结尾，包括 `anthropic-tools`。

### 多条消息的送达顺序

原版要求 Bot 把回复拆成 2–4 条 `SendToUser`。本项目的模型层等整段回复结束才把工具调用交给 Harness（避免重试时重复执行），而可靠性层执行工具前要先写盘，几条消息同时启动时谁先写完谁先发。`host/runtime/reliability/tool-order.mjs` 按书写顺序让每条 `SendToUser` / `SendToAgent` 等上一条执行完，其他工具照常并行；前一条最多等 15 秒。并发回复用到同一个调用 ID 时，这条消息不参与排序，而不是让对话出错。

模型换了调用 ID 却要求重发上一条已成功送达的同样文本时，适配层以不可重试错误结束这一轮，不会重复发送。

### 执行电脑

直接使用官方 Linux 桌面镜像，Host 通过带认证的连接操作它，可以和 Host 同机，也可以放到另一台。让 Agent 操作你的电脑时，客户端主动连到 Host，你的电脑不需要开放端口。

Bot 的桌面（截屏、点按等屏幕工具和客户端的「电脑」画面）默认关闭：compose 把 `ROKBOT_REMOTE_BOX_DESKTOP` 默认成 `0`，运行时不给 Bot 屏幕工具，Host 把所有账号当作虚拟电脑权限已关闭（`virtualComputer: false`，过滤 `forever-box` 事件、拒绝 VNC 票据），`/local/features` 的 `interface.desktop: false` 让客户端隐藏「电脑」入口。`.env` 设为 `1` 恢复。终端和文件不受影响。

<a id="mac-client"></a><a id="windows-client"></a><a id="mac-客户端"></a><a id="windows-客户端本版本新增"></a>
### 桌面客户端（Mac 与 Windows）

原版桌面客户端是 Electron 应用。这里保留原版界面，重写负责连接和系统功能的主进程（`mac/clients/desktop/`，Mac 和 Windows 共用），让它只连接你的 Host。平台差异集中在 `platform.mjs`。复杂编程交给本机的 Codex。

- **Mac**：默认 ad-hoc 签名；要让 Agent 控制图形界面，需要用自己的证书签名（`--identity auto`），并授予辅助功能和屏幕录制权限。输出放在 `.noindex` 目录，避免 Spotlight 收录重复的 App。
- **Windows**：`windows/patchers/desktop/patch.mjs` 默认用 1.1.0 安装包，`--version 0.71.2` 改用回退版本，`--source` 可指定安装包、`app-64.7z` 或已安装目录（按大小和 SHA-256 识别版本）。从 NSIS 安装包取出 `app-64.7z`，用 Windows 自带的 `tar.exe`（Windows 10 用 7-Zip）解包，核对 `app.asar` 并回放 recipe；`--verify-only` 到此为止。生成时换入共用主进程，重打 ASAR，输出便携目录、便携 ZIP、安装包和 `*.patch.json`。改过的 `Grok Bot.exe` 不再带官方签名。
- **Windows 运行时**：关窗后留在托盘；通知用带 AppUserModelID 的开始菜单快捷方式；本机命令用 PowerShell 并打开 UTF-8 输出（从 Git Bash 启动会改变 `cmd /c` 参数，请从开始菜单启动）；委派用本机 `codex.exe`，结束时 `taskkill /T`。Windows 没有 Mac 的鼠标键盘组件。
- **1.1.0 接口**：preload 按 `desktop-mount`、`main`、`spotlight` 三条边声明方法，`local-services.mjs` 按边注册处理器；全局搜索由 `gateway.mjs` 转为 Host 的 `searchAgents` / `searchMedia`；听写把 16 kHz PCM 攒成 WAV 交给 Host 的 `/local/audio/transcriptions`。
- **recipe**：1.1.0 的 recipe 由 `windows/tools/desktop-recipes/build.mjs` 生成。`spec.mjs` 的每处修改以原文件里只出现一次的文本为锚点，追加的本项目代码在 `extensions/`；**客户端实际应用的是提交进仓库的 `*/patchers/desktop/recipes/*.gbp.gz`，不是 `spec.mjs`**：改完 `spec.mjs` 必须按四端重跑 `build.mjs`（`--target mac|windows|linux-x64|linux-arm64`，不带 `--check`），否则补丁打出来还是旧代码。生成时要用仓库 CI 的 Node 22（其 zlib 1.3.x）；用 Node 24（zlib 1.2.x）重压会让 recipe 字节全变。也正因如此，`spec.mjs` 里注入的代码只能引用同一语句之前的变量，否则会被后面的同名 `let` 遮蔽（见 issue #243）。`--check` 从官方安装包重新生成并逐字节比较。0.71.2 的 recipe 由 `windows/tools/port-desktop-recipes.mjs` 从同版本的 Mac recipe 对齐生成，供 Windows 回退使用。`mac/clients/desktop/*-settings-extension.js` 是 0.71.2 recipe 加进设置页的代码的源码。
- **安装器**：`windows/installer/` 用 Go 标准库把 `stub.exe`、便携 ZIP 和 32 字节尾部拼成按用户安装包，目标安装目录 `%LOCALAPPDATA%\Programs\RokBot`，支持 `/S`、`/D=目录`。重建 stub：在 `windows/installer/` 运行 `go build -trimpath -ldflags="-H=windowsgui -s -w" -o ../dist/installer/rokbot-setup-stub.exe .`；重建 Tailcat：`python host/network/build-tailcat.py --target windows-amd64 --output windows/dist/network`。

<a id="desktop-protocol"></a>
**共享协议**：

- `gateway.mjs` 每个端口只回应一次 v3 `ready`，版本不符就关端口；请求 ID 在端口内去重，取消只作用于该请求。
- `connection.mjs` 加密保存设备凭据，只在原 Host 地址或原 Tailcat 隧道重试，换地址须重新配对；请求不跟随重定向。
- `streams.mjs` 只有 `/events` 返回 200 和 `text/event-stream` 后才报告在线，重连带 `Last-Event-ID`。普通请求返回 401 时，先用 `/connect/status` 核对，只有它也返回 401 才要求重新配对；没有这个接口的旧 Host 照原来的方式弹出配对窗口。
- `client-persistence.mjs` 写入失败时保留原设置；文件损坏时改名为 `local-client-persistence.json.damaged-<时间>` 后按空数据继续。

<a id="android-客户端"></a><a id="android-client"></a>
### Android 客户端

RokBot 彻底舍弃了旧版「WebView 套壳 Windows 前端」的做法，改为直接对官方原生 Android React Native + Hermes 安装包（`.xapk` / `.apks` / `.apk`，对应官方包 `ai.x.grok.bot` / `co.anysphere.sand` `1.26.0` build `3212`）执行本地补丁，完整保留官方原生对话、语音通话、连接器市场与设置界面。

- **Split XAPK 合并与资源重建**（`android/patchers/xapk.mjs`、`arsc.mjs`）：纯 Node.js 解包官方 Split APK/XAPK/APKS，剥离 `libpairipcore.so`，合并 base、arm64-v8a 与密度/语言分包的 `resources.arsc` 与资源目录。
- **Pairip 防篡改中和**（`android/patchers/pairip-dex.mjs`、`pairip-elf.mjs`、`PairipVmBridge`）：在 DEX 与 ELF 层面中和 Google Play Pairip 完整性/授权校验，清理 `DT_NEEDED libpairipcore.so` 与固定 `.data` 加密区，并由 `AppComponentFactory` 接管原生初始化。
- **Hermes 字节码与 Companion DEX 注入**（`android/patchers/hermes.mjs`、`dex.mjs`、`android/companion/`）：核对 `android/recipes/manifest.json` 中的 HBC 指纹并应用 `recipes/*.gbp.gz` 字节补丁，注入编译好的 `android/bin/classes2.dex`（`bash android/companion/build.sh` 编译）。
- **原生运行时与 6 个 iOS 对齐模态页**（`android/companion/`）：
  - **网络拦截与语音**：`R8OkHttpHook` / `R8OkHttpInterceptor` / `LegacyOkHttpHook` / `NetworkInterceptor` 拦截遥测上报并重定向 API/WebSocket、`/aiserver.v1.GrokBotService/*`、`/aiserver.v1.AiService/TranscribeAudio` 等上游接口至自建 Host；`VoiceManager` 提供 24kHz PCM 与硬件 AEC/NS 支持。
  - **6 个原生模态页**：连接登录（`PairingActivity`，支持 6 位配对码、管理员密码、mDNS 局域网扫描与 Tailcat 隧道）、个人资料（`ProfileActivity`）、通知设置（`PushSettingsActivity`）、Bot 资料库（`LibraryActivity`）、Bot 电脑 noVNC（`ComputersActivity` / `ComputerViewerActivity`）与用量统计（`UsageActivity`）。
  - **Tailcat、分享与通知**：内嵌 16KB 页对齐 `android/bin/jniLibs/arm64-v8a/libgroktailcat*.so`（`TailcatBridge`）；`NotificationService` 常驻 SSE `/notifications/events` 并发送本地通知；`ShareTargetActivity` 支持系统分享上传；外部深链接 `rokbot-local://agent/<id>` 在原生边界规范化为官方 Hermes 可识别的内部链接（见 [REBRAND_COMPAT.md](REBRAND_COMPAT.md#category-b-mobile)）。
  - **凭据与签名**：设备令牌与 Tailcat 节点身份由 Android Keystore（AES-GCM）加密存储。`android/release/patch-android.mjs` 使用 `android/patchers/signing.mjs` 执行 16KB 对齐并完成 APK v2/v3 签名（目标密钥路径 `~/.rokbot-local/android-signing.json`；`android/bin/rokbot-native-base.apk` 仅用于离线补丁器测试基准）。

<a id="web-client"></a>
### 网页版

网页版在浏览器里运行官方桌面端渲染界面与独立浏览器桥接，已经完全从 `android/` 解耦。原来由桌面主进程提供的能力（接口转发、令牌保存、noVNC 注入）由 Host 与 `web/client/` 共同完成。使用说明见 [`web/README.md`](../web/README.md)。

**界面包**（`web/patchers/patch.mjs`）：通过 `windows/patchers/desktop/original.mjs` 从用户自行准备的官方 Windows 安装包提取渲染层（`supported.json` 默认 `1.1.0`，回退 `0.71.2`），应用 `web/patchers/renderer-patches.mjs` 的界面补丁，在界面入口的官方脚本前插入 `boot-data.js`、`compat.js`、`bridge.js`、`gateway.js`、`services.js`、`layout.js`、`web-shell.js`、样式与 Web App 清单，CSP 的 `frame-src` 加 `'self'`、`connect-src` 加 `wss:`。输出 ZIP 的第一项 `web-bundle.json`（`rokbot-web-bundle/v1`）列出其余文件的大小和 SHA-256。界面包含有官方界面，只装在用户自己的 Host 上，不进仓库、不进 Release。`--upload` 用 `upload.mjs` 登录管理 API、上传、启用后退出登录。

**Host 端**（`host/server/web-client.mjs`）：

- **安装**：按清单核对路径、大小和摘要，限制文件数和大小，解到旁边的目录后整体换入，任何一步失败都不动原包。
- **缓存**：补丁器在 Vite 原文件名下改写文件，同名资源在下一个界面包里可能是另外的内容。Host 因此把页面里的资源链接改成 `renderer/assets-<版本号>/`（按全部资源的内容算出），只有这条路径可长期缓存（`immutable`）。换包后保留上一份资源不同的界面包，打开在前的页面仍能加载自己的分块；再换一次时删除。
- **登录**：`/web/login` 是 Host 自己的页面（`public/web-login.*`）。`/web/api/pair` 用配对码创建 `platform: web` 的设备，令牌放进 `rokbot_web` Cookie（HttpOnly、SameSite=Strict，https 下加 Secure）。界面文件只提供给已登录的浏览器。
- **设备接口**：带 Cookie 的请求还必须带 `x-rokbot-web: 1` 且 Origin 同源。其他网站发这个头要经 CORS 预检，Host 从不放行，这是 SameSite 之外的第二道防线。`web` 设备没有桌面执行权限；撤销设备时一并吊销电脑画面票据、推送登记和已打开的连接。
- **电脑画面**：iframe 直接加载 Host 的 `/vnc/desktop/`、`/vnc/fork/`；Host 在 noVNC 页面插入取自界面包的桥接脚本（`vnc-bridge.js`）。

**浏览器层**（`web/client/`）：

- `boot-data.js`：准备语言、主题、设置和 `?agent=` 深链接（读取后从地址栏去掉）；iPhone 和 iPad 禁止缩放，避免点输入框时放大；Android 用 `interactive-widget=resizes-content`。
- `bridge.js`、`gateway.js`、`services.js`、`webview.js`、`layout.js`、`android.css`、`anchor-fallback.js`：在浏览器中模拟 Electron 的 `ipcRenderer`/`contextBridge`/`process` 与 `<webview>` 容器，并在窄屏下提供与官方手机端一致的自适应排版。
- `native.js`：原生接口的浏览器实现。设置存 localStorage，下载用 Blob 链接，外部链接开新标签页，收到 401 回到登录页；只连接提供页面的 Host。
- `web-shell.js`：浏览器的返回键和返回手势先交给桥接逐级返回；用 `visualViewport` 让键盘不挡输入框；页面打开时订阅通知事件，用浏览器通知提醒没在看的 Bot，按 ID 去重。
- `web.css`：整页不滚动，从主屏幕打开时留出安全区域。

`compat.js` 补齐旧浏览器缺失的 API 并在 Safari 缺少 `device-pixel-content-box` 时回退到 `content-box`；`bridge.js` 打开深链接或通知指向的 Bot 时，等界面列出 Bot 后再聚焦。http 的局域网地址不是安全上下文，麦克风、语音输入和通知只在 https 或 `localhost` 下可用。

<a id="ios-客户端"></a><a id="ios-client"></a>
### iOS 客户端

原版 iOS 客户端用 React Native 开发。这里写了一个注入的动态库（Objective-C，源码在 `ios/clients/ios/`，`build.py` 编译），把发往官方的请求转到你的 Host，再对 Hermes 字节码做少量固定修改。小组件、分享和通知三个扩展保留，使用独立的 Bundle ID。补丁输出未签名的 IPA，主应用和三个扩展都要自己签名（见 [`ios/README.md`](../ios/README.md)）。字节码补丁（`ios/recipes/ios/*.hbc.gbp.gz`）是上游作者生成的数据，修改字节码的过程没有附在上游仓库里。

<a id="voice"></a>
### 语音、推送和外网访问

- **实时通话**：保留原版通话界面，对话改成三步：识别服务转文字，当前 Bot 用自己的模型回答，合成服务读出来。
- **推送**：Host 可直接给 APNs 发通知（需要有推送权限的 Apple 开发者账号和 .p8 密钥），没有就用 Bark。
- **外网访问**：局域网、VPN、HTTPS 反向代理，或内置的 Tailcat。Tailcat 基于 Tailscale 的开源组网组件，内置在客户端、Host 和执行电脑里，复制连接链接或扫码即可连接，不需要 Tailscale 账号。

<a id="app-development"></a>
### 技能、应用、分享和协作

原版的技能目录、应用市场、Bot 发布和多 Agent 协作都依赖官方平台。这里在 Host 上各做了一份，沿用原版界面，数据来自你的 Host。代码应用和 Webhook 接入了原版的工具和自动任务。

开发时用一个 `rokbot-app` JSON 声明代码、远程 MCP 或技能，在管理页导入和授权。代码应用在执行电脑上运行，沿用该用户的文件和网络权限。完整格式与 OAuth 示例在 `host/server/application-guide.md`，这也是 Bot 写应用时读取的指南。

### 帮助中心与系统助手

配置了 `ROKBOT_HELP_*`（见 [部署指南 §5](deployment.md)）的 Host 给每个账号建一个「系统助手」。Host 服务的 `system-assistant.mjs` 按专家副本的办法（先登记主人，再用分享导入器创建，失败回滚）对账并把对应关系写进 `/data/system-assistants.json`；运行时的 `system-assistant.mjs` 读同一份文件：只给它挂 `search_help` 工具、在它自己的回合里加一段中文规则（`prompt-runtime.mjs`），并在核心的 `AgentLifecycle` 上拒绝删除和改名字/岗位/职责。运行时不能访问其他主机，`search_help` 经本机 `/internal/help/search`（内部令牌）由 Host 服务去查帮助中心。客户端头像菜单的「我要反馈/吐槽」用 `/local/help/ticket` 取带票据的窗口地址，`/local/help/unread` 取未读数（`help-center.mjs`）。

同一套地址和密钥下，Host 服务的 `help-cases.mjs` 主动给帮助中心送两样东西（约定见帮助中心的接口说明，帮助中心从不连 Host）：每 20 秒取 `/api/host/context-requests`，按用户原话在**该用户名下**的 Bot 里挑相关片段（中文 2–3 字 n-gram 重合，点名的 Bot、离现在近、附近出错加权，不调模型）连同最近的失败回给 `/api/host/context`；每天 01:30（Asia/Shanghai，按 Host 名错开 0–10 分钟）按规则挑前一天的失败（`help-cases-rules.mjs`：出错提示、30 分钟没回复、同一轮工具连续失败、Bot 说做不到、用户重复或说不对；学习期、用户取消、群里闲聊、系统助手如实说没找到都不算），同 Bot 同类 30 分钟内合并计数，交给 `/api/host/failure-cases`，进度在 `/data/help-cases.json`，失败 15 分钟重试、补最近 3 天。对话由 `transcript-reader.mjs` 在 worker 线程里**只读**打开各 Bot 的 `store.db`（WAL 下不阻塞运行时，按 seq 二分定位时间段、分批读，不整库加载），另读工具日志和用量账本里的取消记录。候选 Bot 只取运行时当前的名单（`hostCall('listAgents')`，删除后残留的目录或归属记录都不在名单上），归属按产品同一条规则 `TenantStore#canAccessAgent`：有归属记录按记录，没有记录的归主账号；归属指向已不存在账号的 Bot 不给任何人，停用或不存在的账号返回 `user-not-found`。名单取不到时脉络回 `read-failed`，每日案例不提交、稍后重试（不会当成“没有案例”）。文本出 Host 前先 `redact(text, { detect: true })` 再截断；保险箱不可用就不发原文（`redaction-unavailable`），日志不带对话内容。`ROKBOT_HELP_CASES=0` 关闭。

### 学徒的学习期

带岗位新建的普通 Bot 先进学习期（[client-ux-v2.md §17](client-ux-v2.md)）。运行时的 `apprentice-learning.mjs` 持有 `/data/apprentice-learning.json`：`local-onboarding.mjs` 在新建时记为学习中并压掉开场，`sendPrompt` 把学习期间的消息先存下再立刻回一句（不调模型），群里和主动巡检跳过它。Host 服务的 `apprentice-learning.mjs` 经 `localApplicationRpc`（`rokbot.apprentice.list|finish`）先做岗位资料（最多 60 秒）、写职责（`learning.mjs` 的 `memoryExtraction` 路由），再同时做知识库一次学习和从 GitHub 学技能，15 分钟为限；结束时运行时发总结并把存下的消息合成一轮。客户端用 `/local/apprentice-learning` 显示「学习中」。

从 GitHub 学技能在 Host 服务里做（`skill-learning.mjs`、`skill-safety.mjs`）：只请求 `api.github.com`、`raw.githubusercontent.com`、`old.reddit.com` 三个写死的域名，重定向每一跳都校验；公认仓库清单用 git tree API 每天列一次，存 `/data/skill-catalog.json` 全 Host 共用，不够时搜一次仓库。只取 SKILL.md 正文，不下载、不运行脚本或附件，同目录有代码的技能不选。静态检查和 `memoryExtraction` 模型复核都过、许可证允许改编才经 `importAgentWorkflowText` 装成该 Bot 自己的技能（不进 Host 公共技能），装过的记在 `/data/skill-learning.json`。可选的 `ROKBOT_GITHUB_TOKEN` 由 `index.mjs` 读出后从环境里删掉，运行时和 Bot 的盒子拿不到。管理页开关是 `/admin/api/skill-learning`。

## 目录与关键文件

| 路径 | 内容 |
| --- | --- |
| `host/deploy.py` | 对外部署入口：预检、初始化、启动、升级、备份、恢复。与容器内的 `host/deploy/` 不同 |
| `host/release/` | `build-docker.py` 下载校验原版并构建 `rokbot-host:local`；`patch-host.py`、`bytepatch.py` 应用 Host 补丁；`compose*.yaml`；`backup.py`；`platforms.py` 识别架构 |
| `host/recipes/host/` | 原版 Host、桌面和补丁的输入清单（`manifest.json`） |
| `host/server/` | 管理服务：认证、配对、推送、配置、网页版托管、管理网页（`public/`） |
| `host/runtime/` | 注入原版 Host 的运行时：模型适配层、联网与图片、自动审查、可靠性层（`reliability/`） |
| `host/deploy/` | 容器内的进程管理和独立执行节点 |
| `host/tools/host-admin.mjs` | 命令行管理 |
| `host/network/`、`host/bin/` | Tailcat 源码与构建脚本、预编译的 Linux 版 |
| `host/bench/` | 整机容量测量工具（见 `host/README.md`） |
| `assets/logo/` | RokBot 专属变形矢量图标（`rokbot-logo.svg`）、`generate_icons.py`、`manifest.json` 与全端图标资产 |
| `mac/clients/desktop/` | 桌面主进程，Mac 与 Windows 共用 |
| `mac/patchers/desktop/` | Mac 补丁、recipe 应用器、原版下载器（Windows 也用） |
| `windows/patchers/desktop/` | Windows 补丁：`patch.mjs`、`original.mjs`（解压官方安装包，网页版也用）、`inputs.mjs`（各版本输入）、`pe.mjs`、`recipes/`；`0.71.2/` 是回退版本 |
| `windows/tools/` | 1.1.0 recipe 生成工具 `desktop-recipes/`、同版本 recipe 移植、preload 检查 |
| `windows/installer/`、`windows/dist/` | 安装器源码，预编译的 Tailcat 和安装器 stub |
| `android/release/` | 原生 Android 补丁 CLI 入口（`patch-android.mjs`、`patch-android.py`）与增量更新工具（`delta-update.mjs`） |
| `android/patchers/` | 纯 Node AXML、ARSC、XAPK/APKS 合并、Pairip DEX/ELF 去校验、DEX/JNI、Hermes 补丁与 APK v2/v3 签名器 |
| `android/companion/`、`android/bin/` | 原生 Java Companion 源码（`build.sh` 编译为 `classes2.dex`）、16KB 对齐 Tailcat `.so` 与测试基准包 `rokbot-native-base.apk` |
| `android/recipes/`、`android/test-target/` | 官方 Android `1.26.0`（`3212`）输入指纹与 Hermes/Pairip 配方；轻量基准 APK 构建脚本 |
| `web/client/`、`web/patchers/` | 独立网页版的浏览器层与桥接脚本；界面包生成（`patch.mjs`、`output.mjs`、`renderer-patches.mjs`、`supported.json`、`zip.mjs`）和上传（`upload.mjs`） |
| `ios/` | `release/patch-ios.py` 补丁入口；`clients/ios/` 注入库源码 |
| `ci/` | 输入检查、共享签名（`release-sign.mjs`）、首页版本表、官方通道快照、发布打包与校验测试 |
| `*/recipes/`、`*/THIRD_PARTY/` | 补丁数据；第三方许可证 |

## Linux 部署要点

- 两种架构走同一套 Host 补丁。amd64 Host 保留原版镜像基底；ARM64 用 Node 22、锁定的 ARM 原生模块（`host/release/arm-runtime/`）和按架构编译的 Tailcat。官方桌面始终是 `linux/amd64`。
- ARM 同机先运行一个小型 amd64 容器做探针，失败时不下载大桌面；独立桌面模式下 ARM Host 不下载桌面。原版镜像只接受固定的摘要。
- 在 Windows 上检出的代码会丢掉可执行权限，所以 Dockerfile 复制 Tailcat 后会再 `chmod 755`。
- Docker 发布的端口不经过 ufw。需要限制访问时改 `ROKBOT_LISTEN_ADDRESS`，或在网络边界上限制。
- 备份期间会暂停容器，健康检查可能短暂失败。

<a id="capacity-evidence"></a>
**容量依据**：首页的最低（2 核 4 GB）和推荐（4 核 8 GB）配置来自 2C4G、4C8G 两台虚拟机从零部署后的功能测试（配对、附件、两轮真实对话、取消、重启后读回），以及作者生产实例约一周的实际占用（内存峰值 Host 0.9 GB、执行桌面 1.7 GB，镜像约 13 GB）。2C2G 两次限时测试都没通过。这些只说明个人或家庭使用够用；多客户端的持续负载没有测过。要测更高负载，用 `host/bench/` 在专用的非生产虚拟机上比较，方法见 [`host/README.md`](../host/README.md#capacity-benchmark)。

<a id="testing"></a>
## 测试与维护

需要 Node.js 22.12+、Python 3.10+。提交前核心自动化测试必须全部通过，每条单独运行：

```sh
node ci/check-inputs.mjs                     # 固定版本、补丁清单与预编译摘要
node --test ci/*.test.mjs                    # CI 工具与首页版本测试
python3 -I -B -S ci/test_release_packages.py # 发布打包规范测试
python3 -I -B -S ci/test_verify_release.py   # 发布包嵌套校验测试
node --test "host/tests/*.test.mjs"          # 服务端
node --test "windows/tests/*.test.mjs"       # Windows 客户端
node --test "mac/tests/*.test.mjs"           # Mac / 共用客户端
node --test android/patchers/patcher.test.mjs android/tests/*.test.mjs
node android/tests/runner.mjs                # Android MockHost 协议测试
node android/adversarial/run-adversarial.mjs # Android 对抗与 16KB 篡改测试
node --test "web/tests/*.test.mjs"           # 网页版
```

- Host 的网页版路由测试需要先执行 `npm ci --prefix host/server --omit=dev --ignore-scripts`，否则这一项跳过。
- 在 Git Bash 里运行 Host 测试时，PATH 里的 `/usr/bin/tar` 会让两项部署用例失败，要把 `C:\Windows\System32` 放在前面，使用 Windows 自带的 `tar.exe`。
- 依赖官方原包的用例默认跳过。把原包放在 Git 忽略的 `inputs/` 并设置环境变量后才会运行：`ROKBOT_ANDROID_TEST_XAPK`（已启用，官方 Android `.xapk`）与 `ROKBOT_TEST_HOST_ARCHIVE`（已启用，Host 原包，未设置时按 `host/recipes/host/manifest.json` 对应原包路径查找）；Web 与其它套件的原包覆盖变量按 `ROKBOT_*` 目标规范设计，在全部测试套件完成迁移前，网页版补丁测试仍读取 [REBRAND_COMPAT.md](REBRAND_COMPAT.md#3-migration--compatibility-bridges) 中记录的过渡期旧环境变量名。
- 网页版浏览器测试：`python web/tests/browser-flows.py <界面包>`，需要 Playwright（`pip install playwright`、`playwright install chromium firefox webkit`），在 8 种设备尺寸上跑登录、对话、看图、通知、返回和退出。改了 `web/` 要用 1.1.0 和 0.71.2 两种界面包各跑一次。
- iOS 网络层：`python3 ios/tests/ios-network.test.py`，只能在装了 Xcode 命令行工具的 Mac 上运行。
- Android 模拟器真实 UI 测试：`ANDROID_SERIAL=emulator-5554 node android/tests/emulator-e2e.mjs`。

自动测试之外，改动后建议用 `host-admin.mjs model-set --test-only` 对各格式发真实请求，在客户端完成一次带工具调用的多轮对话，并让 Bot 搜一条新闻、画一张 16:9 的图再改一处。改了 Host 运行时代码要重建镜像才生效，只在隔离的非生产实例上验证。

<a id="desktop-compatibility"></a><a id="desktop-validation"></a>
### 支持新的官方版本

版本由构建工具读取的清单决定：桌面 `*/patchers/desktop/supported.json` 和 `recipes/manifest.json`，Android `android/recipes/manifest.json`，网页版 `web/patchers/supported.json`，iOS `ios/recipes/ios/manifest.json`，Host `host/recipes/host/manifest.json`。不要放宽哈希校验。

```sh
node ci/official-channels.mjs --online --phase planning     # 查询官方通道的当前版本
node ci/desktop-source-audit.mjs <windows|mac> <app.asar> <版本> <asar-sha256>
node windows/tools/desktop-recipes/build.mjs --source <安装包> --check
node --expose-internals windows/tools/inspect-desktop-preload.mjs <preload.cjs> <preload-sha256>
```

1. Windows 与网页版：把当前版本的输入和 recipe 移到 `windows/patchers/desktop/<版本>/` 作为回退，更新 `windows/patchers/desktop/supported.json`，按新原文件调整 `spec.mjs` 的锚点后运行 `build.mjs`。网页版另外验证浏览器桥接和 `web/patchers/renderer-patches.mjs`，再更新 `web/patchers/supported.json`（旧版本移进 `fallback`）。
2. 检查 preload 的接口变化、Bot 目录和资料库、表格、弹窗与输入法，并确认错版输入会被拒绝。
3. 在真实客户端上验证配对、吊销、Bot 列表与历史、两轮对话、取消、附件上传并读回、重连不重复、重启后历史仍在。
4. 官方通道的观测记录在 `ci/official-snapshot.json`（实测依据见 [`ci/official-snapshot.md`](../ci/official-snapshot.md)，`node --test ci/official-snapshot.test.mjs` 核对它与各 pin 一致）。更新它之后可运行 `node ci/homepage-versions.mjs --write`（如启用版本标记）；这不改变补丁接受的版本。

发布打包与校验规范见 `ci/release-packages.py`、`ci/verify-release.py`，品牌重命名边界与上游固定常量清单见 [REBRAND_COMPAT.md](REBRAND_COMPAT.md)。

## 二次开发入口

| 需求 | 位置 |
| --- | --- |
| 部署、升级、备份 | `host/deploy.py` → `host/release/`；容器内启动在 `host/deploy/supervisor.mjs`。新装和带旧卷升级要分别测试 |
| 新增模型接口格式 | 在 `host/runtime/` 新建适配文件，照 `openai-chat.mjs` 的形态实现，再在 `model-session.mjs`、`host-auto-review.mjs` 的 `CLASSIFIERS`、`host/server/models.mjs`、管理页 `public/model.js` 注册 |
| 调整思考档位 | `host/runtime/model-policy.mjs`；Claude 型号特性在 `anthropic-messages.mjs` |
| 修改管理页 | `host/server/public/`，英文文案在 `locales-en.js` |
| 修改桌面客户端 | `mac/clients/desktop/`，Mac 与 Windows 共用 |
| 修改 Android 客户端 | 原生 Companion 在 `android/companion/`（改完运行 `bash android/companion/build.sh` 重建 `android/bin/classes2.dex`）；补丁器与配方在 `android/patchers/`、`android/recipes/`、`android/release/patch-android.mjs`（构建 Companion 需 JDK 17+ 与 Android SDK） |
| 修改网页版 | 浏览器层与桥接脚本在 `web/client/`，打包与界面补丁在 `web/patchers/`，Host 端在 `host/server/web-client.mjs` |
| 应用（插件） | 先看能否做成应用或技能：[应用开发](#app-development) |

## 已知限制

- 只支持清单里的固定版本，官方更新后要重新制作补丁；4 端 Host 增量自动更新正在按路线图推进（当前已具备 `android/release/delta-update.mjs`、`mac/clients/shared/delta.mjs` 与 `ci/release-sign.mjs` 等签名差分基础组件）。
- Windows：Bot 还不能控制鼠标键盘；没有代码签名；只支持 x64；Tailcat 和实时语音没有和真实 Host 联调过。
- Android：原生 React Native 补丁直接保留官方手机端界面并通过 `libgroktailcat.so` 支持 Tailcat；后台通知依赖前台服务，部分厂商系统需要允许后台运行；语音与连接器持续按设备实测完善。
- 网页版：只能使用 Host 上的 Bot 电脑；不支持 Tailcat；http 地址下麦克风、语音输入和通知不可用，页面关闭后没有通知；没有在真机浏览器上测试。
- 原版桌面只有 amd64。单台 ARM 机器同时运行 Host 和模拟桌面的完整部署和性能没有验证。
- Mac 和 iOS 是上游已有的补丁，本项目没有真机测试；iOS 需要自备已解密的 IPA 和签名证书。
