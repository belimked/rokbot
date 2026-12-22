# 部署指南

[返回首页](../README.md) · [English](deployment.en.md) · [客户端获取](clients.md) · [AI 助手部署手册](AGENT_DEPLOY.md) · [高级运维与备份](AI-INSTALL.md)

RokBot 是一个面向个人的自托管 AI 助手。Agent 服务端（Host）和 Bot 的执行桌面（`box`）都用 Docker 部署在你自己的机器上，模型调用走你配置的 OpenAI 或 Anthropic 兼容接口。macOS、Windows、Linux、Android、iOS 客户端和网页版只连接你自己的 Host。对话、文件、配置和 API Key 都保存在 Host 的数据卷里。

## 1. 部署 Host 和执行容器

准备一台装好 Docker 的 Linux 或 macOS 服务器（Docker Engine 26.0+、Compose v2.26+）。Linux 只支持 amd64；ARM64 的 Linux 需要先注册 x86-64 的 QEMU/binfmt。macOS 支持 Apple Silicon，但执行桌面以模拟 amd64 运行，`deploy.py doctor` 会把它标成 `emulated-amd64`。默认走**源码模式**：在服务器上直接从源码构建 Host 和执行桌面两个容器，不依赖任何预构建镜像，也不需要登录任何镜像仓库。

仓库是公开的，直接 clone 即可（不需要 GitHub 账号），然后在 `host/` 目录用 `deploy.py` 部署：

```bash
# 克隆仓库；已登录 GitHub CLI 时可以用 gh
gh repo clone hongfaqiu/rokbot rokbot-src
# 没有 gh 时用 git：git clone https://github.com/hongfaqiu/rokbot.git rokbot-src

cd rokbot-src/host
python3 deploy.py doctor   # 检查 Docker、Compose 版本、架构和桌面兼容性
python3 deploy.py init     # 写入 ~/rokbot/.env，不会覆盖已有实例
python3 deploy.py up       # 构建并启动 Host 和执行桌面
python3 deploy.py setup-key  # 读取一次性初始化密钥
```

首次构建会从官方公开来源下载原版文件并严格校验，需要 Python 3.9+（`deploy.py` 实测在 3.9 上可用，官方推荐 3.10+）、Docker Engine 26.0+、Compose v2.26+，以及较多可用磁盘空间（由构建缓存和镜像占用，具体量取决于机器）；构建期间需要能访问原版文件来源。构建之后 Compose 使用本地的 `rokbot-host:local` 和 `rokbot-box-input:7891cb0`，不再需要拉取任何镜像。`up` 依次完成以下工作：

1. 下载并校验原版文件，构建 Host 镜像和桌面镜像；
2. 启动 Host 和 `box` 容器；
3. 如果 Compose 支持，等待健康检查通过；
4. 打印管理页和网页版的地址。

**ARM 机器**：Host 镜像支持 `linux/arm64`，但执行桌面 `box` 基于上游 Cursor 官方镜像（`public.ecr.aws/k0i0n2g5/cursorenvironments/universal`），只有 amd64。ARM64 Linux 需注册 `qemu-user-static binfmt-support` 并 `sudo update-binfmts --enable qemu-x86_64`，Apple Silicon 需启用 Rosetta；`doctor` 的 `desktop` 显示 `emulated-amd64` 才算就绪（实验，速度取决于任务）。要更稳就分开部署：ARM 机用 `--host-only`（`doctor` 也加）只跑 Host，执行桌面放到另一台 amd64 Linux，见 [`host/README.md`](../host/README.md) 的「分开部署执行电脑」。README 的「快速开始」和 [AI 助手部署手册](AI-INSTALL.md)、[常见问题](faq.md) 有同样说明。

> [!TIP]
> - **交给 AI 部署**：把 [`docs/AGENT_DEPLOY.md`](AGENT_DEPLOY.md) 发给 Claude Code、Cursor、Codex 等 AI 编程助手，它会按手册完成环境检查、部署和验收。
> - **用 `rokbot` 命令行**：`npx rokbot init --mode source` 会 clone 仓库、写入配置，之后的启动和更新同样由 `host/deploy.py` 完成（也可以用 `npx rokbot up`），见[命令行工具](cli.md)。
> - **离线构建**：已有原版文件时，用 `python3 deploy.py up --host-archive <host.tgz> --box-archive <box.tar.gz>` 跳过下载，全离线的预缓存说明见 [`host/README.md`](../host/README.md)。
> - **镜像模式**（可选）：本仓库不发布容器镜像。只有你已经有 Host 和 box 两个镜像（自己用 `host/release/build-docker.py` 构建、`docker load` 导入，或别人提供）时，才改用镜像模式的 Compose 文件启动，并在 `.env` 里填 `ROKBOT_HOST_IMAGE` 和 `ROKBOT_BOX_IMAGE`；两项留空时 `install-images.sh` 会直接报错。两种方式二选一。

