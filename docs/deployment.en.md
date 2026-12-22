# Deployment Guide

[Back to Home](../README.en.md) · [简体中文](deployment.md) · [Getting the Clients](clients.en.md) · [AI Agent Deploy Runbook](AGENT_DEPLOY.en.md) · [Operations & Backup](AI-INSTALL.en.md)

RokBot is a self-hosted AI assistant for personal use. The agent server (the Host) and the Bot's desktop (`box`) run in Docker on your own machine, and model calls go to the OpenAI- or Anthropic-compatible endpoints you configure. The macOS, Windows, Linux, Android and iOS clients and the web client connect only to your Host. Conversations, files, settings and API keys stay on the Host's data volumes.

## 1. Deploy the Host and the execution container

You need a Linux or macOS server with Docker (Engine 26.0+ and Compose v2.26+). Linux is amd64 only; an ARM64 Linux host needs x86-64 QEMU/binfmt registered first. macOS works on Apple Silicon, but the execution desktop runs as emulated amd64 there and `deploy.py doctor` reports it as `emulated-amd64`. The default path is **source mode**: build the Host and the execution desktop containers from source on your own server, with no prebuilt images and no registry login.

The repository is public, so a plain clone is enough (no GitHub account needed). Then deploy from the `host/` directory with `deploy.py`:

```bash
# Clone the repository; if you are signed in to the GitHub CLI you can use gh
gh repo clone hongfaqiu/rokbot rokbot-src
# Without gh, use git: git clone https://github.com/hongfaqiu/rokbot.git rokbot-src

cd rokbot-src/host
python3 deploy.py doctor   # check Docker, Compose version, architecture and desktop compatibility
python3 deploy.py init     # write ~/rokbot/.env; never overwrites an existing deployment
python3 deploy.py up       # build and start the Host and the execution desktop
python3 deploy.py setup-key  # print the one-time setup key
```

The first build downloads the original files from their official public sources and verifies them strictly. It needs Python 3.9+ (`deploy.py` was tested on 3.9; 3.10+ is recommended), Docker Engine 26.0+, Compose v2.26+, and a fair amount of free disk space (used by build caches and images; the exact size depends on the machine), and network access to the original file sources during the build. After that, Compose uses the local `rokbot-host:local` and `rokbot-box-input:7891cb0` images and pulls nothing. `up` does the following, in order:

1. Downloads and verifies the original files and builds the Host and desktop images.
2. Starts the Host and `box` containers.
3. Waits for the health checks to pass, if your Compose version supports it.
4. Prints the admin console and web client addresses.

> [!TIP]
> - **Let an AI agent deploy it:** give [`docs/AGENT_DEPLOY.en.md`](AGENT_DEPLOY.en.md) to an AI coding assistant such as Claude Code, Cursor or Codex. It will run the environment checks, the deployment and the acceptance steps from the runbook.
> - **Use the `rokbot` CLI:** `npx rokbot init --mode source` clones the repository and writes the config; starting and updating also go through `host/deploy.py` (or `npx rokbot up`). See the [CLI guide](cli.md) (Chinese).
> - **Offline builds:** with the original files already at hand, `python3 deploy.py up --host-archive <host.tgz> --box-archive <box.tar.gz>` skips the download; see [`host/README.en.md`](../host/README.en.md) for fully offline pre-caching.
> - **Image mode** (optional): this repository publishes no container images. Only when you already have both the Host and box images (built with `host/release/build-docker.py`, loaded with `docker load`, or supplied by someone else) you can skip source mode, start with the image-mode Compose file and set `ROKBOT_HOST_IMAGE` / `ROKBOT_BOX_IMAGE` in `.env`; `install-images.sh` stops with an error while either is empty. Pick one of the two.

## 2. Initialize the Host and connect a client

1. Get the one-time setup key (in source mode, let `deploy.py` read it):
   ```bash
   cd rokbot-src/host
   python3 deploy.py setup-key
   ```
