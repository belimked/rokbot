<p align="center">
  <img src="assets/logo/rokbot-logo.svg" width="112" alt="RokBot" />
</p>

<h1 align="center">RokBot</h1>

<p align="center">
  部署在你自己服务器上的私有 AI 助手：数据留在本地，模型自己选，网页、桌面和手机随时接力。
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Noncommercial%201.0-f59e0b?style=flat-square" alt="License: RokBot Noncommercial License 1.0" /></a>
  <a href="docs/clients.md"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android%20%7C%20Web-111827?style=flat-square" alt="Platforms: macOS, Windows, Linux, iOS, Android, Web" /></a>
  <a href="#快速开始"><img src="https://img.shields.io/badge/Deploy-Docker%20Compose-0ea5e9?style=flat-square" alt="Deploy: Docker Compose" /></a>
  <a href="https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT"><img src="https://img.shields.io/badge/HarmonyOS%20NEXT-Community%20Beta-0a59f7?style=flat-square" alt="HarmonyOS NEXT: 社区客户端（Beta）" /></a>
</p>

<p align="center">
  <a href="docs/media/rokbot-promo.mp4">
    <img src="docs/media/rokbot-promo-teaser.webp" width="800" alt="RokBot 宣传片预告动图：流式语音通话、任务进度胶囊、多用户隔离、Instabox 云电脑、多 Bot 群聊、本地画布与 1.7.1 六端接力" />
  </a>
  <br />
  <sub><a href="docs/media/rokbot-promo.mp4">观看完整宣传片（93 秒，带配音与中英字幕）</a></sub>
</p>

<!-- 用户可在 GitHub 网页编辑器中把 mp4 拖入此处，生成 user-attachments 链接后即可内嵌播放 -->

<p align="center">
  <strong>简体中文</strong> ·
  <a href="README.en.md">English</a> ·
  <a href="README.tr.md">Türkçe</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#获取客户端">获取客户端</a> ·
  <a href="#功能介绍">功能介绍</a> ·
  <a href="#新方向与路线图">路线图</a> ·
  <a href="#与上游的区别">与上游的区别</a> ·
  <a href="#完整文档">完整文档</a> ·
  <a href="https://rokbot.cosfoc.com">官网与在线演示</a> ·
  <a href="https://qun.qq.com/universal-share/share?ac=1&authKey=gORH354lqrMiX3k04g8qfJKAcWpikn%2Bn%2BFC2gFXSgbvjV2QpYHlCqdU%2F%2F7KKCPKi&busi_data=eyJncm91cENvZGUiOiI3NTA2NTYyODgiLCJ0b2tlbiI6IlQrSjYzME85UnM1THFvNDYwUWdqdnRwMUpoNjJiUjJwUkRLcUFzd1dQRlFndWpoNGNyQU9mc2dKb3R1YTZub0kiLCJ1aW4iOiI5NTEwNDI5MDUifQ%3D%3D&data=gfg-oBITsknPF-YGFRgYXqLusdSEzBcz82-x0usZYd87aXQUHN5MlGAuhy5Hknqk59wKpgzCjjygwwZsPLtpQA&svctype=4&tempid=h5_group_info">交流群</a>
</p>

## 快速开始

<img src="docs/images/icons/rocket.svg" width="22" height="22" alt="" /> RokBot 由两部分组成：跑在你自己机器上的 **Host**（Docker，含 Bot 干活用的 Linux 桌面），和连接它的**客户端**（网页、桌面、手机）。下面三步从零走到和第一个 Bot 对话，中途不用翻别的文档。

### 开始之前

| 需要 | 说明 |
| --- | --- |
| 一台服务器或常开的电脑 | Linux（amd64）或 macOS。ARM64 Linux 和 Apple Silicon 先看下方「ARM 机器」 |
| Docker | Docker Engine 26.0+，Compose v2.26+ |
| git 和 Python 3.9+ | 运行部署脚本 `host/deploy.py`，macOS 自带的 python3 就可以 |
| 模型服务的 API Key | 兼容 OpenAI Chat Completions、OpenAI Responses 或 Anthropic Messages 的任意服务 |
| Node.js 22.12+ | 只有第 3 步生成网页版界面时用到 |

### 推荐配置

个人或家庭用一套 Host 带一个 Bot，**2 核 4 GB** 是最低线，**4 核 8 GB** 是推荐配置。这两档来自 2C4G、4C8G 两台虚拟机从零部署后的完整功能测试（配对、附件、两轮真实对话、取消、重启后读回历史），以及一个生产实例约一周的实测占用：Host 内存峰值 0.9 GB，执行桌面 1.7 GB，两个镜像加起来约 13 GB。2C2G 两次限时测试都没跑通。

| 项目 | 最低 | 推荐 | 说明 |
| --- | --- | --- | --- |
| CPU | 2 核 | 4 核 | 首次构建 Host 和桌面镜像最吃 CPU |
| 内存 | 4 GB | 8 GB | Host 峰值约 0.9 GB，执行桌面约 1.7 GB，剩下留给构建和系统 |
| 磁盘 | 20 GB 可用 | 40 GB 可用 | 镜像约 13 GB，加上构建缓存、数据卷和备份 |

几个直接决定占用的参数，写在 `~/rokbot/.env` 里（`python3 deploy.py init` 生成）：