## 2. 初始化 Host 并连接客户端

1. 读取一次性初始化密钥（源码模式下由 `deploy.py` 读取）：
   ```bash
   cd rokbot-src/host
   python3 deploy.py setup-key
   ```
2. 用浏览器打开管理页 `http://127.0.0.1:18080/admin`，输入初始化密钥，设置管理员密码（12–128 位）。
3. 连接客户端：
   - **原生客户端**：先按[客户端获取与构建](clients.md#获取客户端)取得客户端。在管理页「设备与通知」创建 6 位配对码，在 macOS、Windows、Linux、Android 或 iOS 客户端中输入 Host 地址和配对码；也可以直接用管理员密码登录。
     已经登录的人也可以在客户端左下角头像菜单点「添加新设备」，给自己的账号生成配对码（同样 6 位、5 分钟、只能用一次）。这由管理页「设备与通知 → 添加设备 → 允许用户自己添加设备」控制，默认开；关掉后客户端菜单里没有这一项，设备已经生成、还没用的配对码也一并作废。设备列表里会写「由 <设备名> 添加」。
   - **网页版**：默认启用，地址是 `http://127.0.0.1:18081/web/`。网页版界面包不在默认构建里，第一次使用前需要按 [`web/README.md`](../web/README.md) 生成界面包，并在管理页「网页版」上传（源码模式下也可以在 `deploy.py up` 时加 `--web-bundle` 直接打进镜像）。

## 3. 配置模型

在管理页「对话模型」（`/admin?view=model`），或用管理员密码配对的客户端设置里：

1. 添加模型服务：选择接口格式（OpenAI Chat、OpenAI Responses 或 Anthropic），填写 Base URL 和 API Key；
2. 读取模型列表，创建模型档案并测试连接；
3. 设置默认路由；需要时，为单个 Bot 或 6 个调用场景单独设置路由和备用模型。

保存后就可以创建 Bot、开始对话了。

## 4. Bot 的电脑（VNC）

**默认关闭**：三个 compose 文件都把 `ROKBOT_REMOTE_BOX_DESKTOP` 默认成 `0`。Bot 仍能在 `box` 里用终端和文件，但没有截屏、点按等屏幕工具；Host 把所有账号当作「虚拟电脑权限已关闭」处理，客户端的「电脑」入口隐藏，管理页的权限开关显示为关闭。要打开，在 `.env` 里写 `ROKBOT_REMOTE_BOX_DESKTOP=1` 并重建 Host（`python3 deploy.py update`）。下面的说明只在打开后适用。

「Bot 的电脑」的实时画面由 Host 转发到 `box` 容器里的 noVNC。`box` 里有两个 noVNC 实例，**只能指向第二个**：

| 端口 | 是什么 | 能否切换显示 |
| --- | --- | --- |
| `6080` | 镜像自带的 noVNC，固定指向 :1（镜像自检用的空桌面） | 不能。它没有 token 插件，`?token=N` 被忽略，永远显示 :1 |
| `6081` | 共享 noVNC（`start-desktop.sh` 在设置了 `SAND_NOVNC_TOKEN` 时启动） | 能。按 token 选显示：token 目录里是 `N: localhost:<5900 + N>`，`?token=2` → `localhost:5902` |

Bot 实际操作的会话桌面是 :2、:3…，所以 Host 必须指向 6081。`compose.yaml` 和 `docker-compose.images.yml` 现在把两个查看槽都默认成 `http://box:6081`：

```yaml
ROKBOT_VNC_URL: ${ROKBOT_VNC_URL:-http://box:6081}
ROKBOT_FORK_VNC_URL: ${ROKBOT_FORK_VNC_URL:-http://box:6081}
```

**升级注意**：升级前部署的 `.env` 或旧 compose 文件里若写着 `ROKBOT_VNC_URL: http://box:6080`，这个值会覆盖默认值。请改成 `http://box:6081`（`ROKBOT_FORK_VNC_URL` 原本就是 6081，可保持不变），再重建 Host（`host/deploy.py update`，或不带 `--no-recreate` 的 `docker compose up -d host`）才生效。Host 启动时会把这个误配置记进日志（`[vnc] ...`），而电脑画面会一直停在空桌面。

两个变量语义相同（都要 6081），只是保留 `ROKBOT_FORK_VNC_URL` 以兼容老部署和分槽覆盖；已经没有理由再让它们填不同端口。

## 5. 帮助中心：系统助手和「我要反馈/吐槽」（可选）

帮助中心是另外部署的服务：它有 RokBot 使用帮助的知识库，也收用户的反馈、由人工客服回复。Host 用四个变量接入，默认都是空（三个 compose 文件都已透传）：

| 变量 | 是什么 |
| --- | --- |
| `ROKBOT_HELP_API_URL` | 帮助中心给 Host 用的内网地址（Host 容器要能访问） |
| `ROKBOT_HELP_PUBLIC_URL` | 用户浏览器打开的公网地址（https） |
| `ROKBOT_HELP_HOST_ID` | 本 Host 在帮助中心登记的名字 |
| `ROKBOT_HELP_SECRET` | 帮助中心发给本 Host 的密钥（32 字节 base64url），不要写进仓库 |

- `API_URL`、`HOST_ID`、`SECRET` 都填了，Host 给**每个未停用的账号**（包括管理员）建一个「系统助手」：启动时、每 10 分钟、新建账号后各检查一次，缺了就补。它首要回答 RokBot 怎么用，先查帮助知识库再分步骤回答并注明出处，查不到就引导用户反馈；也能顺手做一次性的小事（写一段话、改文案、翻译、总结、列清单），长期或要连业务系统的活建议招学徒。升级后已有的系统助手会在下次检查时自动换成新的固定资料。它不能删除、名字/岗位/职责不能改，不占账号的 Bot 数量上限，不参与知识库学习和主动关心，也不能被选为专家。对应关系存在 `/data/system-assistants.json`。
- 帮助知识库由 Host 服务代为查询（Bot 的运行环境不直接访问外部地址）；帮助中心连不上时系统助手会如实说「帮助知识库暂时连不上」。
- 再填上 `PUBLIC_URL`，客户端左下角头像菜单出现「我要反馈/吐槽」，打开帮助中心的反馈窗口（Host 签一张 10 分钟有效的票据，用户不用再登录）；客服回复后头像上出现红点。
- 改完 `.env` 重建 Host（`python3 deploy.py update`）。四个变量都留空时没有系统助手和反馈入口，其余功能不受影响；之后再清空变量，已经建好的系统助手保留，只是不再补建。
- **对话脉络和每日失败案例**（和帮助中心一起默认开启）：Host 每 20 秒问一次帮助中心有没有转人工的请求，有就从**该用户自己名下**的 Bot 对话里按关键词挑出相关片段和最近的出错，脱敏后交给客服；每天 01:30（北京时间，每台 Host 错开 0–10 分钟）把前一天的失败案例（出错、30 分钟没回复、工具连续失败、Bot 说做不到、用户反复要求）脱敏后交给帮助中心，失败每 15 分钟重试，重启后补交最近 3 天没交的，进度记在 `/data/help-cases.json`。Host 只读对话记录，不改任何东西；凭证保险箱不可用时不发原文。帮助中心是旧版（没有这些接口）时安静跳过。要关掉，在 `.env` 里加 `ROKBOT_HELP_CASES=0` 再重建（三个 compose 文件都已透传）。

## 6. GitHub 令牌：学徒从 GitHub 学技能（可选）

学徒学习期会从 GitHub 公开仓库挑技能（管理页「学习」里「学徒从 GitHub 学技能」，默认关，装上的技能全 Host 的 Bot 共用，见 [client-ux-v2 §17](client-ux-v2.md)）。不配令牌也能用：未认证时 GitHub 每个出口 IP 每小时 60 次、搜索每分钟 10 次，Host 每天只列一次仓库（约 6 次），正文走 `raw.githubusercontent.com` 不占限额。同一出口 IP 后面有很多机器时可以配一个：

| 变量 | 是什么 |
| --- | --- |
| `ROKBOT_GITHUB_TOKEN` | GitHub 个人令牌（fine-grained，只读公开仓库即可，不要给任何权限），不要写进仓库 |

令牌只留在 Host 服务进程里，只发给 `api.github.com`；不进日志，也不传给运行时和 Bot 的运行环境。三个 compose 文件都已透传，改完 `.env` 重建 Host。

## 进阶部署与运维

- AI 编程助手执行手册（环境检查、源码构建、可选预构建镜像、发版与排障）：[`docs/AGENT_DEPLOY.md`](AGENT_DEPLOY.md)
- 使用 `host/deploy.py` 源码部署、分机部署与数据卷备份恢复：[`docs/AI-INSTALL.md`](AI-INSTALL.md)
- 外网访问、局域网连接与数据备份常见问题：[`docs/faq.md`](faq.md)
- 部署安全建议与漏洞报告：[`SECURITY.md`](../SECURITY.md)