2. Open the admin console at `http://127.0.0.1:18080/admin`, enter the setup key and set an admin password (12–128 characters).
3. Connect a client:
   - **Native clients:** first get a client as described in [Getting the clients](clients.en.md#getting-the-clients). Create a 6-digit pairing code under Devices & notifications in the admin console. Then enter the Host address and the code in the macOS, Windows, Linux, Android or iOS client. You can also sign in with the admin password.
     Someone already signed in can also choose "Add a new device" in the avatar menu at the bottom left of the client to make a pairing code for their own account (also 6 characters, 5 minutes, one use). This is controlled by "Let users add their own devices" under Devices & notifications → Adding devices in the admin console and is on by default. When it is off, the menu item is gone and unused codes made by devices stop working. The device list shows "Added by <device name>".
   - **Web client:** enabled by default at `http://127.0.0.1:18081/web/`. The web client bundle is not part of the default build. Before first use, build the bundle as described in [`web/README.en.md`](../web/README.en.md) and upload it on the Web client page of the admin console (in source mode you can also pass `--web-bundle` to `deploy.py up` to build it into the image).

## 3. Configure models

Open the Chat model page of the admin console (`/admin?view=model`), or the settings of a client paired with the admin password:

1. Add a model service: choose the API format (OpenAI Chat, OpenAI Responses or Anthropic), then enter the base URL and API key.
2. Fetch the model list, create a model profile and test the connection.
3. Set the default route. If needed, give individual Bots or the 6 scenarios their own routes and fallbacks.

Once saved, you can create Bots and start chatting.

## 4. The Bot's computer (VNC)

The live "Bot computer" view is proxied by the Host to the noVNC instances inside the `box` container. A box runs two noVNC instances, and **only the second one can be used**:

| Port | What it is | Can it switch displays? |
| --- | --- | --- |
| `6080` | The image's own noVNC, pinned to :1 (the empty desktop the image checks itself) | No. It has no token plugin, ignores `?token=N` and always shows :1 |
| `6081` | The shared noVNC (`start-desktop.sh` starts it when `SAND_NOVNC_TOKEN` is set) | Yes. It selects by token: the token directory maps `N: localhost:<5900 + N>`, so `?token=2` -> `localhost:5902` |

The session desktop the Bot actually draws on is :2, :3, ..., so the Host must point at 6081. `compose.yaml` and `docker-compose.images.yml` now default both viewer slots to `http://box:6081`:

```yaml
ROKBOT_VNC_URL: ${ROKBOT_VNC_URL:-http://box:6081}
ROKBOT_FORK_VNC_URL: ${ROKBOT_FORK_VNC_URL:-http://box:6081}
```

**Upgrade note**: a `.env` or older compose file from before this change may still say `ROKBOT_VNC_URL: http://box:6080`; that value overrides the default. Change it to `http://box:6081` (`ROKBOT_FORK_VNC_URL` was already 6081 and can stay), then recreate the Host (`host/deploy.py update`, or `docker compose up -d host` without `--no-recreate`) for it to take effect. The Host logs such a misconfiguration at startup (`[vnc] ...`), while the computer view stays on the empty desktop.

The two variables now mean the same thing (both must be 6081); `ROKBOT_FORK_VNC_URL` is kept only for older deployments and per-slot overrides, and there is no reason to point them at different ports any more.

## Further operations

- Runbook for AI coding assistants (preflight checks, source builds, optional prebuilt images, releases and troubleshooting): [`docs/AGENT_DEPLOY.en.md`](AGENT_DEPLOY.en.md)
- Source deployments with `host/deploy.py`, split deployments, and volume backup & recovery: [`docs/AI-INSTALL.en.md`](AI-INSTALL.en.md)
- Remote access, LAN connectivity, and backup FAQ: [`docs/faq.en.md`](faq.en.md)
- Security advice and vulnerability reporting: [`SECURITY.md`](../SECURITY.md)
