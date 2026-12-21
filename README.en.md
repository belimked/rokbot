<p align="center">
  <img src="assets/logo/rokbot-logo.svg" width="112" alt="RokBot" />
</p>

<h1 align="center">RokBot</h1>

<p align="center">
  A private AI assistant on your own server: your data stays local, you choose the models, and you can pick up where you left off on web, desktop or phone.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Noncommercial%201.0-f59e0b?style=flat-square" alt="License: RokBot Noncommercial License 1.0" /></a>
  <a href="docs/clients.en.md"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android%20%7C%20Web-111827?style=flat-square" alt="Platforms: macOS, Windows, Linux, iOS, Android, Web" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Deploy-Docker%20Compose-0ea5e9?style=flat-square" alt="Deploy: Docker Compose" /></a>
  <a href="https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT"><img src="https://img.shields.io/badge/HarmonyOS%20NEXT-Community%20Beta-0a59f7?style=flat-square" alt="HarmonyOS NEXT: Community Client (Beta)" /></a>
</p>

<p align="center">
  <a href="docs/media/rokbot-promo.mp4">
    <img src="docs/media/rokbot-promo-teaser.webp" width="800" alt="RokBot promo teaser: streaming voice calls, task progress capsule, multi-user isolation, Instabox cloud desktop, multi-Bot group chat, local Canvas, and 1.7.1 6-platform handoff" />
  </a>
  <br />
  <sub><a href="docs/media/rokbot-promo.mp4">Watch the full promo video (93 seconds, Chinese narration with bilingual ZH/EN subtitles)</a></sub>
</p>

<!-- 用户可在 GitHub 网页编辑器中把 mp4 拖入此处，生成 user-attachments 链接后即可内嵌播放 -->

<p align="center">
  <a href="README.md">简体中文</a> ·
  <strong>English</strong> ·
  <a href="README.tr.md">Türkçe</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#get-the-clients">Get the Clients</a> ·
  <a href="#features">Features</a> ·
  <a href="#new-directions--roadmap">Roadmap</a> ·
  <a href="#how-rokbot-differs-from-upstream">Upstream Comparison</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="https://rokbot.cosfoc.com">Website & Live Demos</a> ·
  <a href="https://qun.qq.com/universal-share/share?ac=1&authKey=gORH354lqrMiX3k04g8qfJKAcWpikn%2Bn%2BFC2gFXSgbvjV2QpYHlCqdU%2F%2F7KKCPKi&busi_data=eyJncm91cENvZGUiOiI3NTA2NTYyODgiLCJ0b2tlbiI6IlQrSjYzME85UnM1THFvNDYwUWdqdnRwMUpoNjJiUjJwUkRLcUFzd1dQRlFndWpoNGNyQU9mc2dKb3R1YTZub0kiLCJ1aW4iOiI5NTEwNDI5MDUifQ%3D%3D&data=gfg-oBITsknPF-YGFRgYXqLusdSEzBcz82-x0usZYd87aXQUHN5MlGAuhy5Hknqk59wKpgzCjjygwwZsPLtpQA&svctype=4&tempid=h5_group_info">Community</a>
</p>

## Quick Start

<img src="docs/images/icons/rocket.svg" width="22" height="22" alt="" /> RokBot has two parts: the **Host**, which runs in Docker on your own machine together with the Linux desktop your Bots work in, and the **clients** (web, desktop, phone) that connect to it. The three steps below take you from nothing to chatting with your first Bot without leaving this page.

### Before you start

| You need | Notes |
| --- | --- |
| A server or an always-on computer | Linux (amd64) or macOS. For ARM64 Linux and Apple Silicon, read "ARM machines" below first |
| Docker | Docker Engine 26.0+ and Compose v2.26+ |
| git and Python 3.9+ | To run the deploy script `host/deploy.py`; the python3 that ships with macOS works |
| An API key for a model service | Any service compatible with OpenAI Chat Completions, OpenAI Responses or Anthropic Messages |
| Node.js 22.12+ | Only for step 3, which builds the web client |

### Recommended configuration

For one Host running a single Bot for personal or family use, **2 cores and 4 GB RAM** is the floor and **4 cores and 8 GB RAM** is the recommendation. Both numbers come from deploying from scratch on a 2C4G and a 4C8G VM and running the full feature pass (pairing, attachments, two real conversations, cancel, history after restart), plus the measured footprint of a production instance over about a week: Host peak 0.9 GB, execution desktop 1.7 GB, and roughly 13 GB for both images together. Two timed runs on 2C2G never finished.

| Resource | Minimum | Recommended | Why |
| --- | --- | --- | --- |
| CPU | 2 cores | 4 cores | The first build of the Host and desktop images is the heaviest step |
| Memory | 4 GB | 8 GB | About 0.9 GB for the Host and 1.7 GB for the desktop, leaving room for the build and the system |
| Disk | 20 GB free | 40 GB free | Around 13 GB of images plus build cache, volumes and backups |

A few settings decide the footprint directly. They live in `~/rokbot/.env`, which `python3 deploy.py init` writes:

