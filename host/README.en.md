# RokBot Host

[简体中文](README.md)

A self-hosted RokBot server (`https://github.com/hongfaqiu/rokbot`). The Host builds on Linux amd64 / arm64; the official execution desktop is amd64 only, so an ARM machine pairs with a separate amd64 node or emulates it (experimental). Requires Python 3.10+ and Docker Compose v2.

See the [deployment guide](../docs/AI-INSTALL.en.md) for the full steps and the [technical documentation](../docs/ARCHITECTURE.en.md) for how it works.

## Usage

Run in the `host/` directory:

```sh
python3 deploy.py doctor
python3 deploy.py init
python3 deploy.py up
```

A new installation listens only on loopback by default; set a custom address during `init` (`python3 deploy.py init --help`). For an existing instance use `update`, not another `init`. First-time setup, models and pairing are in the deployment guide.

## Offline builds

By default the build downloads the originals from pinned sources and verifies them strictly; versions are in `recipes/host/manifest.json`. With the originals already at hand:

```sh
python3 deploy.py up --host-archive /path/to/host.tgz --box-archive /path/to/box.tar.gz
```

- A verified Box archive is tagged `rokbot-box-input:7891cb0` and used by Compose directly (image mode needs your own Host and box images, set through `ROKBOT_HOST_IMAGE` / `ROKBOT_BOX_IMAGE`; `ROKBOT_HOST_ARCHIVE_URL` overrides the archive download location). Offline archives are checked by their config digest, whatever image store Docker uses.
- For an existing instance replace `up` with `update`; to build without starting, `release/build-docker.py` takes the same options.
- These options only replace the original downloads. A fully offline build also needs the base images, system packages and npm dependencies cached, and a single ARM machine needs amd64 `busybox:1.37`. A standalone ARM Host takes no `--box-archive`.
- `release/patch-host.py --archive ORIGINAL --output NEW_DIRECTORY` generates the Host files on their own, with fixed byte copies and additions only, no decompilation.

## Data and backups

```sh
python3 deploy.py backup < /dev/null
```

- A single-machine deployment backs up `host-data`, `box-home` and `box-workspace`; a standalone Host has only `host-data`, and the execution node backs up `gateway-data` and the two desktop volumes separately.
- A backup holds only volume archives and a checksum manifest, **not images, the instance's `.env` or the host system**. Volumes hold pairing identities, model keys, chats and workspace files; keep backups private.
- A backup pauses running containers and restores their state afterwards. `update` builds the candidate first, then stops the old services and backs up. A split deployment is not an atomic snapshot across machines; stop writes on both sides.
- **Scheduled backups with only the newest client packages**: `python3 deploy.py backup --updates latest < /dev/null`. The `host-data` archive then leaves out the files under `updates/artifacts/` and `updates/deltas/`; the installer, ASAR and deltas of the newest release of every update feed (platform, architecture and track) are stored as separate files in the backup's `updates-latest/`, while `updates.json` and the manifest signing key stay in the volume archive. Files identical to the previous backup (same size, modification time and catalogue sha256) are hard-linked, not copied again, and `rsync --link-dest` keeps them deduplicated offsite. Full packages of older releases are not backed up, so after a restore no deltas can be generated from them. If the update catalogue cannot be read, the backup falls back to a complete archive. These backups use the `rokbot-volumes/v2` manifest, which older `deploy.py` versions refuse; `recover` and `release/backup.py restore` verify `updates-latest/` and write it back into `updates/` after unpacking the volume. The default (`--updates all`) and the backup taken by `update` stay complete.

**Recover into a new instance**: keep the volume backup, the original `.env`, the matching code revision and the images separately; `serviceImages` in the manifest records full image IDs, and the target Docker must already have those images. First confirm that the original instance and any copy of its identity elsewhere are stopped, and never run `down -v` on the original project. The example below is a single-machine loopback setup; replace the directory and project name. To keep existing pairings working, recreate the original address with `--listen`, `--port` and `--public-url` on `init`. A standalone Host adds `--host-only` before `init`.

```sh
python3 deploy.py --home "$HOME/rokbot-restored" --project rokbot-restored init < /dev/null
python3 deploy.py --home "$HOME/rokbot-restored" recover --directory /path/to/backup < /dev/null
python3 deploy.py --home "$HOME/rokbot-restored" status < /dev/null
```

`recover` checks the volumes, project name, topology and local image IDs, unpacks only into the new project and starts it with the recorded images only, without building, pulling or touching the original volumes. Afterwards, read old chats and files back with an original device. If startup fails, the new project's volumes are kept and the original instance is not restarted automatically.

If an old manifest lacks complete `serviceImages`, or the exact images are not on this machine, the instance cannot be brought back automatically; do not guess a version from a `:local` tag. To restore data only, use `python3 release/backup.py restore --project rokbot-data-only --directory /path/to/backup --image <verified image ID> < /dev/null`; it starts nothing, and a standalone execution node uses the same entry point.