| 变量 | 默认 | 什么时候要改 |
| --- | --- | --- |
| `ROKBOT_LISTEN_ADDRESS` | `127.0.0.1` | 局域网其他设备要连时改成服务器的局域网 IP；经防火墙暴露可以用 `0.0.0.0`，但 Docker 发布的端口会绕过 ufw |
| `ROKBOT_BOX_SHM_SIZE` | `1gb` | Bot 在桌面里跑浏览器等重负载时调大，否则 Chrome 容易崩 |
| `ROKBOT_BOX_MEM_LIMIT` | `0`（不限） | 机器上还跑别的东西时给执行桌面设上限，比如 `4g`，防止它吃掉整台机器 |
| `ROKBOT_REMOTE_BOX_DESKTOP` | `0`（关） | Bot 的桌面默认关闭：Bot 只用终端和文件，没有屏幕操作工具，客户端也不显示「电脑」入口。要让 Bot 操作浏览器等图形界面时设成 `1`，再重建 Host |
| `ROKBOT_DESKTOP_IDLE_MINUTES` | `30` | 每个 Bot 用过电脑后会留一个桌面分身（:2、:3…）。没在跑任务、没人在看的分身空闲这么多分钟后停放（关掉进程、保留 Chrome 登录态，下次用电脑自动拉起）；内存紧张时空闲 `ROKBOT_DESKTOP_PRESSURE_IDLE_MINUTES`（`5`）分钟就停放。`ROKBOT_DESKTOP_IDLE_PARK=0` 关闭 |
| `ROKBOT_PUBLIC_URL` | 空 | 客户端要填的对外地址，`init --public-url` 写入 |
| `ROKBOT_WEB_PUBLIC_URL` | 空 | 网页版自己的对外地址，必须和 `ROKBOT_PUBLIC_URL` 不同，`--public-url` 不会写入它。经 HTTPS 反向代理（包括 Tailscale Serve）打开网页版时，要设成浏览器里网页版的地址（不带路径，`init` 时用 `--web-public-url` 写入），否则网页版登录会返回 403「请从网页版登录页操作」 |
| `TZ` | `Asia/Singapore` | 改成自己的时区，例如 `Asia/Shanghai` |

没有 `ROKBOT_BOX_CPU_LIMIT` 这类变量，要限 CPU 就在 `host/release/compose.yaml` 的 `box` 服务上加 `cpus`。

一句话：拿得准就 4 核 8 GB 起步；只有 2 核 4 GB 的小机器也能跑起来，但别再往上压客户端和其它服务。

### 1. 部署 Host

```bash
git clone https://github.com/hongfaqiu/rokbot.git rokbot-src
cd rokbot-src/host
python3 deploy.py doctor     # 检查 Docker、Compose 版本、架构和桌面兼容性
python3 deploy.py init       # 写入 ~/rokbot/.env，默认只监听 127.0.0.1:18080
python3 deploy.py up         # 构建并启动 Host 和执行桌面
python3 deploy.py setup-key  # 显示一次性初始化密钥，下一步要用
```

第一次 `up` 会从官方公开来源下载原版文件，严格校验后在本机构建镜像，需要较多磁盘空间，耗时也比之后的更新长。构建完成后一切都在本机，结束时会打印管理页和网页版的地址。

要让别的设备（局域网或外网）连上这台 Host，`init` 时加 `--public-url <客户端里要填的地址>`，需要时再加 `--listen`，参数说明见[部署指南](docs/deployment.md)。

### 2. 设置管理员，接上模型

1. 用浏览器打开 `http://127.0.0.1:18080/admin`，输入上一步的初始化密钥，设置管理员密码（12–128 位）。
2. 进入「模型与对外 → 模型」，添加模型服务：选择接口格式，填写 Base URL 和 API Key。
3. 读取模型列表，创建模型档案并测试连接，再把它设为默认路由。

### 3. 打开网页版，开始对话

网页版是最快能用上的客户端，不需要自己找安装包。回到仓库根目录运行：

```bash
cd ..    # 从 host/ 回到仓库根目录 rokbot-src
node web/patchers/patch.mjs --upload http://127.0.0.1:18080
```

工具会自动下载并校验锁定版本的官方安装包，从中生成网页版界面包，再安装到你的 Host。管理员密码在终端里输入，也可以放在环境变量 `ROKBOT_ADMIN_PASSWORD` 里。

装好后回到管理页，打开「网页版」，点右上角的「在此浏览器打开」，创建一个 Bot 就可以开始对话了。

### 接下来