| Variable | Default | When to change it |
| --- | --- | --- |
| `ROKBOT_LISTEN_ADDRESS` | `127.0.0.1` | Set it to the server's LAN address when other devices should connect; behind a firewall `0.0.0.0` works, but published Docker ports bypass ufw |
| `ROKBOT_BOX_SHM_SIZE` | `1gb` | Raise it when Bots drive a browser or other heavy desktop work, otherwise Chrome tends to crash |
| `ROKBOT_BOX_MEM_LIMIT` | `0` (unlimited) | Cap the execution desktop, for example `4g`, when the machine also runs other things |
| `ROKBOT_REMOTE_BOX_DESKTOP` | `0` (off) | The Bot desktop is off by default: Bots use the terminal and files only, get no screen tools, and the clients show no Computer entry. Set it to `1` and rebuild the Host when Bots should operate a browser or other graphical apps |
| `ROKBOT_DESKTOP_IDLE_MINUTES` | `30` | Each Bot that used the computer keeps its own desktop (:2, :3, ...). One that runs no task and has no viewer is parked after this many idle minutes (processes stop, the Chrome sign-ins stay, the next computer use starts it again); under memory pressure after `ROKBOT_DESKTOP_PRESSURE_IDLE_MINUTES` (`5`). `ROKBOT_DESKTOP_IDLE_PARK=0` turns it off |
| `ROKBOT_PUBLIC_URL` | empty | The address clients should use; `init --public-url` writes it |
| `ROKBOT_WEB_PUBLIC_URL` | empty | The web client's own address. It must differ from `ROKBOT_PUBLIC_URL`, and `--public-url` does not write it. When the web client is opened through an HTTPS reverse proxy (Tailscale Serve included), set it to the web client's address in the browser (no path; `init --web-public-url` writes it); otherwise web sign-in fails with 403 "Use the web client sign-in page" |
| `TZ` | `Asia/Singapore` | Set your own zone, for example `Asia/Shanghai` |

There is no `ROKBOT_BOX_CPU_LIMIT`; to limit CPU, add `cpus` to the `box` service in `host/release/compose.yaml`.

In short: start at 4 cores and 8 GB when you can; a 2C4G machine still works, just do not stack other clients and services on top of it.

### 1. Deploy the Host

```bash
git clone https://github.com/hongfaqiu/rokbot.git rokbot-src
cd rokbot-src/host
python3 deploy.py doctor     # check Docker, Compose version, architecture and desktop compatibility
python3 deploy.py init       # write ~/rokbot/.env; listens on 127.0.0.1:18080 only by default
python3 deploy.py up         # build and start the Host and the execution desktop
python3 deploy.py setup-key  # print the one-time setup key for the next step
```

The first `up` downloads the original files from their official public sources, verifies them strictly and builds the images on your machine. It needs a fair amount of free disk space and takes longer than later updates. Once the build is done everything runs locally, and the command prints the admin and web client addresses.

To reach this Host from other devices on your LAN or over the internet, pass `--public-url <the address clients will enter>` to `init`, plus `--listen` when needed; see the [Deployment Guide](docs/deployment.en.md).

### 2. Set the admin password and add a model

1. Open `http://127.0.0.1:18080/admin`, enter the setup key from step 1 and set an admin password (12–128 characters).
2. Go to **Models & clients → Models** and add a model service: pick the API format, then fill in the Base URL and API key.
3. Fetch the model list, create a model profile, test the connection and make it the default route.

### 3. Open the web client and start chatting

The web client is the quickest one to get running, and you do not have to find an installer yourself. Go back to the repository root and run:

```bash
cd ..    # from host/ back to the repository root, rokbot-src
node web/patchers/patch.mjs --upload http://127.0.0.1:18080
```

The tool downloads and verifies the pinned official installer, builds the web client bundle from it and installs the bundle on your Host. It asks for the admin password in the terminal; you can also put it in the `ROKBOT_ADMIN_PASSWORD` environment variable.

Then go back to the admin console, open **Web client** and click **Open in this browser** in the top right. Create a Bot and start chatting.

### Next steps