On one Docker daemon, the deployment tool uses locks so that a project is not changed concurrently and a recovered copy does not go online twice. Different daemons share no locks; the operator makes sure each identity runs only once. A crash can leave a lock behind: check the services and running operations first, and do not treat removing locks as a routine step. A project whose name ends in `_restore-in-progress` is an unfinished recovery; do not start it, and retry with another empty project.

## Separate execution computer

On the Host machine (an ARM64 box, for example) run `python3 deploy.py --host-only doctor` to check, then `python3 deploy.py --host-only init`, then `python3 deploy.py up`. Deploy the execution node from `host/` on a second **amd64 Linux** machine:

```sh
python3 release/build-docker.py --box-only
# Set a random ROKBOT_NODE_TOKEN of at least 32 characters; add --box-archive above for an offline image
docker compose -f release/compose.execution.yaml up -d --build
```

Then enter the node's address and key on the Host admin page and enable it. In `--host-only` mode the chat core starts only after a model is configured and the node is enabled; without a node the admin page opens and the container may look healthy, but chat does not work.

- LAN access: set `ROKBOT_NODE_LISTEN_ADDRESS=0.0.0.0`; the default port is 18443.
- Embedded network: set `ROKBOT_TAILCAT_ENABLED=1`; advanced options are `ROKBOT_TAILCAT_RELAY` and `ROKBOT_TAILCAT_DERP_MAP_URL`.

<a id="capacity-benchmark"></a>
## Whole-machine benchmark

`bench/` compares the whole-machine resource use of two versions on the same machine. It is not a backup tool and does not set hardware minimums. Run it only on dedicated, authorized non-production Linux virtual machines, never with production services, volumes or credentials.

| `--mode` | What is sampled |
| --- | --- |
| `x86-local` | Single machine: `host` and `box` on an amd64 Host |
| `arm-split` | Split: `host` on the arm64 Host; `gateway` and `box` on a second amd64 machine (with `--role desktop`), both with the same `--run-id` |
| `arm-emulated` | Emulated single machine (experimental): `host` and the emulated amd64 `box` on arm64 |
| `host-only` | `host` only, for setup and idle diagnostics; no capacity verdict |

```sh
R=/path/to/private-bench
python3 -B bench/bench.py sample --isolated-guest --mode x86-local --role host \
  --project benchdemo --run-id before-1 --out "$R/BEFORE/1/host.jsonl" --interval 5 --duration 5400
python3 -B bench/bench.py validate "$R/BEFORE/1" > "$R/round-report.json"
python3 -B bench/bench.py compare --before "$R/BEFORE" --after "$R/AFTER" > "$R/comparison.json"
```

- The sampler needs a VM recognized by `systemd-detect-virt --vm`, cgroup v2 and the local Docker socket; bare metal, WSL, containers and remote or rootless Docker are refused. Start building or loading only after stderr reports `sampling-ready`.
- Each round directory needs `run.json`, `actions.jsonl` and each role's samples. The rules for fields and phases (`build`, `cold`, `idle`, `chat`, `desktop`, `restart`, `soak`, `concurrent`) are in [`bench/evidence.py`](bench/evidence.py), with examples in [`tests/benchmark_checks.py`](tests/benchmark_checks.py). Only measurements from real clients against an external model API count; `soak` needs at least one hour of real load per round.
- `compare` needs at least three pairs of baseline and candidate rounds under the same conditions, keeping failed rounds. Exit code `0` means reviewable (not a hardware certification), `1` failed, incomplete or too few rounds, `2` invalid input or mismatched conditions. How metrics are computed is in [`bench/telemetry.py`](bench/telemetry.py).
- Offline self-test: `python3 -B bench/bench.py selftest`; regression tests: `node --test "tests/benchmark*.test.mjs"`.

The homepage minimum and recommendation come from functional tests and real usage, not from this comparison; see the [technical documentation](../docs/ARCHITECTURE.en.md#capacity-evidence).

## App development

Apps on the admin page manage remote MCP services, apps with code and their bundled skills in one place. An app is a single `rokbot-app` JSON package; old plugin JSON files can be imported too.

- The built-in "Write an app" provides the guide, format validation and a submit tool. After a Bot submits an app, the user adds and authorizes it under Connected apps in the client.
- Import and export are a single JSON file with code, icon, description and skills; saved settings and credentials are never exported.
- Code apps run as MCP processes on the execution computer, with no extra container, sharing that computer's user permissions, files and network with its other tasks.
- OAuth supports PKCE, one-time state and refresh on expiry. Developers declare the authorization URL, token URL and scopes; users enter the Client ID/Secret and open the provider's authorization page from the client.
- App versions cannot be overwritten; after an upgrade you can restore the previous version.

The full package format, runnable examples and OAuth examples are in [server/application-guide.md](server/application-guide.md), the same guide Bots read when they write apps.

## License

Noncommercial use only; see [LICENSE](LICENSE). Most of this project's code was written with AI assistance.