| 想做的事 | 做法 |
| --- | --- |
| 用桌面或手机客户端 | 按下方[获取客户端](#获取客户端)生成并安装，再到管理页「电脑与设备 → 设备与配对」创建 6 位配对码，在客户端里填 Host 地址和配对码 |
| 在别的设备上用网页版 | 浏览器打开 `Host 地址/web/`（本机是 `http://127.0.0.1:18081/web/`），用 6 位配对码登录 |
| 多个人共用一台 Host | 管理员在「系统 → 用户」建号或发邀请链接，成员各用自己的 Bot、记忆和设备互不可见；见[多用户指南](docs/multi-tenant.md) |
| 从外面连回自己的 Host | 在管理页「远程访问」开启内置的 Tailcat 组网，或使用 Tailscale、HTTPS 反向代理，见[常见问题](docs/faq.md) |
| 更新 | 在 `rokbot-src` 里 `git pull --ff-only`，再到 `host/` 运行 `python3 deploy.py update`，它先构建新版本，再备份数据并切换 |
| 备份 | `python3 deploy.py backup`，恢复步骤见[运维手册](docs/AI-INSTALL.md) |
| 查看状态和日志 | `python3 deploy.py status`、`python3 deploy.py logs` |
| 从 Grok Bot 搬过来 | 按[迁移指南](docs/migrate-from-grokbot.md)导入 Bot、记忆和技能 |
| 让 AI 助手替你部署 | 把 [docs/AGENT_DEPLOY.md](docs/AGENT_DEPLOY.md) 发给 Claude Code、Cursor、Codex 等编程助手 |

<details>
<summary><strong>ARM 机器（Apple Silicon / ARM64 服务器）</strong></summary>

Host 能在 arm64 上原生运行；执行桌面 `box` 基于上游 Cursor 官方镜像（`public.ecr.aws/k0i0n2g5/cursorenvironments/universal`），只有 amd64，所以照上面的命令走会在架构检查这一步停下，除非先把 amd64 支持备好，否则桌面起不来。两条路：

- **同机模拟（省事，实验）**：Linux 先装 `qemu-user-static binfmt-support`，运行 `sudo update-binfmts --enable qemu-x86_64`；Apple Silicon 上启用 Rosetta。再照上面的命令跑 `python3 deploy.py doctor`，只有 `desktop` 显示 `emulated-amd64` 才算就绪，然后 `init`、`up`。这条路标为实验，实际速度取决于具体任务，重的桌面操作会明显变慢。
- **分开部署（更稳）**：ARM 那台只跑 Host，`doctor` 和 `init` 都加 `--host-only`（`python3 deploy.py --host-only doctor`、`python3 deploy.py --host-only init`），再 `python3 deploy.py up`；执行桌面放在另一台 amd64 Linux 上，按 [`host/README.md`](host/README.md) 的「分开部署执行电脑」一节部署执行节点，再到管理页点「配置节点」填写节点地址和密钥并启用。节点没启用前，管理页能打开、容器也可能显示健康，但聊天核心不会启动。

详细步骤见 [docs/AI-INSTALL.md](docs/AI-INSTALL.md) 和 [docs/faq.md](docs/faq.md)。

</details>

<details>
<summary><strong>用 <code>rokbot</code> 命令行代替 <code>deploy.py</code></strong></summary>

`rokbot` 把部署、管理员初始化、环境检查、更新与回滚、本地打包收进一个命令，只需要 Node.js 20+，底下调用的仍是同一个 `host/deploy.py`。已发布到 npm，不用先克隆仓库：

```bash
npx rokbot doctor                  # 检查 Node、Docker、端口、磁盘和证书
npx rokbot init --mode source      # 向导：源码模式，写入配置
npx rokbot up                      # 启动 Host 和执行桌面
npx rokbot admin                   # 首次设置管理员密码
```

常驻使用可以全局安装，之后直接写 `rokbot`：

```bash
npm i -g rokbot
rokbot --version
```

想留在源码里也可以运行 `bash scripts/install-cli.sh`，它把 `rokbot` 链接到 `~/.local/bin`。

镜像模式需要你自己提供 Host 和 box 两个镜像（本仓库不发布镜像），源码模式不用管这些。完整用法见[命令行工具](docs/cli.md)。

</details>

更多参数、离线安装和分机部署见[部署指南](docs/deployment.md) · [AI 助手部署手册](docs/AGENT_DEPLOY.md) · [高级运维与备份](docs/AI-INSTALL.md)。

## 获取客户端

<!-- clients:start -->
<img src="docs/images/icons/download.svg" width="22" height="22" alt="" /> 所有客户端都只连接你自己的 Host。本仓库不包含、也不分发安装包：各端都用仓库里的补丁工具，在你自己的电脑上从官方原版安装包生成。下面的命令都在仓库根目录运行。

| 平台 | 命令 | 说明 |
| --- | --- | --- |
| 网页版 | `node web/patchers/patch.mjs --upload <Host 地址>` | 就是快速开始的第 3 步 |
| macOS（Apple Silicon） | `node mac/patchers/desktop/patch.mjs` | 在 macOS 上运行，生成 `mac/output.noindex/RokBot.app` |
| Windows（x64） | `node windows/patchers/desktop/patch.mjs` | 在 Windows 上运行，安装版和便携版输出到 `windows/output/` |
| Linux（x64 / arm64） | `node linux/patchers/desktop/patch.mjs --arch x64` | `.deb`、`.tar.gz` 和便携目录输出到 `linux/output/`，arm64 用 `--arch arm64` |
| Android | `node android/release/patch-android.mjs --input-apk <原版.xapk> --output-apk <输出.apk> --dev-signing --keystore <你的密钥文件>` | 需要自备原版安装包；密钥文件不存在时自动创建，以后升级要用同一个 |
| iOS | `python3 ios/release/patch-ios.py --input <已解密.ipa> --output <新目录> --bundle-id dev.rokbot.local` | 需要自备已解密的原版 IPA，生成后用你自己的证书签名安装 |
| HarmonyOS NEXT（社区版 · Beta） | 见 [RokBot-for-HarmonyOS-NEXT](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT)（DevEco Studio 自动签名或 `ohpm` + `hvigorw` + `hdc` 构建） | 社区独立维护的纯鸿蒙原生客户端（ArkTS / API 26，无需原版安装包）；直连原版 Host 可用核心功能，增强能力可选装其 `host-patch/` |

- 桌面端和网页版不带 `--source` 时，工具会自动下载锁定版本的官方安装包并校验大小和 SHA-256；桌面端需要 Node.js 22.12+。
- Android 和 iOS 的原版安装包要自己准备：安卓可从 [APKPure](https://apkpure.com/grok-bot/ai.x.grok.bot) 获取，iOS（IPA）可从 [IPA Filezone](https://ipafilezone.com/app/x-corp/grok-bot/6794501026) 获取。
- 装好后，在管理页「电脑与设备 → 设备与配对」创建 6 位配对码，在客户端里填 Host 地址和配对码即可接入。
- 之后的升级可以交给 Host：管理员把新安装包上传到管理页「客户端更新」并发布，已配对的桌面端和安卓会自动检查、校验并升级，iOS 通过 `itms-services` 或 AltStore / SideStore 源安装。
- **HarmonyOS NEXT（纯血鸿蒙，社区维护）**：由社区开发者 `@qq124414` 独立开源维护（[GitHub 仓库](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT) · [LINUX DO 帖子](https://linux.do/t/topic/3313512)），纯原生 ArkTS 实现、无需自备原版安装包，支持手机、折叠屏与平板；当前为 Beta 版（协议参考 2026-11-30 的 1.27.0 基线），个人自用推荐用 DevEco Studio（HarmonyOS SDK 26）开启自动签名一键安装真机，直连原版 Host 即可使用核心对话与管理功能，扫码配对 / 内嵌 VNC / Huawei Push / `.hap` 自托管更新等增强能力需按该仓库说明安装 `host-patch/`。体验前请备份 Host 数据，问题反馈与 PR 请前往该仓库提交。

支持的官方版本、各平台的参数和签名细节见[客户端构建与获取指南](docs/clients.md)。
<!-- clients:end -->

## 功能介绍

点开每一组查看细节和截图。

<details>
<summary><img src="docs/images/icons/server.svg" width="18" height="18" alt="" /> <strong>自部署与数据</strong>：数据和 API Key 都留在自己的机器上，模型自选，7 个场景路由加备用模型</summary>

<img src="site/img/admin-models.webp" width="420" align="right" alt="管理页「模型与对外 → 模型」：模型服务、档案与默认路由" />

- **数据在自己的机器上**：Host 和执行桌面以 Docker 跑在你的服务器上，对话、文件、配置和 API Key 都存在本地数据卷，全端关闭遥测。
- **模型自己选**：兼容 OpenAI Chat Completions、OpenAI Responses 和 Anthropic Messages，接哪家服务、用哪个模型由你决定。
- **场景模型路由与热重载**：输入建议、上下文压缩、记忆提取、自动审核、子 Agent、定时任务、主动互动 7 个场景可以各用一个模型和思考强度，单个 Bot 也能单独指定；修改模型后支持强制应用待生效的重载。
- **主模型挂了自动切备用**：每条路由最多 8 个备用模型，主模型出错时自动切换，已经开始输出的回复不会中途换模型。
- **从 Grok Bot 迁移**：一键读取本机 Grok Bot 数据，或复制迁移 prompt 让 Grok Bot 导出记忆、技能和例程，预览后导入，可重复执行不产生重复，详见[迁移指南](docs/migrate-from-grokbot.md)。
- **管理后台分组导航与视觉统一**：管理后台按「日常 / Bot / 电脑与设备 / 模型与对外 / 系统」5 大分组组织为 24 个一级页面（每页最多 2 个 Tab，语音、图片与视频、联网工具、用户均独立成页），每页只加载自己的模块，窄屏下折叠为菜单。
- **无需云端账号**：用 6 位一次性配对码接入，外网访问可用内置的 Tailcat 组网、Tailscale 或 HTTPS 反向代理；若宿主机运行了原生 launchd Tailcat 节点并设置 `ROKBOT_TAILCAT_EXTERNAL_DIR`，后台「远程访问」会只读展示该节点的状态、连接链接与二维码。

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-migrate.webp" width="200" alt="安卓客户端「从 Grok Bot 迁移」页面" /><br /><sub>从 Grok Bot 迁移</sub></td>
    <td align="center"><img src="docs/images/readme/android-scenario-models.webp" width="200" alt="安卓客户端 7 个场景模型路由配置" /><br /><sub>7 个场景路由</sub></td>
    <td align="center"><img src="site/img/admin-network-external.webp" width="380" alt="管理后台「远程访问」显示宿主机外部 Tailcat 节点" /><br /><sub>远程访问（外部 Tailcat 节点）</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/users.svg" width="18" height="18" alt="" /> <strong>多用户、细粒度权限与三档 Box 模式</strong>：按人配权限与模型策略、Web 多账号凭证库、可逆回滚</summary>

<img src="site/img/admin-tenant-users.webp" width="420" align="right" alt="管理后台「系统 → 用户」里的用户列表与 Box 状态" />

- **怎么开**：升级最新版 Host 后首次启动会自动将存量 Bot、记忆与资料库幂等迁入主管理员（`default`）名下；管理员进入后台「系统 → 用户」即可添加用户、生成邀请链接，并在顶部配置 Box 分配模式（切换立即生效，无需重启 Host）。
- **成员怎么进来与权限边界**：
  - 管理员直接创建账号（可选 `member` / `admin` 与 Box 配额），或生成**单次有效邀请链接**（`/invite/<token>`）让对方自助设用户名和密码；也可为成员签发专属 6 位配对码。
  - 成员用账号密码或配对码登录网页版（`/web/login`）、桌面端或手机客户端，并可自助改密；Web 端提供多账号凭证库与统一账号切换界面，移动端布局与手势导航对齐安卓；**普通成员不能登录 Host 管理后台**（返回 403 `member-console-closed` 并提示网页版入口）。
  - 成员默认继承管理员配置的 Host 级设置，管理员可在「系统 → 用户」按用户细粒度配置权限开关（如语音通话、模型切换）、虚拟电脑访问范围与专属模型策略；跨用户访问他人的 Bot、会话、记忆与转录一律返回 **404**。
- **三档 Box 模式怎么选**：
  - `shared`（共享模式 / 省资源）：全 Host 共用单个容器 `rokbot-tenant-box-shared`，通过命名卷 `/data/users`（`0711`）、独立非 root POSIX UID（`20000–59999`）与每用户 `0700` 目录隔离文件系统；适合硬件资源有限的多人场景。
  - `per-user`（每用户独立模式，默认）：按需为每人拉起独立容器与独立 Docker bridge 网络，支持 `2 核 4G`（`standard`）/`4 核 8G`（`high`）配额、空闲自动停止与并发排队（`maxRunning`），停止或删号会一并清理容器与独立网络。
  - `advanced`（进阶模式）：支持本地容器池或外接 `ROKBOT_BOX_MANAGER_URL` 远端管理服务，超出 `maxContainers` 时返回 **202** `queued` 进入 FIFO 排队并在空位释放后自动拉起，支持按用户覆盖规格或指定独立主机。
  - 标准加固镜像模式未挂载 Docker socket 且未配置 `ROKBOT_BOX_MANAGER_URL` 时，启动 Box 会返回带原因码与修法的 **503** 提示（不再 500）。
- **回滚怎么做**：运行 `rokbot tenants status` 查看迁移状态；需要退回单用户路径时运行 `rokbot tenants rollback` 把全部用户数据合并回旧路径并持久化 `rolled_back`（非主用户重名记忆/笔记写入 `merged-from-<id>/` 不覆盖主管理员文件），恢复多租户时再执行 `rokbot tenants migrate`。详见[多用户指南](docs/multi-tenant.md)与[排障手册](docs/multi-tenant-troubleshooting.md)。

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="site/img/admin-tenant-box-mode.webp" width="380" alt="管理后台多租户 Box 三档分配模式选择器" /><br /><sub>Box 三档分配模式</sub></td>
    <td align="center"><img src="site/img/admin-tenant-box-quota.webp" width="380" alt="管理后台单用户 Box 配额与运行状态弹窗" /><br /><sub>单用户 Box 配额与状态</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/devices.svg" width="18" height="18" alt="" /> <strong>多端与 1.7.0 升级</strong>：桌面与网页 1.7.0、Web 多账号与移动端对齐安卓、Windows 新安装器</summary>

<img src="site/img/desktop-chat.webp" width="420" align="right" alt="桌面端对话界面" />

- **六端覆盖**：网页、Mac、Windows、Linux（x64 / arm64）、安卓和 iOS 连同一台 Host，电脑上布置的任务可以在手机上接着看。
- **桌面端 1.7.0 与增量自动更新**：macOS、Windows、Linux 桌面端基座升至 **1.7.0**（Windows 采用重设计的安装向导，桌面端支持悬浮输入栏纵向滚轮接力），自 1.3.3 起支持通过自建 Host 的「客户端更新」检查并下载增量补丁。
- **Web 多账号与移动端对齐**：Web 客户端新增多账号凭证库与统一账号/连接切换入口，移动端布局、手势导航与登录体验全面对齐安卓。
- **安卓直接覆盖升级**：安卓正式版（`1.27.0-rokbot.7`）统一用 RokBot 正式签名，新版本可以直接覆盖安装，不用卸载重装，原生界面加系统分享与原生图片查看器。

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="docs/images/windows-installer/wizard-phases.png" width="300" alt="Windows 重设计安装向导分步进度" /><br /><sub>Windows 安装向导</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-sidebar-groups.webp" width="340" alt="桌面端 1.7.0 会话列表按状态分组" /><br /><sub>桌面端 1.7.0 会话分组</sub></td>
    <td align="center"><img src="docs/images/readme/web-settings-main.webp" width="300" alt="Web 1.7.0 通用设置、账户与连接入口及动态图标" /><br /><sub>Web 1.7.0 设置与多账号入口</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/readme/android-chat-home.webp" width="180" alt="安卓 1.27.0-rokbot.7 对话首页" /><br /><sub>安卓 1.27 对话首页</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-bot-details.webp" width="340" alt="桌面端 1.7.0 Bot 详情与任务进度/主动互动入口" /><br /><sub>桌面端 1.7.0 Bot 详情</sub></td>
    <td align="center"><img src="docs/images/readme/web-login-mobile.webp" width="140" alt="Web 移动端登录与布局对齐安卓" /><br /><sub>Web 移动端对齐安卓</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/message.svg" width="18" height="18" alt="" /> <strong>对话体验</strong>：输入建议、行内补全、流式语音、生图、不限大小的文件上传</summary>

- **输入建议**：输入框获得焦点时，上方出现按当前对话生成的建议，点一下直接发送；空白会话只显示你的常用语，常用语存在 Host 上、多端同步。可以整体关闭，也可以只关掉 AI 生成。
- **行内补全**：打字时用浅色文字提示后半句，按 Tab 或右方向键接受，兼容输入法组字，可单独关闭。
- **快，而且不串台**：建议按 Bot 隔离，Bot 回复后提前生成好下一轮，聚焦输入框到出现建议从约 1960ms 降到约 165ms；生成中显示加载动效，输入建议设置在设置一级菜单。
- **上传不限大小**：电脑和 Bot 工作区之间的文件改为分块流式传输，默认不限制单个文件大小。
- **生图**：图片和视频生成可以单独指定模型，结果作为附件发回对话，桌面端灯箱支持批量下载。

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-suggestions.webp" width="190" alt="安卓客户端输入框上方的输入建议" /><br /><sub>安卓输入建议</sub></td>
    <td align="center"><img src="docs/images/readme/android-suggestions-settings.webp" width="190" alt="安卓客户端输入建议设置" /><br /><sub>输入建议设置</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-suggestions.webp" width="340" alt="桌面端 1.7.0 输入框上方输入建议" /><br /><sub>桌面端输入建议</sub></td>
    <td align="center"><img src="site/img/android-image-generation.webp" width="190" alt="安卓客户端里与设计助手对话并生成图片" /><br /><sub>生图</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/message.svg" width="18" height="18" alt="" /> <strong>流式语音通话与实时调声</strong>：大模型吐字即合成播放、通话栏实时选音色语速、VAD 滞回与麦克风 AGC</summary>

- **流式分句预取 TTS**：大模型在语音通话轮次吐出文本 delta 即通过内部 SSE 频道 `voice-call-stream` 按句切分并预取合成下一句，降低首包响应延迟，同时豁免语音通话轮次的空回复重试。
- **回退缓存与音质平滑**：`VoiceSynthesis` 按服务与模型记住 WAV→PCM 回退结果，流式合并零散音频分片并做 `240 ms` 首包抖动缓冲；音色试听保留原生 WAV 采样率并支持逐条试听。
- **VAD 滞回与麦克风 AGC**：`VoiceActivity` 采用起音/维持双阈值滞回防止句中截断，ASR 前对轻声非 AGC 录音做保守峰值限幅归一化；Desktop 与 Web 端默认开启浏览器原生 `autoGainControl: true`。
- **通话栏实时调节与安卓入口**：通话栏齿轮可直接打开语音设置并按 Bot 实时切换音色和语速；安卓 1.27 默认开启语音通话入口。
- **配置教程**：推荐使用 OpenRouter 接入 Fish Audio 免费语音模型，详细步骤见 [语音通话配置教程（OpenRouter Fish Audio）](docs/voice-call-setup.md)。

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/web-voice-call-settings.webp" width="380" alt="Web 通话栏实时切换 Bot 音色与语速" /><br /><sub>通话栏实时选音色与语速</sub></td>
    <td align="center"><img src="site/img/admin-voice.webp" width="380" alt="管理后台语音服务与多音色候选配置" /><br /><sub>后台语音服务与音色目录</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/bot.svg" width="18" height="18" alt="" /> <strong>任务进度胶囊与主动互动</strong>：Muse 风格悬浮胶囊、实时执行摘要、停止自动清理、人格自适应主动问候</summary>

- **Muse 风格任务进度胶囊**：桌面、网页与安卓端在对话顶部提供可折叠的悬浮任务进度胶囊，支持显隐开关、精确活跃计数与实时执行活动摘要；当用户要求停止或取消对话时，自动清理未完结任务状态。
- **人格自适应主动交互**：内置 `proactive-engine` 与人格适配策略，Bot 可在静默时段之外主动巡检与汇报进度；桌面、网页、安卓设置页及 Bot 详情均支持配置全局/单 Bot 静默时段与测试触发主动问候。
- **专属场景路由**：管理页「模型」新增第 7 个场景路由「主动互动」，可单独指定轻量快速模型。

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/web-task-capsule.webp" width="380" alt="对话顶部 Muse 风格任务进度胶囊与实时执行摘要弹窗" /><br /><sub>Web 任务进度胶囊</sub></td>
    <td align="center"><img src="docs/images/readme/web-proactive-settings.webp" width="380" alt="主动互动与进度汇报设置、免打扰时段与历史记录" /><br /><sub>Web 主动互动与免打扰设置</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-task-capsule.webp" width="190" alt="安卓 1.27 对话顶部 Muse 风格任务进度胶囊展开浮层及语音通话入口" /><br /><sub>安卓 1.27 任务进度胶囊</sub></td>
    <td align="center"><img src="docs/images/readme/android-task-progress.webp" width="190" alt="安卓 1.27 Bot 任务进度、后台子 Agent 与实时活动详情页" /><br /><sub>安卓 1.27 任务与后台 Worker 详情</sub></td>
    <td align="center"><img src="docs/images/readme/android-proactive-settings.webp" width="190" alt="安卓 1.27 主动互动设置、免打扰时段与按 Bot 人格规则" /><br /><sub>安卓 1.27 主动互动设置</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/canvas.svg" width="18" height="18" alt="" /> <strong>画布</strong>：Bot 生成可交互页面，由你自己的 Host 托管</summary>

- **Bot 生成可交互页面**：Bot 把网页、图表、小工具写成画布，由你自己的 Host 托管，不依赖官方云端。
- **App 内打开**：网页、桌面端、安卓和 iOS 都在应用内直接打开画布。
- **默认私有，按需公开**：新画布默认只有你能看；分享后生成公开链接，可复制或重新生成，取消分享后链接立即失效。
- **Bot 详情里的画布列表**：在 Bot 详情页查看、打开和管理这个 Bot 创建的所有画布。

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/desktop-canvas-view.webp" width="380" alt="桌面端 1.7.0 内嵌打开交互式画布（示例数据）" /><br /><sub>画布实时预览（示例数据）</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-canvas-card.webp" width="380" alt="桌面端 1.7.0 对话流中的画布预览卡片" /><br /><sub>对话中的画布卡片</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/chart.svg" width="18" height="18" alt="" /> <strong>用量统计</strong>：每次模型调用都有记录，各端都能看，可导出 CSV</summary>

<img src="docs/images/readme/android-usage.webp" width="200" align="right" alt="安卓客户端用量报表" />

- **每次调用都有记录**：Host 记录每次模型调用的模型、所属 Bot、耗时和结果状态。
- **各端都能看**：管理后台、桌面端与网页设置页、安卓和 iOS 都有用量报表，按时间范围和条件筛选，看趋势、分布和逐条请求。
- **导出 CSV**：报表可导出为 CSV，便于对账，接口说明见 [docs/usage-report.md](docs/usage-report.md)。

<br clear="right" />

</details>

<details>
<summary><img src="docs/images/icons/bot.svg" width="18" height="18" alt="" /> <strong>Bot 自管理</strong>：记忆、例程、技能、新建 Bot、对话里弹表单</summary>

<img src="docs/images/readme/android-bot-detail.webp" width="200" align="right" alt="安卓客户端 Bot 详情：例行任务、资料库、Bot 的电脑和说明" />

- **记忆**：Bot 可以在自建 Host 上更新和回忆长期记忆。
- **例程**：Bot 能自己修改例行任务并查看执行记录。
- **任务进度胶囊与主动互动**：桌面、网页与安卓端支持 Muse 风格悬浮任务进度胶囊（可折叠、开关显隐并展示实时执行摘要，停止对话时自动清理未完结任务），并支持人格自适应主动交互与静默时段配置。
- **改资料**：Bot 可以更新自己的个人资料。
- **写技能**：Bot 可以为自己编写和更新技能。
- **新建 bot**：Bot 能直接创建新的 Agent。
- **调整思考强度**：Bot 可以调整自己的思考强度。
- **聊天里弹表单**：需要你补充信息时，Bot 会在对话里弹出表单让你填写。

<br clear="right" />

</details>

<details>
<summary><img src="docs/images/icons/users.svg" width="18" height="18" alt="" /> <strong>群聊</strong>：最多 6 个 Bot 在同一个群里协作</summary>

- **多 bot 群聊**：把多个 Bot 拉进同一个群协作，一个群最多 6 个 Bot。
- **安卓建群和桌面端一致**：安卓建群改为单页流程，用顶部「To:」栏选成员，群名规则与桌面端相同。
- **边选边建**：选成员时可以当场新建 Bot 并加入群里。
- **失败自动撤销**：建群出错时会撤销已完成的步骤，不留下残缺的群。

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-chat-list.webp" width="190" alt="安卓客户端会话列表：按待处理、进行中、未读、已读分组" /><br /><sub>会话列表（按状态分组）</sub></td>
    <td align="center"><img src="docs/images/readme/android-create-group.webp" width="190" alt="安卓客户端创建群聊：顶部「收件人」栏选成员" /><br /><sub>安卓创建群聊</sub></td>
    <td align="center"><img src="docs/images/readme/android-group-chat.webp" width="190" alt="安卓客户端多 Bot 群聊协作" /><br /><sub>安卓多 Bot 群聊</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/readme/desktop-create-group.webp" width="260" alt="桌面端 1.7.0 新建群组弹窗" /><br /><sub>桌面端新建群组</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-group-chat.webp" width="260" alt="桌面端 1.7.0 多 Bot 群聊" /><br /><sub>桌面端多 Bot 群聊</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-group-members.webp" width="260" alt="桌面端 1.7.0 群聊详情与成员配置" /><br /><sub>群聊详情与成员</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/palette.svg" width="18" height="18" alt="" /> <strong>自有设计</strong>：RokBot 自己的控件、动态头像和图标</summary>

- **RokBot 自己的选择器和控件**：设置页与 Bot 详情统一采用官方 `Select`、`Button`、`Section` 风格组件，安卓上以底部选择面板呈现。
- **深浅色都适配**：菜单、底部面板和设置页跟随系统深浅色和中英文界面。
- **动态头像**：Bot 默认使用 RokBot 动态头像，覆盖 26 种形状，可以在应用内切换头像样式。
- **统一的图标与关于页**：桌面端、应用内与独立「关于 / 免责声明 / GitHub 链接」设置页统一使用 RokBot 图标。

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-settings.webp" width="190" alt="安卓客户端设置页：RokBot 自定义的一级菜单" /><br /><sub>设置（RokBot 一级菜单）</sub></td>
    <td align="center"><img src="site/img/android-models.webp" width="190" alt="安卓客户端模型设置页" /><br /><sub>模型设置</sub></td>
    <td align="center"><img src="docs/images/readme/android-avatar-style.webp" width="190" alt="安卓客户端动态头像样式选择（5 种动态图标与官方原版）" /><br /><sub>Bot 图标样式</sub></td>
    <td align="center"><img src="docs/images/readme/android-connection.webp" width="190" alt="安卓客户端连接与诊断（敏感地址与设备 ID 已脱敏）" /><br /><sub>连接与诊断</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/monitor.svg" width="18" height="18" alt="" /> <strong>远程电脑、多 Box 注册表与 Instabox</strong>：按 Bot 绑定云/本地桌面、No-Box 模式与本机控制</summary>

<img src="site/img/desktop-live-vnc.webp" width="420" align="right" alt="桌面端实时查看并接管 Bot 的电脑" />

- **Bot 的电脑**：内置 Linux 桌面容器，Bot 在里面操作时你可以通过 VNC 实时查看和接管。
- **远程执行节点、多 Box 注册表与 Instabox 一键接入**：在管理页「电脑与设备 → 执行环境」可注册多台本地、远程或 Instabox 执行后端，支持按 Bot 单独绑定 `executionBoxId` 或设为 `none`（No-Box 模式，纯本机执行、绝不静默回退）；也可直接填入 Instabox API Key（仅内存使用、不落盘）一键完成云电脑准备、宿主直起 box 安装、私有 18443 端口发布与边缘 Cookie 写入。
- **操作你的电脑**：Bot 可以在 Mac 上执行命令和操作图形界面，在 Windows 上执行本机命令（桌面端支持图片查看器右键「复制图片 / 图片另存为」与批量下载灯箱）。
- **不用开端口**：由客户端主动连接 Host，你的电脑不需要对外开放端口；敏感操作先经自动审核和审批卡片。
- **读文件不限目录**：Bot 读取你电脑上的文件、列目录、把文件复制到 Bot 的电脑，不限于某个目录（SSH/GPG 密钥、云服务和 GitHub 命令行凭据、钥匙串、浏览器密码与 Cookie、凭据文件和 RokBot 自己的登录数据除外，经符号链接也读不到）。写入、删除和复制到你电脑上的文件仍先经审批或自动审核。

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="site/img/admin-instabox.webp" width="420" alt="管理后台「执行环境」中的 Instabox 一键接入表单" /><br /><sub>Instabox 一键接入</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/terminal.svg" width="18" height="18" alt="" /> <strong>rokbot 命令行</strong>：部署、更新、回滚、打包收进一个命令</summary>

- **一个命令管部署**：`rokbot` 把部署、管理员初始化、环境检查、更新与回滚、本地打包收进一个命令，只需要 Node.js 20+，没有第三方依赖。
- **装一次就能用**：`npm i -g rokbot` 全局安装，或者不安装直接用 `npx rokbot`；留在源码里也可以运行 `bash scripts/install-cli.sh` 链接到 `~/.local/bin`。之后用 `rokbot doctor`、`rokbot init`、`rokbot up`、`rokbot update`。
- **更新可回滚**：更新前自动备份并记下回滚点，出问题用 `rokbot rollback` 退回；用法见 [命令行工具](docs/cli.md)。

</details>

完整功能说明见 [docs/features.md](docs/features.md)，语音通话配置见 [语音通话配置教程](docs/voice-call-setup.md)，更多截图见 [界面截图](docs/screenshots.md)，最近的更新见 [2026-12-06 更新说明](docs/releases/2026-12-06.md)。

## 新方向与路线图

<img src="docs/images/icons/map.svg" width="22" height="22" alt="" /> 下列功能正在开发或计划中，**目前还不能使用**：

| 功能 | 说明 | 状态 |
| --- | --- | --- |
| iOS 功能同步 | iOS 客户端同步输入补全、画布 App 内打开与分享等新功能 | 开发中 |

## 与上游的区别

<img src="docs/images/icons/compare.svg" width="22" height="22" alt="" /> RokBot 衍生自上游开源项目 [ProkBot](https://gitee.com/ahaduoduoduo/ProkBot) 与 [ferretgeek/prokbot-plus](https://github.com/ferretgeek/prokbot-plus)（详见 [NOTICE](NOTICE)）。

| 维度 | 官方版 | ProkBot | prokbot-plus | RokBot |
| --- | --- | --- | --- | --- |
| 部署与管理后台 | 官方云端 | 自托管 Docker | 自托管，支持 ARM64 与备份恢复 | 自托管 + 源码构建/镜像，5 组 24 页管理后台与运行诊断 |
| 多用户与权限 | 单人账号 | 单用户 | 单用户 | 多用户隔离、单次邀请链接、按人权限开关与模型策略、可逆回滚 |
| 执行电脑（Box） | 官方云端 | 单容器本地 Docker | 单容器本地 Docker | 三档多租户 Box（共享/每用户/池）、多 Box 注册表、按 Bot 绑定或 No-Box、Instabox 一键云电脑 |
| 模型路由与统计 | 仅官方模型 | 自选模型 | 单 Bot 路由与备用 | 7 个场景路由（含主动互动）+ 最多 8 备用、模型热重载、TTFT/吞吐与 CSV 用量报表 |
| 任务与主动协作 | 官方云端 | 无 | 无 | Muse 风格任务进度胶囊（显隐可控/停止清理）+ 人格自适应主动互动与静默时段 |
| 客户端与升级 | 官方各端 | macOS、iOS | 新增 Windows 与网页版 | 六端（含 Linux 与原生安卓 1.27）、桌面 1.7.0 增量自动更新、Web 多账号与移动端对齐 |
| 对话与 Bot | 官方云端功能 | 基础对话与云电脑 | 应用目录、Webhook、用量统计 | 输入建议与行内补全、本地画布、Bot 自管理、6 Bot 群聊、本机文件/GUI 接管 |
| 隐私与安全 | 官方账号与遥测 | 关闭遥测 | 关闭遥测 | 全端关闭遥测，API Key 只写不读，凭据脱敏与敏感路径防穿越 |

## 完整文档

<img src="docs/images/icons/book.svg" width="22" height="22" alt="" />

| 文档 | 内容 |
| --- | --- |
| [docs/features.md](docs/features.md) | 全部功能说明 |
| [docs/screenshots.md](docs/screenshots.md) | 安卓、桌面端与管理页截图 |
| [docs/cli.md](docs/cli.md) | rokbot 命令行：部署、管理员、环境检查、更新回滚、打包 |
| [docs/migrate-from-grokbot.md](docs/migrate-from-grokbot.md) | 从 Grok Bot 迁移 Bot、记忆、技能、例程与聊天记录 |
| [docs/usage-report.md](docs/usage-report.md) | 用量报表接口与界面结构 |
| [docs/multi-tenant.md](docs/multi-tenant.md) | 一台 Host 供多人使用：角色、隔离、迁移与回滚、box、已知局限 |
| [docs/multi-tenant-troubleshooting.md](docs/multi-tenant-troubleshooting.md) | 多用户排障手册：box 503、回滚路径、成员 403 与常用诊断命令 |
| [docs/deployment.md](docs/deployment.md) | 部署步骤、脚本参数、初始化与模型配置 |
| [docs/clients.md](docs/clients.md) | 支持版本、各端构建命令与 Host 分发 |
| [docs/architecture-overview.md](docs/architecture-overview.md) | 架构概览 |
| [docs/faq.md](docs/faq.md) | 常见问题与分发合规说明 |
| [docs/voice-call-setup.md](docs/voice-call-setup.md) | 语音通话配置教程（推荐 OpenRouter Fish Audio） |
| [docs/releases/2026-12-06.md](docs/releases/2026-12-06.md) | 2026-12-06 更新说明（桌面与网页 1.7.4、安卓 `1.27.0-rokbot.11`、iOS 重打、低延迟流式语音与多账号切换） |
| [docs/releases/2026-12-05.md](docs/releases/2026-12-05.md) | 2026-12-05 更新说明（桌面与网页 1.7.0、流式语音通话与 AGC、任务进度胶囊与主动互动、多租户细粒度权限、Web 移动端对齐） |
| [docs/releases/2026-12-03.md](docs/releases/2026-12-03.md) | 2026-12-03 更新说明（后台 5 组 24 页导航与视觉升级、多 Box 按 Bot 路由/No-Box、图片与上下文提速、客户端修复） |
| [docs/releases/2026-12-02.md](docs/releases/2026-12-02.md) | 2026-12-02 更新说明（多租户、Box 三档、Instabox、外部 Tailcat 与客户端修复） |
| [docs/AGENT_DEPLOY.md](docs/AGENT_DEPLOY.md) | 写给 AI 编程助手的部署手册 |
| [docs/AI-INSTALL.md](docs/AI-INSTALL.md) | `host/deploy.py` 部署、日常运维与备份恢复 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 完整技术架构与目录结构 |
| [docs/PATCHING_WORKFLOW.md](docs/PATCHING_WORKFLOW.md) | 补丁基线与维护流程 |
| [docs/REBRAND_COMPAT.md](docs/REBRAND_COMPAT.md) | 重命名对照与旧环境迁移（英文） |
| [tests/e2e/README.md](tests/e2e/README.md) | 端到端测试运行方法 |
| [SECURITY.md](SECURITY.md) | 漏洞报告与部署安全建议 |

## 交流群

欢迎加入 RokBot 交流群（中文 QQ 群），遇到问题可以先在群里问问。

群号：**750656288**

进群链接：[点击加入 rokbot 交流群](https://qun.qq.com/universal-share/share?ac=1&authKey=gORH354lqrMiX3k04g8qfJKAcWpikn%2Bn%2BFC2gFXSgbvjV2QpYHlCqdU%2F%2F7KKCPKi&busi_data=eyJncm91cENvZGUiOiI3NTA2NTYyODgiLCJ0b2tlbiI6IlQrSjYzME85UnM1THFvNDYwUWdqdnRwMUpoNjJiUjJwUkRLcUFzd1dQRlFndWpoNGNyQU9mc2dKb3R1YTZub0kiLCJ1aW4iOiI5NTEwNDI5MDUifQ%3D%3D&data=gfg-oBITsknPF-YGFRgYXqLusdSEzBcz82-x0usZYd87aXQUHN5MlGAuhy5Hknqk59wKpgzCjjygwwZsPLtpQA&svctype=4&tempid=h5_group_info)

## 许可

<img src="docs/images/icons/scale.svg" width="22" height="22" alt="" /> RokBot 使用 [RokBot Noncommercial License 1.0](LICENSE)（中文译文见同一文件后半部分，以英文版为准）：允许个人使用、自托管、学习、修改与非商业分发，禁止任何商业用途。源自 ProkBot 的部分同时受 [ProkBot Noncommercial License 1.0](LICENSES/ProkBot-Noncommercial-1.0.txt) 约束；衍生关系与第三方声明见 [NOTICE](NOTICE)，合规说明见 [docs/faq.md](docs/faq.md#分发与合规说明)。

## 致谢

本项目基于 [ProkBot](https://gitee.com/ahaduoduoduo/ProkBot) 和 [ferretgeek/prokbot-plus](https://github.com/ferretgeek/prokbot-plus) 开发，并受到 `rakazo` 在自托管部署方面工作的启发，在此致谢。感谢社区开发者 `@qq124414` 独立维护纯鸿蒙原生客户端 [RokBot-for-HarmonyOS-NEXT](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT)。友情链接：[LINUX DO](https://linux.do)。

## 免责声明

RokBot 是独立的开源项目，与 xAI、官方 Grok Bot 及 Cursor / Anysphere 没有任何关联，也未获得其认可；Grok、Grok Bot 及相关名称和标志归各自的权利人所有。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。