| You want to | Do this |
| --- | --- |
| Use a desktop or phone client | Build and install one as described in [Get the Clients](#get-the-clients), create a 6-digit pairing code under **Computers & devices → Devices & pairing** in the admin console, then enter the Host address and the code in the client |
| Use the web client on another device | Open `<Host address>/web/` in a browser (`http://127.0.0.1:18081/web/` on the Host itself) and sign in with a 6-digit pairing code |
| Share one Host with several people | The administrator creates accounts or sends invite links under **System → Users**; each member's Bots, memories and devices are invisible to the others; see the [multi-user guide](docs/multi-tenant.en.md) |
| Reach your Host from outside | Turn on the built-in Tailcat network under **Remote access** in the admin console, or use Tailscale or an HTTPS reverse proxy; see the [FAQ](docs/faq.en.md) |
| Update | Run `git pull --ff-only` in `rokbot-src`, then `python3 deploy.py update` in `host/`. It builds the new version first, then backs up your data and switches over |
| Back up | `python3 deploy.py backup`; restoring is covered in the [operations guide](docs/AI-INSTALL.en.md) |
| Check status and logs | `python3 deploy.py status` and `python3 deploy.py logs` |
| Move over from Grok Bot | Import your Bots, memories and skills with the [migration guide](docs/migrate-from-grokbot.md) (Chinese) |
| Let an AI assistant deploy it | Hand [docs/AGENT_DEPLOY.en.md](docs/AGENT_DEPLOY.en.md) to Claude Code, Cursor, Codex or another coding assistant |

<details>
<summary><strong>ARM machines (Apple Silicon / ARM64 servers)</strong></summary>

Host runs natively on arm64; the execution desktop (`box`) is built on the upstream Cursor official image (`public.ecr.aws/k0i0n2g5/cursorenvironments/universal`), which is amd64 only, so the commands above stop at the architecture check unless amd64 support is prepared first, and the desktop never starts. There are two ways out:

- **Emulate on the same machine (simplest, experimental)**: on Linux, install `qemu-user-static binfmt-support` and run `sudo update-binfmts --enable qemu-x86_64`; on Apple Silicon, enable Rosetta. Then run `python3 deploy.py doctor` as above: it is ready only when `desktop` reports `emulated-amd64`, after which run `init` and `up`. This path is marked experimental; the actual speed depends on the workload, and heavy desktop work is noticeably slower.
- **Split deployment (more reliable)**: let the ARM machine run only the Host, adding `--host-only` to both `doctor` and `init` (`python3 deploy.py --host-only doctor`, `python3 deploy.py --host-only init`), then `python3 deploy.py up`. Put the execution desktop on a separate amd64 Linux machine: follow "Separate execution computer" in [`host/README.md`](host/README.md) to deploy the execution node, then open the node configuration in the admin page, enter the node address and key, and enable it. Until the node is enabled, the admin page opens and the containers may look healthy, but the chat core does not start.

Full steps are in [docs/AI-INSTALL.en.md](docs/AI-INSTALL.en.md) and [docs/faq.en.md](docs/faq.en.md).

</details>

<details>
<summary><strong>Use the <code>rokbot</code> CLI instead of <code>deploy.py</code></strong></summary>

`rokbot` puts deployment, admin setup, environment checks, update and rollback, and local packing behind one command. It needs only Node.js 20+ and calls the same `host/deploy.py` underneath. It is published to npm, so you do not have to clone the repository first:

```bash
npx rokbot doctor                  # check Node, Docker, ports, disk and certificates
npx rokbot init --mode source      # wizard: source mode, writes the config
npx rokbot up                      # start the Host and the execution desktop
npx rokbot admin                   # set the admin password for the first time
```

For regular use, install it globally and then call `rokbot` directly:

```bash
npm i -g rokbot
rokbot --version
```

You can also stay in the source tree and run `bash scripts/install-cli.sh`, which links `rokbot` into `~/.local/bin`.

Image mode needs Host and box images that you supply yourself (this repository publishes no images); source mode does not. See the [CLI guide](docs/cli.md) (Chinese) for everything else.

</details>

More options, offline installs and split deployments are in the [Deployment Guide](docs/deployment.en.md) · [AI Assistant Deployment Guide](docs/AGENT_DEPLOY.en.md) · [Operations & Backup](docs/AI-INSTALL.en.md).

## Get the Clients

<!-- clients:start -->
<img src="docs/images/icons/download.svg" width="22" height="22" alt="" /> Every client connects only to your own Host. This repository neither contains nor distributes installers: each client is built on your own computer from the official installer with the patch tools in this repository. Run the commands below from the repository root.

| Platform | Command | Notes |
| --- | --- | --- |
| Web client | `node web/patchers/patch.mjs --upload <Host address>` | This is step 3 of the Quick Start |
| macOS (Apple Silicon) | `node mac/patchers/desktop/patch.mjs` | Run on macOS; builds `mac/output.noindex/RokBot.app` |
| Windows (x64) | `node windows/patchers/desktop/patch.mjs` | Run on Windows; the installer and the portable build go to `windows/output/` |
| Linux (x64 / arm64) | `node linux/patchers/desktop/patch.mjs --arch x64` | `.deb`, `.tar.gz` and a portable folder go to `linux/output/`; use `--arch arm64` for arm64 |
| Android | `node android/release/patch-android.mjs --input-apk <official.xapk> --output-apk <output.apk> --dev-signing --keystore <your key file>` | Bring the official package yourself; the key file is created if it does not exist, and later upgrades must use the same one |
| iOS | `python3 ios/release/patch-ios.py --input <decrypted.ipa> --output <new folder> --bundle-id dev.rokbot.local` | Bring a decrypted official IPA yourself, then sign and install the output with your own certificate |
| HarmonyOS NEXT (Community · Beta) | See [RokBot-for-HarmonyOS-NEXT](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT) (DevEco Studio auto-signing or `ohpm` + `hvigorw` + `hdc`) | Community-maintained pure native client (ArkTS / API 26, no official package needed); core features work with unmodified Host, optional `host-patch/` unlocks full capabilities |

- Without `--source`, the desktop and web tools download the pinned official installer and verify its size and SHA-256. The desktop tools need Node.js 22.12+.
- You supply the official Android and iOS packages yourself: the Android package can be obtained from [APKPure](https://apkpure.com/grok-bot/ai.x.grok.bot) and the iOS package (IPA) from [IPA Filezone](https://ipafilezone.com/app/x-corp/grok-bot/6794501026).
- Once a client is installed, create a 6-digit pairing code under **Computers & devices → Devices & pairing** in the admin console and enter the Host address and the code in the client.
- Later upgrades can go through the Host: the admin uploads the new installer under **Client updates** and publishes it. Paired desktop and Android clients then check, verify and upgrade by themselves; iOS installs through `itms-services` or an AltStore / SideStore source.
- **HarmonyOS NEXT (Community-maintained):** Independently maintained by `@qq124414` ([GitHub repo](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT) · [LINUX DO post](https://linux.do/t/topic/3313512)) as a pure native ArkTS client (API 26) supporting phones, foldables, and tablets without any official binary. Currently in Beta (aligned with the 2026-11-30 1.27.0 baseline); for personal devices, clone in DevEco Studio (HarmonyOS SDK 26) with automatic signing enabled. Core chat and management features work directly against an unmodified Host, while enhanced capabilities (QR pairing, inline VNC, Huawei Push Kit, self-hosted `.hap` updates, etc.) require that repo's optional `host-patch/`. Back up your Host data before testing, and report issues or PRs in that repository.

Supported official versions, per-platform options and signing details are in [Getting the Clients](docs/clients.en.md).
<!-- clients:end -->

## Features

Open a group for the details and screenshots.

<details>
<summary><img src="docs/images/icons/server.svg" width="18" height="18" alt="" /> <strong>Self-hosting & Data</strong>: your data and API keys stay on your machine; pick any model, seven scenario routes with fallbacks</summary>

<img src="site/img/admin-models.webp" width="420" align="right" alt="Admin console Models & clients → Models page: providers, profiles and default route" />

- **Your data stays on your machine:** the Host and the execution desktop run in Docker on your server; chats, files, settings and API keys live on local volumes, and telemetry is off on every client.
- **Choose your own models:** works with OpenAI Chat Completions, OpenAI Responses and Anthropic Messages, so you decide which provider and model to use.
- **Per-scenario model routing & force reload:** input suggestions, context compaction, memory extraction, auto-review, sub-agents, routines and proactive reminders can each use their own model and reasoning effort, and any single Bot can have its own model too; pending model changes support force-applying reloads.
- **Automatic fallback when the main model fails:** each route takes up to 8 fallback models; on error RokBot switches automatically, and never swaps models in the middle of a reply that has started streaming.
- **Migrate from Grok Bot:** read the local Grok Bot data in one click, or copy a migration prompt so Grok Bot exports its memories, skills and routines; review, then import, as often as you like without duplicates. See the [migration guide](docs/migrate-from-grokbot.md) (Chinese).
- **Grouped & polished admin console:** organized into 5 sidebar groups (`Daily`, `Bot`, `Computers & devices`, `Models & clients`, `System`) across 24 top-level pages with at most 2 tabs per page (Voice, Images & video, Web tools, and Users each get their own page); each page loads only its own modules and collapses into a menu on narrow screens.
- **No cloud account needed:** pair with a single-use 6-digit code, and reach the Host remotely through the built-in Tailcat network, Tailscale or an HTTPS reverse proxy; when `ROKBOT_TAILCAT_EXTERNAL_DIR` points to a native launchd Tailcat node on the host machine, **Remote access** displays its live status, connection link and QR code read-only.

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-migrate.webp" width="200" alt="Android client Migrate from Grok Bot page" /><br /><sub>Migrate from Grok Bot</sub></td>
    <td align="center"><img src="docs/images/readme/android-scenario-models.webp" width="200" alt="Android client seven scenario model routes" /><br /><sub>7 scenario routes</sub></td>
    <td align="center"><img src="site/img/admin-network-external.webp" width="380" alt="Admin console Remote access showing an external native Tailcat node" /><br /><sub>Remote access (external Tailcat)</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/users.svg" width="18" height="18" alt="" /> <strong>Multi-user, Fine-grained Permissions & 3-tier Box Modes</strong>: per-user policies, web multi-account vault and reversible rollback</summary>

<img src="site/img/admin-tenant-users.webp" width="420" align="right" alt="Admin console System → Users list and per-user Box status" />

- **How to enable:** on the first boot after upgrading to the multi-tenant Host, existing Bots, memories and libraries migrate idempotently into the primary administrator (`default`). Open **System → Users** in the admin console to add users, create invite links and switch Box allocation modes live without restarting the Host.
- **How members join and role boundaries:**
  - The administrator creates accounts directly (picking `member` / `admin` and a Box preset) or issues a **single-use invite link** (`/invite/<token>`) so a member can set their own username and password; the admin can also issue per-user 6-digit pairing codes.
  - Members sign in to the web client (`/web/login`), desktop or mobile apps with username/password or a pairing code and can change their own password; the web client includes a multi-account vault for switching accounts and mobile gestures/login aligned with Android; **members cannot sign in to the Host admin console** (returns 403 `member-console-closed` with a link to `/web/login`).
  - Members inherit Host-level settings by default, and administrators can configure per-user permissions (such as voice calls and model switching), virtual computer access and per-user model policies under **System → Users**; any cross-user access to another person's Bots, chats, memories or transcripts returns **404**.
- **Choosing a Box mode:**
  - `shared` (resource-saving): one shared container (`rokbot-tenant-box-shared`) backed by a named volume `/data/users` (`0711`), deterministic non-root POSIX UIDs (`20000–59999`) and `0700` per-user directories enforced by the Linux kernel.
  - `per-user` (default): starts an on-demand container and isolated Docker bridge network per user with `2C4G` (`standard`) / `4C8G` (`high`) quotas, idle auto-stop and a concurrency cap (`maxRunning`); stopping a Box or deleting a user cleans up both the container and its network.
  - `advanced`: supports a local Docker pool or an external `ROKBOT_BOX_MANAGER_URL` service, enforces `maxContainers` with FIFO queueing (returns **202** `queued` and starts automatically as slots free up) and supports per-user quota or dedicated-host overrides.
  - If the hardened image Host has neither a mounted Docker socket nor `ROKBOT_BOX_MANAGER_URL`, starting a Box returns an actionable **503** with remediation steps instead of 500.
- **How to roll back:** run `rokbot tenants status` to check migration state, `rokbot tenants rollback` to merge all user data back into the legacy paths and persist `rolled_back` (name collisions write into `merged-from-<id>/` without overwriting primary admin files), and `rokbot tenants migrate` to re-enable multi-tenant directories later. See [docs/multi-tenant.en.md](docs/multi-tenant.en.md) and [docs/multi-tenant-troubleshooting.en.md](docs/multi-tenant-troubleshooting.en.md).

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="site/img/admin-tenant-box-mode.webp" width="380" alt="Admin console three-tier tenant Box mode selector" /><br /><sub>3-tier Box mode dialog</sub></td>
    <td align="center"><img src="site/img/admin-tenant-box-quota.webp" width="380" alt="Admin console per-user Box quota and running state dialog" /><br /><sub>Per-user Box quota & state</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/devices.svg" width="18" height="18" alt="" /> <strong>Every Platform & 1.7.0 Upgrade</strong>: Desktop & Web 1.7.0, Web multi-account & mobile parity with Android, new Windows installer</summary>

<img src="site/img/desktop-chat.webp" width="420" align="right" alt="Desktop chat window" />

- **Six platforms:** web, Mac, Windows, Linux (x64 / arm64), Android and iOS all connect to one Host, so a task you start on your computer can be followed on your phone.
- **Desktop 1.7.0 & delta auto-update:** macOS, Windows and Linux desktop bases are upgraded to **1.7.0** (with a redesigned Windows setup wizard and smooth wheel forwarding from the floating composer dock), checking for new versions through Client updates on your own Host with delta patches since 1.3.3.
- **Web multi-account & mobile parity:** the web client adds a multi-account vault with unified account/connection switching, and aligns its mobile layout, gesture navigation and login flow with Android.
- **Android upgrades in place:** Android releases (`1.27.0-rokbot.7`) are all signed with the RokBot release key, so a new version installs over the old one without uninstalling, with native screens, system share and a native image viewer.

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="docs/images/windows-installer/wizard-phases.png" width="300" alt="Redesigned Windows setup wizard showing phase progress" /><br /><sub>Windows setup wizard</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-sidebar-groups.webp" width="340" alt="Desktop 1.7.0 conversation list grouped by status" /><br /><sub>Desktop 1.7.0 grouped sidebar</sub></td>
    <td align="center"><img src="docs/images/readme/web-settings-main.webp" width="300" alt="Web 1.7.0 General settings, account/connection switcher and Bot avatars" /><br /><sub>Web 1.7.0 settings &amp; account switcher</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/readme/android-chat-home.webp" width="180" alt="Android 1.27.0-rokbot.7 chat home screen" /><br /><sub>Android 1.27 chat home</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-bot-details.webp" width="340" alt="Desktop 1.7.0 Bot details with task progress and proactive entries" /><br /><sub>Desktop 1.7.0 Bot details</sub></td>
    <td align="center"><img src="docs/images/readme/web-login-mobile.webp" width="140" alt="Web mobile login matching the Android layout" /><br /><sub>Web mobile parity with Android</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/message.svg" width="18" height="18" alt="" /> <strong>Chat Experience</strong>: suggestions, inline completion, streaming voice, image generation, uploads of any size</summary>

- **Input suggestions:** when the composer has focus, suggestions written from the current conversation appear above it and send with one tap; a blank chat shows only your quick phrases, which live on the Host and sync across clients. Turn the bar off entirely, or only the AI-generated part.
- **Inline completion:** gray ghost text suggests the rest of the sentence as you type; press Tab or the Right Arrow to accept. IME-aware, and it has its own switch.
- **Fast, and never from the wrong Bot:** suggestions are kept per Bot and prefetched after each Bot reply, so focus-to-suggestion time dropped from about 1960 ms to about 165 ms; a shimmer shows while they generate, and the settings sit at the top level of Settings.
- **Uploads without a size limit:** files between your computer and the Bot's workspace are streamed in chunks, with no per-file size limit by default.
- **Image generation:** image and video generation each take their own model, results come back as attachments, and the desktop media viewer supports batch download.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-suggestions.webp" width="190" alt="Android client input suggestions above the composer" /><br /><sub>Android input suggestions</sub></td>
    <td align="center"><img src="docs/images/readme/android-suggestions-settings.webp" width="190" alt="Android client input suggestions settings" /><br /><sub>Suggestion settings</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-suggestions.webp" width="340" alt="Desktop 1.7.0 input suggestions above the composer" /><br /><sub>Desktop suggestions</sub></td>
    <td align="center"><img src="site/img/android-image-generation.webp" width="190" alt="Android client chatting with a design Bot that generates images" /><br /><sub>Image generation</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/message.svg" width="18" height="18" alt="" /> <strong>Streaming Voice Calls & Live Tuning</strong>: sentence-chunked prefetch TTS, live voice/speed picker, VAD hysteresis and mic AGC</summary>

- **Sentence-chunked prefetch TTS:** as the model streams text deltas during a voice call, an internal SSE channel (`voice-call-stream`) splits clauses into sentence-sized synthesis jobs with prefetching, cutting first-audio latency while skipping empty-response retries on voice-call turns.
- **Fallback caching & smooth playback:** `VoiceSynthesis` remembers WAV-to-PCM fallbacks per provider/endpoint/model, coalesces tiny upstream chunks with a `240 ms` initial jitter buffer, and preserves native WAV sample rates for per-voice previews.
- **VAD hysteresis & mic AGC:** `VoiceActivity` uses onset/hold hysteresis to avoid clipping soft syllables, `normalizeAsrPcm` lifts quiet non-AGC speech conservatively, and Desktop/Web enable Chromium `autoGainControl: true` on voice calls by default.
- **Live call-bar controls & Android entry:** click the call-bar gear to pick voice and speaking speed per Bot live, and Android 1.27 enables the voice-call entry by default.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/web-voice-call-settings.webp" width="380" alt="Web call-bar gear tray picking per-Bot voice and speaking speed live" /><br /><sub>Live call-bar voice &amp; speed picker</sub></td>
    <td align="center"><img src="site/img/admin-voice.webp" width="380" alt="Admin console voice providers and multi-voice candidate catalog" /><br /><sub>Admin console voice catalog</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/bot.svg" width="18" height="18" alt="" /> <strong>Task Progress Capsule & Proactive Check-ins</strong>: Muse-style floating capsule, live activity, stop-turn cleanup and quiet hours</summary>

- **Muse-style task progress capsule:** desktop, web and Android show a collapsible floating capsule in the header with a visibility toggle, accurate active task counts and live execution summaries; stopping or canceling a turn cleans up unfinished tracked tasks automatically.
- **Persona-adaptive proactive interactions:** `proactive-engine` lets Bots perform background check-ins adapted to their persona; desktop, web, Android settings and Bot details support global/per-Bot quiet hours and one-click test check-ins.
- **Dedicated scenario route:** **Models** adds a 7th scenario route (`proactive`) so background check-ins can use a fast, lightweight model.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/web-task-capsule.webp" width="380" alt="Header Muse-style task progress capsule popover with live activity summary" /><br /><sub>Web task progress capsule</sub></td>
    <td align="center"><img src="docs/images/readme/web-proactive-settings.webp" width="380" alt="Proactive check-in settings, quiet hours and recent history" /><br /><sub>Web proactive &amp; quiet hours</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-task-capsule.webp" width="190" alt="Android 1.27 header Muse-style task progress capsule popover and voice-call entry" /><br /><sub>Android 1.27 task capsule</sub></td>
    <td align="center"><img src="docs/images/readme/android-task-progress.webp" width="190" alt="Android 1.27 Bot task progress, live background workers and recent activity" /><br /><sub>Android 1.27 tasks &amp; workers</sub></td>
    <td align="center"><img src="docs/images/readme/android-proactive-settings.webp" width="190" alt="Android 1.27 proactive settings, quiet hours and per-Bot persona rules" /><br /><sub>Android 1.27 proactive settings</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/canvas.svg" width="18" height="18" alt="" /> <strong>Canvas</strong>: interactive pages built by Bots and hosted on your own Host</summary>

- **Interactive pages from your Bots:** a Bot writes web pages, charts and small tools as canvases, hosted by your own Host with no official cloud involved.
- **Opens inside the app:** web, desktop, Android and iOS open canvases in the app itself.
- **Private by default, public on demand:** a new canvas is visible only to you; sharing creates a public link you can copy or regenerate, and unsharing kills the link at once.
- **Canvas list in Bot details:** see, open and manage every canvas a Bot has created from its details page.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/desktop-canvas-view.webp" width="380" alt="Desktop 1.7.0 live interactive canvas rendered in-app (demo data)" /><br /><sub>Live canvas view (demo data)</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-canvas-card.webp" width="380" alt="Desktop 1.7.0 inline canvas preview card in chat" /><br /><sub>Inline canvas card</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/chart.svg" width="18" height="18" alt="" /> <strong>Usage Statistics</strong>: every model call recorded, visible on every client, CSV export</summary>

<img src="docs/images/readme/android-usage.webp" width="200" align="right" alt="Android client usage report" />

- **Every call recorded:** the Host records the model, Bot, duration and status of every model call.
- **On every client:** the admin console, desktop and web settings, Android and iOS all have a usage report with time ranges, filters, trends, breakdowns and per-request detail.
- **CSV export:** export the report as CSV; the API is described in [docs/usage-report.md](docs/usage-report.md) (Chinese).

<br clear="right" />

</details>

<details>
<summary><img src="docs/images/icons/bot.svg" width="18" height="18" alt="" /> <strong>Bots That Manage Themselves</strong>: memory, routines, skills, new Bots and in-chat forms</summary>

<img src="docs/images/readme/android-bot-detail.webp" width="200" align="right" alt="Android client Bot details with routines, library, the Bot's computer and instructions" />

- **Memory:** a Bot can update and recall its long-term memory on your own Host.
- **Routines:** a Bot can edit its own routines and check their run history.
- **Task progress capsule & proactive check-ins:** desktop, web and Android feature a Muse-style floating task progress capsule (collapsible, toggleable, showing live execution summaries and clearing stopped tasks on cancel) alongside persona-adaptive proactive interactions and quiet hours.
- **Profile edits:** a Bot can update its own profile.
- **Skill writing:** a Bot can write and update its own skills.
- **New Bots:** a Bot can create new agents directly.
- **Reasoning effort:** a Bot can adjust its own reasoning effort.
- **Forms in chat:** when a Bot needs more information, it pops up a form in the conversation for you to fill in.

<br clear="right" />

</details>

<details>
<summary><img src="docs/images/icons/users.svg" width="18" height="18" alt="" /> <strong>Group Chats</strong>: up to 6 Bots working together in one group</summary>

- **Multi-Bot group chats:** bring several Bots into one group to work together, up to 6 Bots per group.
- **Android group creation matches desktop:** Android now creates groups on a single page with a "To:" recipient bar, and names groups the same way desktop does.
- **Create while you pick:** you can create a new Bot right from the member picker and add it to the group.
- **Automatic rollback:** if group creation fails, completed steps are undone so no half-built group is left behind.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-chat-list.webp" width="190" alt="Android client chat list grouped into Needs attention, In progress, Unread, and Read" /><br /><sub>Chat list grouped by status</sub></td>
    <td align="center"><img src="docs/images/readme/android-create-group.webp" width="190" alt="Android client Create group chat with recipient picker" /><br /><sub>Android create group</sub></td>
    <td align="center"><img src="docs/images/readme/android-group-chat.webp" width="190" alt="Android client multi-Bot group chat" /><br /><sub>Android group chat</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/readme/desktop-create-group.webp" width="260" alt="Desktop 1.7.0 New group dialog" /><br /><sub>Desktop new group</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-group-chat.webp" width="260" alt="Desktop 1.7.0 multi-Bot group chat" /><br /><sub>Desktop group chat</sub></td>
    <td align="center"><img src="docs/images/readme/desktop-group-members.webp" width="260" alt="Desktop 1.7.0 group details and member settings" /><br /><sub>Group details &amp; members</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/palette.svg" width="18" height="18" alt="" /> <strong>RokBot's Own Design</strong>: RokBot’s own controls, animated avatars and icons</summary>

- **RokBot's own pickers and controls:** settings and Bot details use official-styled `Select`, `Button` and `Section` components, shown as bottom sheets on Android.
- **Light and dark themes:** menus, bottom sheets and settings follow the system theme and the Chinese or English interface.
- **Animated avatars:** Bots use RokBot animated avatars by default, across 26 shapes, with an in-app style switcher.
- **Unified icons & About page:** the desktop, in-app and standalone About / Disclaimer / GitHub links page all use the RokBot mark.

<table>
  <tr>
    <td align="center"><img src="docs/images/readme/android-settings.webp" width="190" alt="Android client Settings with RokBot top-level entries" /><br /><sub>Settings with RokBot entries</sub></td>
    <td align="center"><img src="site/img/android-models.webp" width="190" alt="Android client model settings page" /><br /><sub>Model settings</sub></td>
    <td align="center"><img src="docs/images/readme/android-avatar-style.webp" width="190" alt="Android client animated Bot icon style picker" /><br /><sub>Bot icon styles</sub></td>
    <td align="center"><img src="docs/images/readme/android-connection.webp" width="190" alt="Android client Connection and diagnostics with Host URL and Device ID masked" /><br /><sub>Connection &amp; diagnostics</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/monitor.svg" width="18" height="18" alt="" /> <strong>Remote Computer, Multi-Box Registry & Instabox</strong>: per-Bot cloud/local desktop routing, no-box mode and local control</summary>

<img src="site/img/desktop-live-vnc.webp" width="420" align="right" alt="Desktop client watching and taking over the Bot's computer live" />

- **The Bot's computer:** a built-in Linux desktop container where you can watch and take over the Bot live over VNC.
- **Remote execution nodes, multi-Box registry & one-click Instabox:** under **Computers & devices → Execution**, register multiple local, remote, or Instabox execution backends, bind `executionBoxId` per Bot, or set `none` (no-box mode, running locally without silent fallback); or enter an Instabox API key (used in memory only, never written to disk or logs) to provision the cloud desktop, install the host-direct box, publish private port 18443 and write the edge cookie in one click.
- **Work on your own computer:** a Bot can run commands and drive the GUI on a Mac, and run local commands on Windows (the desktop media viewer supports right-click Copy / Save image and a batch-download lightbox).
- **No open ports:** clients connect out to the Host, so your computer never opens a port; sensitive actions go through auto-review and approval cards first.
- **Reading is not limited to a folder:** a Bot can read files, list folders and copy files to its own computer from anywhere on yours, except SSH/GPG keys, cloud and GitHub CLI credentials, keychains, browser passwords and cookies, credential files and RokBot's own sign-in data (also when reached through a symlink). Writing, deleting and copying files onto your computer still go through approval or auto-review first.

<br clear="right" />

<table>
  <tr>
    <td align="center"><img src="site/img/admin-instabox.webp" width="420" alt="Admin console Execution environment one-click Instabox onboarding form" /><br /><sub>One-click Instabox onboarding</sub></td>
  </tr>
</table>

</details>

<details>
<summary><img src="docs/images/icons/terminal.svg" width="18" height="18" alt="" /> <strong>rokbot CLI</strong>: deploy, update, roll back and pack with one command</summary>

- **One command for operations:** `rokbot` covers deployment, admin setup, environment checks, update and rollback, and local packing. It needs only Node.js 20+ and has no third-party dependencies.
- **Install once:** `npm i -g rokbot` for a global install, or skip installing and run `npx rokbot`; from the source tree you can also run `bash scripts/install-cli.sh` to link it into `~/.local/bin`. Then use `rokbot doctor`, `rokbot init`, `rokbot up` and `rokbot update`.
- **Updates you can undo:** each update backs up first and records a rollback point, so `rokbot rollback` takes you back; see the [CLI guide](docs/cli.md) (Chinese).

</details>

See [docs/features.en.md](docs/features.en.md) for the full feature guide, [Screenshots](docs/screenshots.en.md) for more screens, and the [2026-12-05 release notes](docs/releases/2026-12-05.md) (Chinese) for recent changes.

## New Directions & Roadmap

<img src="docs/images/icons/map.svg" width="22" height="22" alt="" /> The following features are in development or planned and **are not available yet**:

| Feature | Description | Status |
| --- | --- | --- |
| iOS feature parity | The iOS client catches up on inline completion, in-app canvas and sharing, and other new features | In development |

## How RokBot Differs from Upstream

<img src="docs/images/icons/compare.svg" width="22" height="22" alt="" /> RokBot is derived from the upstream open-source projects [ProkBot](https://gitee.com/ahaduoduoduo/ProkBot) and [ferretgeek/prokbot-plus](https://github.com/ferretgeek/prokbot-plus) (see [NOTICE](NOTICE)).

| Area | Official app | ProkBot | prokbot-plus | RokBot |
| --- | --- | --- | --- | --- |
| Hosting & admin console | Official cloud | Self-hosted Docker | Self-hosted, with ARM64 and backup/restore | Self-hosted source or image builds, 5-group/24-page admin console and diagnostics |
| Multi-user & permissions | Single account | Single user | Single user | Per-user isolation, single-use invite links, per-user permissions & model policies, reversible rollback |
| Execution computers (Box) | Official cloud | Single Docker container | Single Docker container | 3-tier tenant Box (shared/per-user/pool), multi-Box registry, per-Bot binding or no-box, one-click Instabox |
| Model routing & usage | Official models only | Bring your own model | Per-Bot routes and fallbacks | 7 scenario routes (incl. proactive) with up to 8 fallbacks, force model reload, TTFT/throughput & CSV usage |
| Tasks & proactive collaboration | Official cloud | None | None | Muse-style task progress capsule (toggleable & stop-turn cleanup) + persona-adaptive proactive check-ins & quiet hours |
| Clients & updates | Official apps | macOS, iOS | Adds Windows and web | Six platforms (adds Linux & native Android 1.27), desktop 1.7.0 delta auto-update, Web multi-account & mobile parity |
| Chat & Bots | Official cloud features | Core chat and cloud desktop | App catalog, webhooks, usage stats | Input suggestions & completion, local canvas, self-managing Bots, 6-Bot group chats, local file/GUI control |
| Privacy & security | Official account and telemetry | Telemetry off | Telemetry off | Telemetry off everywhere, write-only API keys, log redaction & symlink-safe local read guards |

## Documentation

<img src="docs/images/icons/book.svg" width="22" height="22" alt="" />

| Document | Contents |
| --- | --- |
| [docs/features.en.md](docs/features.en.md) | Full feature guide |
| [docs/screenshots.en.md](docs/screenshots.en.md) | Android, desktop and admin console screenshots |
| [docs/cli.md](docs/cli.md) | rokbot CLI: deployment, admin, checks, update and rollback, packing (Chinese) |
| [docs/migrate-from-grokbot.md](docs/migrate-from-grokbot.md) | Migrating Bots, memories, skills, routines and chats from Grok Bot (Chinese) |
| [docs/usage-report.md](docs/usage-report.md) | Usage report API and screen structure (Chinese) |
| [docs/multi-tenant.en.md](docs/multi-tenant.en.md) | Running one Host for several users: roles, isolation, migration and rollback, boxes, limitations |
| [docs/multi-tenant-troubleshooting.en.md](docs/multi-tenant-troubleshooting.en.md) | Multi-user troubleshooting: box 503, rollback directory roots, member 403, diagnostics |
| [docs/deployment.en.md](docs/deployment.en.md) | Deployment steps, script flags, initialization and model setup |
| [docs/clients.en.md](docs/clients.en.md) | Supported versions, per-platform build commands and Host distribution |
| [docs/architecture-overview.en.md](docs/architecture-overview.en.md) | Architecture overview |
| [docs/faq.en.md](docs/faq.en.md) | FAQ and distribution/compliance notes |
| [docs/releases/2026-12-05.md](docs/releases/2026-12-05.md) | 2026-12-05 release notes (Desktop & Web 1.7.0, streaming voice calls & AGC, task progress capsule & proactive check-ins, per-user permissions, Web mobile parity) (Chinese) |
| [docs/releases/2026-12-03.md](docs/releases/2026-12-03.md) | 2026-12-03 release notes (5-group/24-page admin nav & visual polish, multi-Box per-Bot routing/no-box, image & context latency, client fixes) (Chinese) |
| [docs/releases/2026-12-02.md](docs/releases/2026-12-02.md) | 2026-12-02 release notes (multi-tenant, 3-tier Box modes, Instabox, external Tailcat, client fixes) (Chinese) |
| [docs/AGENT_DEPLOY.en.md](docs/AGENT_DEPLOY.en.md) | Deployment runbook for AI coding agents |
| [docs/AI-INSTALL.en.md](docs/AI-INSTALL.en.md) | `host/deploy.py` deployment, operations and backup/restore |
| [docs/ARCHITECTURE.en.md](docs/ARCHITECTURE.en.md) | Full technical architecture and directory layout |
| [docs/PATCHING_WORKFLOW.en.md](docs/PATCHING_WORKFLOW.en.md) | Patch baselines and maintenance workflow |
| [docs/REBRAND_COMPAT.md](docs/REBRAND_COMPAT.md) | Rename registry and migration from older setups |
| [tests/e2e/README.md](tests/e2e/README.md) | How to run the end-to-end tests |
| [SECURITY.md](SECURITY.md) | Vulnerability reporting and deployment security advice |

## Community

The RokBot community group is a Chinese-language QQ group; feel free to ask there first if you run into problems.

Group number: **750656288**

Join link: [Join the rokbot community group](https://qun.qq.com/universal-share/share?ac=1&authKey=gORH354lqrMiX3k04g8qfJKAcWpikn%2Bn%2BFC2gFXSgbvjV2QpYHlCqdU%2F%2F7KKCPKi&busi_data=eyJncm91cENvZGUiOiI3NTA2NTYyODgiLCJ0b2tlbiI6IlQrSjYzME85UnM1THFvNDYwUWdqdnRwMUpoNjJiUjJwUkRLcUFzd1dQRlFndWpoNGNyQU9mc2dKb3R1YTZub0kiLCJ1aW4iOiI5NTEwNDI5MDUifQ%3D%3D&data=gfg-oBITsknPF-YGFRgYXqLusdSEzBcz82-x0usZYd87aXQUHN5MlGAuhy5Hknqk59wKpgzCjjygwwZsPLtpQA&svctype=4&tempid=h5_group_info)

## License

<img src="docs/images/icons/scale.svg" width="22" height="22" alt="" /> RokBot is licensed under the [RokBot Noncommercial License 1.0](LICENSE): personal use, self-hosting, study, modification and noncommercial redistribution are permitted, and all commercial use is prohibited. Portions derived from ProkBot also remain under the [ProkBot Noncommercial License 1.0](LICENSES/ProkBot-Noncommercial-1.0.txt). See [NOTICE](NOTICE) for derivation and third-party notices, and [docs/faq.en.md](docs/faq.en.md#distribution--compliance) for compliance notes.

## Acknowledgements

RokBot builds on [ProkBot](https://gitee.com/ahaduoduoduo/ProkBot) and [ferretgeek/prokbot-plus](https://github.com/ferretgeek/prokbot-plus), and drew on `rakazo`'s work on self-hosted deployment. Our thanks to all of them, and to `@qq124414` for independently maintaining the community HarmonyOS NEXT native client [RokBot-for-HarmonyOS-NEXT](https://github.com/qq124414/RokBot-for-HarmonyOS-NEXT). Friends: [LINUX DO](https://linux.do).

## Disclaimer

RokBot is an independent open-source project and is not affiliated with or endorsed by xAI, official Grok Bot, or Cursor / Anysphere; Grok, Grok Bot and related names and marks belong to their respective owners. Please report security issues privately via [SECURITY.md](SECURITY.md).
