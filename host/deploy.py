#!/usr/bin/env python3
"""Operate one local RokBot Compose project, from a checkout or the Host release package."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import errno
import ipaddress
import json
import os
from pathlib import Path
import posixpath
import re
import shutil
import socket
import stat
import subprocess
import sys
from urllib.parse import urlsplit
from uuid import uuid4

RELEASE = Path(__file__).resolve().parent / 'release'
MEMORY_COMPOSE = RELEASE / 'compose.memory.yaml'
VAULT_COMPOSE = RELEASE / 'compose.vault.yaml'
MIN_DOCKER_ENGINE = (26, 0, 0)
MIN_DOCKER_API = (1, 45, 0)
MIN_COMPOSE = (2, 26, 0)
DEFAULT_PORT, DEFAULT_WEB_PORT = 18080, 18081
WEB_SETTINGS = (
    'ROKBOT_PUBLIC_URL', 'ROKBOT_PUBLIC_PORT', 'ROKBOT_WEB_PUBLIC_URL', 'ROKBOT_WEB_PUBLIC_PORT',
    'GROKBOT_PUBLIC_URL', 'GROKBOT_PUBLIC_PORT', 'GROKBOT_WEB_PUBLIC_URL', 'GROKBOT_WEB_PUBLIC_PORT',
)
sys.path.insert(0, str(RELEASE))
from platforms import BOX, check_box_execution, docker_platform
import backup as volume_backup


def run(cmd, *, env=None, capture=False):
    return subprocess.run(cmd, env=env, stdin=subprocess.DEVNULL, check=True, text=True,
                          stdout=subprocess.PIPE if capture else None)


def endpoint(value):
    url = urlsplit(value)
    if (url.scheme not in ('https', 'http') or not url.hostname or url.username is not None or
            url.password is not None or url.path not in ('', '/') or url.query or url.fragment or
            not re.fullmatch(r'https?://[a-zA-Z0-9.\[\]:-]+/?', value) or url.port == 0):
        raise ValueError('Public URL must be an HTTP(S) origin without credentials, a path, query or fragment.')
    return value.rstrip('/')


def same_origin(first, second):
    def key(value):
        url = urlsplit(value)
        return url.scheme, (url.hostname or '').lower(), url.port or {'http': 80, 'https': 443}[url.scheme]
    return key(first) == key(second)


def instance_env(home):
    """The address settings Compose substitutes: the process environment first, then the instance .env."""
    raw = {}
    path = home / '.env'
    if path.is_file():
        for line in path.read_text(encoding='utf-8').splitlines():
            key, sep, value = line.partition('=')
            key, value = key.strip(), value.strip()
            if sep and key in WEB_SETTINGS:
                quoted = len(value) >= 2 and value[0] == value[-1] and value[0] in '"\''
                raw[key] = value[1:-1] if quoted else value
    raw.update({key: os.environ[key] for key in WEB_SETTINGS if key in os.environ})
    values = {}
    for suffix in ('PUBLIC_URL', 'PUBLIC_PORT', 'WEB_PUBLIC_URL', 'WEB_PUBLIC_PORT'):
        if f'ROKBOT_{suffix}' in raw:
            values[f'ROKBOT_{suffix}'] = raw[f'ROKBOT_{suffix}']
        elif f'GROKBOT_{suffix}' in raw:
            values[f'ROKBOT_{suffix}'] = raw[f'GROKBOT_{suffix}']
    return values


def web_client_url(values):
    """Where the web client is served: its own URL, or the main host name with the web client port."""
    if values.get('ROKBOT_WEB_PUBLIC_URL'):
        return endpoint(values['ROKBOT_WEB_PUBLIC_URL']) + '/web/'
    main = urlsplit(values.get('ROKBOT_PUBLIC_URL') or f"http://127.0.0.1:{values.get('ROKBOT_PUBLIC_PORT') or DEFAULT_PORT}")
    host = f'[{main.hostname}]' if ':' in (main.hostname or '') else main.hostname
    return f"{main.scheme}://{host}:{values.get('ROKBOT_WEB_PUBLIC_PORT') or DEFAULT_WEB_PORT}/web/"


def check_web_address(home):
    """Refuse a web client address equal to the admin address before anything changes; the Host would not start."""
    values = instance_env(home)
    main, web = values.get('ROKBOT_PUBLIC_URL'), values.get('ROKBOT_WEB_PUBLIC_URL')
    if main and web and {urlsplit(main).scheme, urlsplit(web).scheme} <= {'http', 'https'} and same_origin(main, web):
        raise ValueError('ROKBOT_WEB_PUBLIC_URL must differ from ROKBOT_PUBLIC_URL: the web client needs its own '
                         'address, such as its own subdomain behind the reverse proxy.')


def web_notice(home):
    values = instance_env(home)
    https = urlsplit(values.get('ROKBOT_PUBLIC_URL') or 'http:').scheme == 'https'
    proxy = '' if values.get('ROKBOT_WEB_PUBLIC_URL') or not https else (
        ' Behind a reverse proxy, give the web client its own entry (a subdomain) and set ROKBOT_WEB_PUBLIC_URL'
        ' in the instance .env.')
    print(f'Web client: {web_client_url(values)} (its own port and address; old /web/ links'
          f' on the main address redirect there).{proxy}', file=sys.stderr, flush=True)


def initialise(home, args):
    if not 1 <= args.port <= 65535:
        raise ValueError('Port must be 1..65535')
    args.web_port = args.port + 1 if args.web_port is None else args.web_port
    if not 1 <= args.web_port <= 65535:
        raise ValueError('Web client port must be 1..65535')
    listen = str(ipaddress.ip_address(args.listen))
    if not args.public_url and listen != '127.0.0.1':
        raise ValueError('Set --public-url to the address clients will actually enter.')
    origin = endpoint(args.public_url or f'http://127.0.0.1:{args.port}')
    web_origin = endpoint(args.web_public_url) if args.web_public_url else None
    if not web_origin and args.port == args.web_port:
        raise ValueError('Web client port must differ from --port.')
    if same_origin(origin, web_origin or web_client_url({'ROKBOT_PUBLIC_URL': origin, 'ROKBOT_WEB_PUBLIC_PORT': str(args.web_port)})):
        raise ValueError('Web client address must differ from the main admin address.')
    if ':' in listen:
        listen = f'[{listen}]'
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    try:
        fd = os.open(home / '.env', os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        raise ValueError('Configuration already exists; init never overwrites it. Use status or update.') from None
    with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as config:
        config.write(f'ROKBOT_LISTEN_ADDRESS={listen}\nROKBOT_PUBLIC_PORT={args.port}\nROKBOT_PUBLIC_URL={origin}\n'
                     f'ROKBOT_WEB_PUBLIC_PORT={args.web_port}\n'
                     + (f'ROKBOT_WEB_PUBLIC_URL={web_origin}\n' if web_origin else '') +
                     f'ROKBOT_MODE={"remote" if args.host_only else "local"}\nROKBOT_PROJECT={args.project}\n')
    print(json.dumps({'configCreated': True, 'publicUrl': origin, 'webClientUrl': web_client_url(instance_env(home))}))


def vault_key_dir(home):
    directory = home / volume_backup.VAULT_KEY_DIRECTORY
    try:
        info = directory.lstat()
    except FileNotFoundError:
        return None
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o700:
        raise ValueError('The instance vault-key directory must be root-owned, mode 0700, and not a symlink.')
    return directory


def initialise_vault_key(home):
    # Explicit, offline operation. Neither update, recover nor Host startup generates keys.
    if os.geteuid() != 0 or not (home / '.env').is_file():
        raise ValueError('Run vault-key-init as root with --home pointing to an initialized instance.')
    directory = home / volume_backup.VAULT_KEY_DIRECTORY
    directory.mkdir(mode=0o700, exist_ok=True)
    vault_key_dir(home)
    dir_fd = os.open(directory, os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY)
    try:
        info = os.fstat(dir_fd)
        if info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o700:
            raise ValueError('Invalid vault-key directory.')
        try:
            fd = os.open('vault.key', os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600, dir_fd=dir_fd)
        except FileExistsError:
            raise ValueError('Vault master key already exists; it will not be overwritten.') from None
        with os.fdopen(fd, 'wb') as key:
            os.fchmod(key.fileno(), 0o600)
            key.write(os.urandom(32))
            key.flush()
            os.fsync(key.fileno())
        os.fsync(dir_fd)
    finally:
        os.close(dir_fd)
    print('Vault key created. Make a separate offline copy before saving any credentials.')


def compose(args, home, *, memory=False):
    if not (home / '.env').is_file():
        raise ValueError('No .env in the instance directory. Run init first or select --home.')
    name = 'compose.host.yaml' if args.host_only else 'compose.yaml'
    overlay = ['-f', str(MEMORY_COMPOSE)] if memory else []
    project_dir = []
    if vault_key_dir(home):
        project_dir = ['--project-directory', str(home)]
        overlay.extend(['-f', str(VAULT_COMPOSE)])
    return ['docker', 'compose', *project_dir, '--env-file', str(home / '.env'), '-p', args.project, '-f', str(RELEASE / name), *overlay]


def memory_overlay(dc):
    return str(MEMORY_COMPOSE) in dc


def memory_disabled(home):
    # ROKBOT_BOX_MEMORY_MOUNTS=0 in the instance .env keeps the Host's agents tree off the shared Bot
    # computer: every Bot shares one box, so the mount lets any Bot's shell read every Bot's conversations.
    # Attachments are then uploaded per turn (host-attachments.mjs), as with a separate execution node.
    value = os.environ.get('ROKBOT_BOX_MEMORY_MOUNTS')
    path = home / '.env'
    if value is None and path.is_file():
        for line in path.read_text(encoding='utf-8').splitlines():
            key, sep, raw = line.partition('=')
            if sep and key.strip() == 'ROKBOT_BOX_MEMORY_MOUNTS':
                value = raw.strip().strip('"\'')
    if value is not None and value.strip().lower() in ('0', 'false', 'no', 'off'):
        print('Bot memory reading on its desktop is off (ROKBOT_BOX_MEMORY_MOUNTS=0).', file=sys.stderr)
        return True
    return False


def memory_supported():
    # Engines before 26 ignore subpath and would mount the whole host-data volume, keys included.
    try:
        check_runtime_versions()
    except ValueError as error:
        print(f'Bot memory reading on its desktop stays off: {error}', file=sys.stderr)
        return False
    return True


def instance_settings(args, home):
    # Only read the two markers written by init. Docker Compose interprets all other .env fields.
    path = home / '.env'
    markers = {}
    if path.is_file():
        for line in path.read_text(encoding='utf-8').splitlines():
            key, _, value = line.partition('=')
            # Accept legacy PROKBOT_* markers for smooth migration of existing .env files.
            if key in ('ROKBOT_MODE', 'ROKBOT_PROJECT', 'PROKBOT_MODE', 'PROKBOT_PROJECT'):
                markers[key] = value.strip()
    mode = markers.get('ROKBOT_MODE') or markers.get('PROKBOT_MODE')
    if mode not in (None, 'remote', 'local') or (mode == 'local' and args.host_only):
        raise ValueError('Instance mode conflicts with its .env; do not switch topologies during an update.')
    args.host_only = args.host_only or mode == 'remote'
    saved = markers.get('ROKBOT_PROJECT') or markers.get('PROKBOT_PROJECT')
    if saved and args.project and saved != args.project:
        raise ValueError('Project name conflicts with the instance .env; check --home and --project.')
    args.project = args.project or saved or 'rokbot'
    if not volume_backup.PROJECT_NAME.fullmatch(args.project):
        raise ValueError('Invalid Compose project name')


def daemon_resources():
    info = json.loads(run(['docker', 'info', '--format', '{{json .}}'], capture=True).stdout)
    report = {'cpuCount': info.get('NCPU'), 'memoryBytes': info.get('MemTotal')}
    # Disk usage is local-only; a remote Docker context may use the same path on a different machine.
    endpoint = os.environ.get('DOCKER_HOST') or run(['docker', 'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], capture=True).stdout.strip()
    root = info.get('DockerRootDir')
    if root and endpoint.startswith('unix://') and sys.platform.startswith('linux'):
        try:
            report['dockerDiskFreeBytes'] = shutil.disk_usage(root).free
        except OSError:
            pass
    return report


def backup(args, home, image, *, stopped=False):
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    dest = home / 'backups' / f'{args.project}-{stamp}'
    # Upgrade snapshots are always complete; only an explicit backup may skip older client packages.
    updates = 'all' if stopped else getattr(args, 'updates', 'all')
    volume_backup.backup(args.project, dest, image, stopped=stopped, updates=updates)
    return dest


def volume_policy(existing, images=None):
    # Explicit process environment takes precedence over a stale setting in an instance .env.
    env = {**os.environ, 'ROKBOT_EXISTING_VOLUMES': 'true' if existing else 'false'}
    for service, ref in (images or {}).items():
        env['ROKBOT_'+service.upper()+'_IMAGE'] = ref
    return env


def compose_mounts(service, definition):
    # These settings can introduce mounts not listed in service.volumes.
    for key in ('volumes_from', 'configs', 'secrets', 'use_api_socket'):
        if definition.get(key):
            raise ValueError(f'Effective Compose {service}.{key} introduces unmanaged mounts.')
    mounts = list(definition.get('volumes', []))
    tmpfs = definition.get('tmpfs', [])
    if isinstance(tmpfs, str):
        tmpfs = [tmpfs]
    mounts.extend({'type': 'tmpfs', 'target': item.partition(':')[0]} for item in tmpfs)

    roots = set(volume_backup.MOUNTS[service].values())
    data_targets = set(volume_backup.BOX_DATA_TARGETS) if service == 'box' else set()
    allowed = roots | data_targets
    if service == 'host':
        allowed.add(volume_backup.VAULT_KEY_MOUNT)
    by_target = {}
    for mount in mounts:
        target = mount.get('target')
        if not isinstance(target, str) or not target.startswith('/'):
            raise ValueError(f'Effective Compose mount on {service} needs an absolute container target.')
        dest = posixpath.normpath('/' + target.lstrip('/'))
        if dest in by_target:
            raise ValueError(f'Duplicate effective Compose mount on {service} at {dest}.')
        if dest not in allowed and (mount.get('type') != 'tmpfs' or
                any(posixpath.commonpath((root, dest)) in (root, dest) for root in allowed)):
            raise ValueError(f'Unmanaged mount on {service} at {dest} would be omitted from the backup.')
        by_target[dest] = mount
    return by_target


def instance_images(dc, project, services, existing, pinned=None):
    config = json.loads(run(dc + ['config', '--format', 'json'], env=volume_policy(existing, pinned), capture=True).stdout)
    if set(config['services']) != set(services):
        raise ValueError('Effective Compose services do not match the selected topology.')
    for s in services:
        mounts = compose_mounts(s, config['services'][s])
        for suffix, dest in volume_backup.MOUNTS[s].items():
            mount = mounts.get(dest, {})
            volume = config.get('volumes', {}).get(suffix, {})
            if (volume.get('name') != project+'_'+suffix or volume.get('external', False) is not existing or
                    mount.get('type') != 'volume' or mount.get('source') != suffix or
                    mount.get('target') != dest or mount.get('read_only') or (mount.get('volume') or {}).get('subpath')):
                raise ValueError(f'Effective Compose mount {s}:{dest} does not select the root of the expected writable project volume.')
        if s == 'host':
            key_mount = mounts.get(volume_backup.VAULT_KEY_MOUNT)
            if str(VAULT_COMPOSE) in dc:
                expected_path = Path(dc[dc.index('--project-directory') + 1]) / volume_backup.VAULT_KEY_DIRECTORY
                # Compose omits default-false create_host_path in the normalized JSON.
                if (not key_mount or key_mount.get('type') != 'bind' or key_mount.get('source') != str(expected_path) or
                        key_mount.get('read_only') is not True or (key_mount.get('bind') or {}).get('create_host_path', False) is not False):
                    raise ValueError('Invalid Compose vault key bind; it must be the read-only instance vault-key directory.')
            elif key_mount:
                raise ValueError('Unexpected Compose vault key mount.')
        if s == 'box':
            expected = volume_backup.BOX_DATA_TARGETS if memory_overlay(dc) else {}
            if {t for t in volume_backup.BOX_DATA_TARGETS if t in mounts} != set(expected):
                raise ValueError('Effective Compose Host-data mounts on box do not match the selected Compose files.')
            for target, tree in expected.items():
                mount = mounts[target]
                subpath = (mount.get('volume') or {}).get('subpath')
                if (mount.get('type') != 'volume' or mount.get('source') != 'host-data' or
                        mount.get('target') != target or mount.get('read_only') is not True or
                        subpath != str(volume_backup.DATA_SOURCE_ROOT / tree)):
                    raise ValueError(f'Effective Compose mount box:{target} is not a read-only mount of the approved Host-data tree.')
    images = {s: config['services'][s]['image'] for s in services}
    if pinned is not None and images != pinned:
        raise ValueError('Effective Compose configuration did not select the requested immutable images.')
    if pinned is None and 'box' in images and images['box'] != BOX['localTag']:
        raise ValueError('This deployment entry point only starts the verified desktop tag from the input manifest.')
    return images


def build(args, image):
    cmd = [sys.executable, str(RELEASE / 'build-docker.py'), '--image', image]
    if args.host_only:
        cmd.append('--host-only')
    for flag, path in [('host-archive', args.host_archive), ('box-archive', args.box_archive),
                       ('web-source', getattr(args, 'web_source', None)), ('web-bundle', getattr(args, 'web_bundle', None))]:
        if path is not None:
            cmd.extend(['--' + flag, str(path.resolve(strict=True))])
    run(cmd)


def published_ports(dc, existing):
    config = json.loads(run(dc + ['config', '--format', 'json'], env=volume_policy(existing), capture=True).stdout)
    ports = {}
    for name, service in config.get('services', {}).items():
        for item in service.get('ports') or ():
            if isinstance(item, dict) and item.get('published'):
                port = str(item['published'])
                if port in ports:
                    raise ValueError(f'Port {port} is published twice by this instance. Set ROKBOT_WEB_PUBLIC_PORT in '
                                     'its .env to a free port other than ROKBOT_PUBLIC_PORT.')
                ports[port] = name, item.get('host_ip') or '0.0.0.0'
    return ports


def port_in_use(address, port):
    """True when a program outside Docker already listens where Compose would publish the port."""
    address = address.strip('[]')
    try:
        family = socket.AF_INET6 if ipaddress.ip_address(address).version == 6 else socket.AF_INET
    except ValueError:
        return False
    with socket.socket(family, socket.SOCK_STREAM) as probe:
        if os.name != 'nt':
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((address, int(port)))
        except OSError as error:
            return error.errno in (errno.EADDRINUSE, getattr(errno, 'WSAEADDRINUSE', errno.EADDRINUSE))
    return False


def check_free_ports(dc, project, existing):
    """Refuse ports another container or program already uses, before building, stopping or restoring."""
    own = set(volume_backup.project_ids(project))
    for port, (service, address) in sorted(published_ports(dc, existing).items()):
        users = run(['docker', 'ps', '-q', '--no-trunc', '--filter', f'publish={port}'], capture=True).stdout.split()
        if any(cid not in own for cid in users):
            raise ValueError(f'Port {port} of {service} is already published by another container. Give this instance '
                             'its own ports: ROKBOT_PUBLIC_PORT and ROKBOT_WEB_PUBLIC_PORT in its .env '
                             '(init --port and --web-port).')
        if not users and port_in_use(address, port):
            raise ValueError(f'Port {port} of {service} is already in use by another program on this machine. Free it, '
                             'or give this instance other ports: ROKBOT_PUBLIC_PORT and ROKBOT_WEB_PUBLIC_PORT in '
                             'its .env (init --port and --web-port).')


def inventory(project, services, *, new, legacy_writable=False):
    volumes = volume_backup.project_volumes(project)
    expected = {f'{project}_{suffix}' for s in services for suffix in volume_backup.MOUNTS[s]}
    if new:
        named = set(volume_backup.output('volume', 'ls', '-q').splitlines())
        if volumes or expected & named or volume_backup.project_ids(project):
            raise ValueError('Instance or conflicting volume exists. Check the project and use update for an existing instance.')
        return {}
    if volumes != expected:
        raise ValueError('Volume set does not match this topology; check the original project, --home and --host-only.')
    volume_backup.verify_volumes(project, volumes)
    containers = volume_backup.project_services(project, services, host_data=project+'_host-data' in volumes,
                                                legacy_writable=legacy_writable)
    volume_backup.verify_users(volumes, containers)
    return containers


def image_id(ref):
    identity = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', ref], capture=True).stdout.strip()
    if not re.fullmatch(r'sha256:[0-9a-f]{64}', identity):
        raise ValueError('Docker did not return a usable local image identity.')
    return identity


def startup_images(services, host_id):
    images = {'host': host_id}
    if 'box' in services:
        box = image_id(BOX['localTag'])
        if box not in (BOX['manifestDigest'], BOX['configDigest']):
            raise ValueError('Local desktop image does not match the pinned desktop digest.')
        images['box'] = box
    return images


def version_tuple(text, label):
    match = re.match(r'\s*v?(\d+)\.(\d+)(?:\.(\d+))?(?:$|[-+~.])', text or '')
    if not match:
        raise ValueError(f'Unrecognized {label} version: {text}')
    return tuple(int(part or 0) for part in match.groups())


def require_version(actual, minimum, label):
    if actual < minimum:
        found = '.'.join(map(str, actual))
        required = '.'.join(map(str, minimum))
        raise ValueError(f'{label} {found} is too old; version {required} or newer is required for Host-data subpath mounts.')


def compose_version():
    version = run(['docker', 'compose', 'version', '--short'], capture=True).stdout.strip()
    return '.'.join(map(str, version_tuple(version, 'Compose')))


def check_runtime_versions():
    try:
        server = json.loads(run(['docker', 'version', '--format', '{{json .Server}}'], capture=True).stdout)
    except json.JSONDecodeError as error:
        raise ValueError('Docker did not report usable Engine version details.') from error
    if not isinstance(server, dict):
        raise ValueError('Docker Engine is unavailable; start it before configuring Host data mounts.')
    engine = server.get('Version')
    api = server.get('ApiVersion')
    if not isinstance(engine, str) or not isinstance(api, str):
        raise ValueError('Docker did not report both Engine and API versions.')
    engine_version = version_tuple(engine, 'Engine')
    api_version = version_tuple(api, 'API')
    compose = compose_version()
    compose_number = version_tuple(compose, 'Compose')
    require_version(engine_version, MIN_DOCKER_ENGINE, 'Docker Engine')
    require_version(api_version, MIN_DOCKER_API, 'Docker API')
    require_version(compose_number, MIN_COMPOSE, 'Docker Compose')
    return {'dockerEngineVersion': engine, 'dockerApiVersion': api, 'composeVersion': compose}


def ensure_host_data(project, image):
    name = project+'_host-data'
    if name not in set(volume_backup.output('volume', 'ls', '-q').splitlines()):
        run(['docker', 'volume', 'create',
             '--label', f'{volume_backup.PROJECT_LABEL}={project}',
             '--label', f'{volume_backup.VOLUME_LABEL}=host-data',
             '--label', f'{volume_backup.VERSION_LABEL}={compose_version()}',
             name], capture=True)
    labels = volume_backup.volume_labels(name)
    if labels.get(volume_backup.PROJECT_LABEL) != project or labels.get(volume_backup.VOLUME_LABEL) != 'host-data':
        raise ValueError('The Host data volume does not belong to the selected project.')
    run(['docker', 'run', '--rm', '--pull=never', '--network', 'none', '--read-only', '--user', '0:0',
         '--entrypoint', 'python3', '--mount', f'type=volume,src={name},dst=/data,volume-nocopy', image,
         '/opt/rokbot/release/data_init.py', '/data/runtime/host-data'])


def up_and_wait(dc, project, services, images, *, existing):
    instance_images(dc, project, services, existing, pinned=images)
    if 'box' in services and memory_overlay(dc):
        ensure_host_data(project, images['host'])
    run(dc + ['up', '-d', '--pull', 'never', '--wait', '--wait-timeout', '180'], env=volume_policy(existing, images))
    current = inventory(project, services, new=False)
    if (set(current) != set(services) or any(c['State']['Status'] != 'running' for c in current.values()) or
            any(current[s]['Image'] != images[s] for s in services)):
        raise ValueError('Compose finished but the running services do not match the verified deployment.')


def stop_failed_start(dc, project, services, existing, notice, error):
    try:
        run(dc + ['stop'], env=volume_policy(existing))
        current = volume_backup.project_services(project, services, legacy_writable=True)
        if any(c['State']['Status'] not in ('exited', 'created') for c in current.values()):
            raise ValueError('some services remain active')
    except (OSError, ValueError, subprocess.SubprocessError) as stop_error:
        raise RuntimeError(notice + ' Service shutdown NOT confirmed: ' + str(stop_error)) from error
    raise RuntimeError(notice + ' Project services are stopped. Cause: ' + str(error)) from error


def tag_state(tag):
    if (not re.fullmatch(r'[a-z0-9][a-z0-9._:/-]*(?::[\w.-]+)?', tag, re.ASCII) or '@' in tag or
            re.fullmatch(r'(?:sha256:)?[0-9a-f]{64}', tag)):
        raise ValueError('Configured Host build target must be a local tag, not an ID, digest or pattern.')
    if ':' not in tag.rsplit('/', 1)[-1]:
        tag += ':latest'
    # A successful, empty tag inventory means absent. Any inspect/daemon error is a hard failure.
    rows = run(['docker', 'image', 'ls', '--no-trunc', '--format', '{{.ID}}', tag], capture=True).stdout.splitlines()
    if not rows:
        return None
    if len(rows) != 1 or not re.fullmatch(r'sha256:[0-9a-f]{64}', rows[0]) or image_id(tag) != rows[0]:
        raise ValueError('Host tag inventory changed or is ambiguous; refusing to switch.')
    return rows[0]


def revert_tag(previous, candidate, tag):
    try:
        actual = tag_state(tag)
        if actual == previous:
            return
        if actual != candidate:
            raise ValueError('another image owns this tag; it was not modified')
        try:
            if previous is None:
                run(['docker', 'image', 'rm', '--no-prune', tag])
            else:
                run(['docker', 'image', 'tag', previous, tag])
        except (OSError, subprocess.SubprocessError):
            pass  # The acknowledgement can be lost after the operation succeeds.
        if tag_state(tag) != previous:
            raise ValueError('previous tag state could not be verified')
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise RuntimeError('Host tag rollback NOT confirmed; inspect local image metadata before retrying.') from error


def publish_image(previous, candidate, tag):
    if tag_state(tag) != previous:
        raise ValueError('Configured Host tag changed since preflight; refusing to replace it.')
    try:
        run(['docker', 'image', 'tag', candidate, tag])
        if tag_state(tag) != candidate:
            raise ValueError('Candidate tag was not installed.')
    except (Exception, KeyboardInterrupt):
        revert_tag(previous, candidate, tag)
        raise


@contextmanager
def staged_host(args, services):
    candidate = 'rokbot-upgrade:' + uuid4().hex
    build(args, candidate)
    try:
        check_platform(candidate)
        yield startup_images(services, image_id(candidate))
    finally:
        try:
            run(['docker', 'image', 'rm', '--no-prune', candidate], capture=True)
        except (OSError, subprocess.SubprocessError):
            print('Could not remove temporary image tag: '+candidate, file=sys.stderr)


def upgrade(args, home, dc, services, image, old, root, continuing):
    def state(containers):
        return {s: (c['Id'], c['Image'], c['State']['Status']) for s, c in containers.items()}

    if any(c['State']['Status'] == 'paused' for c in old.values()):
        raise ValueError('A project service is paused; resolve its state before upgrading.')
    if set(old) != set(services):
        raise ValueError('Missing original service container; cannot establish previous image identities from volume-only data. Use recover with a matching backup.')
    previous = old['host']['Image']
    public_before = tag_state(image)
    if image_id(previous) != previous:
        raise ValueError('Previous Host image identity is unavailable; refusing to switch.')
    with staged_host(args, services) as images:
        candidate_id = images['host']
        current = inventory(args.project, services, new=False, legacy_writable=True)
        if state(current) != state(old) or instance_images(dc, args.project, services, True)['host'] != image:
            raise ValueError('The instance changed during the build; no service was switched.')
        offline_only = volume_backup.check_lineage(root, args.project, continuing=continuing)
        if offline_only:
            print('An unknown detached Host copy exists: automatic recovery is blocked on this daemon. '
                  'If the candidate fails after takeover, use data-only restore into new offline volumes.',
                  file=sys.stderr, flush=True)
        running = [old[s]['Id'] for s in services if s in old and old[s]['State']['Status'] == 'running']
        try:
            for cid in running:  # Stop Host first so no new desktop work is dispatched.
                run(['docker', 'stop', cid])
            dest = backup(args, home, previous, stopped=True)
            # Keep the old image locally addressable after Compose removes its last container.
            recovery_image = f'rokbot-recovery:{args.project}-{previous[7:]}'
            run(['docker', 'image', 'tag', previous, recovery_image])
            offline_only = volume_backup.check_lineage(root, args.project, continuing=continuing)
            publish_image(public_before, candidate_id, image)
        except (Exception, KeyboardInterrupt):
            # Before Compose up, only the original containers have touched the data.
            # A manual peer start during the snapshot must not trigger a second identity on rollback.
            volume_backup.check_lineage(root, args.project, continuing=continuing)
            failed = []
            for cid in reversed(running):
                try:
                    run(['docker', 'start', cid])
                except (OSError, subprocess.SubprocessError):
                    failed.append(cid)
            if failed:
                raise RuntimeError('Could not resume original containers; inspect their status: '+', '.join(failed))
            raise
        try:
            up_and_wait(dc, args.project, services, images, existing=True)
        except (Exception, KeyboardInterrupt) as error:
            # A candidate may already have migrated data. Never restart the old image on those volumes.
            action = (f'An unknown detached Host copy exists; automatic recovery is blocked on this daemon. '
                      f'Use data-only restore from {dest} into new offline volumes. Do not start those volumes '
                      'until conflicting identities are resolved.' if offline_only else
                      f'Run recover --directory {dest} for a NEW project.')
            notice = f'Upgrade failed. No automatic data rollback. {action} Previous Host: {recovery_image} ({previous}).'
            try:
                stop_failed_start(dc, args.project, services, True, notice, error)
            finally:
                revert_tag(public_before, candidate_id, image)


def check_platform(image):
    actual = run(['docker', 'image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', image], capture=True).stdout.strip()
    if actual != docker_platform():
        raise ValueError('Host image platform does not match the Docker server; refusing to start.')


def recover(args, home, dc, services):
    source = args.directory.expanduser().resolve(strict=True)
    manifest = volume_backup.read_manifest(source)
    origin = manifest['project']
    if args.project == origin:
        raise ValueError('Recovery requires a NEW project, never the source project.')
    images = manifest.get('serviceImages')
    if (not isinstance(images, dict) or set(images) != set(services) or
            any(not isinstance(i, str) or not re.fullmatch(r'sha256:[0-9a-f]{64}', i) for i in images.values())):
        # Backups from backup.py or an older deploy.py record no image IDs. Starting them would mean
        # guessing which image wrote the data, so they get the data-only path with its exact command.
        raise ValueError('Backup has no verified service image IDs for this topology, so it cannot be started '
                         'automatically; do not guess tags. Use data-only restore: python3 release/backup.py restore '
                         f'--project <new project> --directory {source} --image <verified local Host image ID>, '
                         'then start that project only after confirming no other copy of this Host identity runs.')
    suffixes = {n for s in services for n in volume_backup.MOUNTS[s]}
    if {r.get('suffix') for r in manifest['volumes'] if isinstance(r, dict)} != suffixes:
        raise ValueError('Backup volumes do not match the selected recovery topology.')
    if any(image_id(i) != i for i in images.values()):
        raise ValueError('One of the exact recovery images is unavailable locally.')
    check_platform(images['host'])
    instance_images(dc, args.project, services, True, pinned=images)
    root = manifest.get('lineageRoot')
    with volume_backup.project_lock(origin), volume_backup.lineage_lock(root):
        volume_backup.check_lineage(root, args.project, original=origin)
        inventory(args.project, services, new=True)
        volume_backup.restore(source, args.project, images['host'], manifest=manifest)
        volume_backup.check_lineage(root, args.project, original=origin)
        inventory(args.project, services, new=False)
        try:
            up_and_wait(dc, args.project, services, images, existing=True)
        except (Exception, KeyboardInterrupt) as error:
            stop_failed_start(dc, args.project, services, True, 'Recovery start failed. Restored volumes retained; source unchanged.', error)
    print(json.dumps({'recoveredProject': args.project, 'sourceProject': origin, 'serviceImages': images, 'servicesStarted': True}))


def operate(args, home, dc):
    services = ('host',) if args.host_only else ('host', 'box')
    if args.action == 'recover':
        check_web_address(home)
        check_free_ports(dc, args.project, False)
        return recover(args, home, dc, services)
    image = instance_images(dc, args.project, services, args.action != 'up')['host']
    current = inventory(args.project, services, new=args.action == 'up', legacy_writable=args.action in ('backup', 'update'))
    if args.action == 'backup':
        if volume_backup.writable_box_data(current):
            print('This box still has writable Host-data mounts. Run update to replace them with read-only ones.',
                  file=sys.stderr, flush=True)
        return backup(args, home, current['host']['Image'] if 'host' in current else image)
    check_web_address(home)
    check_free_ports(dc, args.project, args.action != 'up')
    if args.action == 'update' and volume_backup.writable_box_data(current) and memory_overlay(dc):
        print('Box currently mounts Host-data writable; this update replaces those mounts with read-only ones.',
              file=sys.stderr, flush=True)
    root = volume_backup.local_lineage(args.project) if args.action == 'update' else args.project
    # Builders also publish fixed shared base/desktop tags. One daemon-wide writer covers aliases and rollback.
    with volume_backup.lineage_lock(root), volume_backup.operation_lock('rokbot-image-publication-lock'):
        # Preserve the pre-stop fact through snapshot and rollback. This exception never applies
        # to a stopped Host, a restored Host, or recovery into a new project.
        continuing = False
        if (args.action == 'update' and root == args.project and 'host' in current and
                current['host']['State']['Status'] == 'running'):
            labels = volume_backup.volume_labels(args.project+'_host-data')
            continuing = (labels.get(volume_backup.PROJECT_LABEL) == args.project and
                          labels.get(volume_backup.VOLUME_LABEL) == 'host-data' and
                          volume_backup.RESTORE_LABEL not in labels and volume_backup.LINEAGE_LABEL not in labels and
                          volume_backup.compose_created(labels))
        volume_backup.check_lineage(root, args.project, fresh=args.action == 'up', continuing=continuing)
        if args.action == 'update':
            upgrade(args, home, dc, services, image, current, root, continuing)
        else:
            previous = tag_state(image)
            with staged_host(args, services) as images:
                inventory(args.project, services, new=True)
                volume_backup.check_lineage(root, args.project, fresh=True)
                publish_image(previous, images['host'], image)
                try:
                    up_and_wait(dc, args.project, services, images, existing=False)
                except (Exception, KeyboardInterrupt) as error:
                    try:
                        stop_failed_start(dc, args.project, services, False, 'Installation failed. No volumes were removed.', error)
                    finally:
                        revert_tag(previous, images['host'], image)
    web_notice(home)
    run(dc + ['ps'])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home', type=Path, default=Path.home() / 'rokbot', help='Instance directory (.env, backups); default ~/rokbot')
    parser.add_argument('--project', help='Compose project/volume prefix; default: saved project or rokbot')
    parser.add_argument('--host-only', action='store_true', help='Use a separately deployed execution node')
    sub = parser.add_subparsers(dest='action', required=True)
    init = sub.add_parser('init', help='Create .env once; never overwrite an existing deployment')
    init.add_argument('--listen', default='127.0.0.1'); init.add_argument('--port', type=int, default=DEFAULT_PORT)
    init.add_argument('--public-url', help='URL entered on clients; no subpath')
    init.add_argument('--web-port', type=int,
                      help=f'Port of the web client, which has its own address; default --port + 1 ({DEFAULT_WEB_PORT})')
    init.add_argument('--web-public-url', help='Web client URL when it is not the --public-url host name with --web-port, '
                      'e.g. its own HTTPS subdomain behind a reverse proxy; no subpath')
    sub.add_parser('vault-key-init', help='Explicitly create a first-use vault key. Do not use to replace a lost key.')
    recovery = sub.add_parser('recover', help='Restore and start a NEW project from verified volumes and recorded immutable images')
    recovery.add_argument('--directory', required=True, type=Path, help='Backup directory containing manifest.json')
    for cmd, help_text in [('doctor', 'Check Docker, Compose, architecture and desktop compatibility'),
                           ('up', 'Build verified inputs and start a new installation'),
                           ('update', 'Stage a build, stop existing services, back up and switch to the candidate'),
                           ('backup', 'Back up all project volumes'), ('status', 'Show container status'),
                           ('logs', 'Show recent Host logs'), ('setup-key', 'Show the private, first-use setup key')]:
        command = sub.add_parser(cmd, help=help_text)
        if cmd == 'backup':
            command.add_argument('--updates', choices=volume_backup.UPDATES_MODES, default='all',
                                 help='Client update packages to keep: all (default), or latest: only the newest release of '
                                      'each update feed with its deltas, stored as files that later backups hard-link; '
                                      'recover restores them')
        if cmd in ('up', 'update'):
            command.add_argument('--host-archive', type=Path, help='Use a previously downloaded pinned Host archive')
            command.add_argument('--box-archive', type=Path, help='Use a previously saved pinned desktop image')
            web = command.add_mutually_exclusive_group()
            web.add_argument('--web-source', type=Path, help='Build the web client bundle from this official Windows installer into the local-only image')
            web.add_argument('--web-bundle', type=Path, help='Build this web client bundle ZIP into the local-only image')
    admin = sub.add_parser('admin', help='Run the bundled admin CLI; pass secrets via environment only')
    admin.add_argument('arguments', nargs=argparse.REMAINDER)
    args = parser.parse_args(argv); home = args.home.expanduser().resolve()
    instance_settings(args, home)
    if args.action == 'init':
        return initialise(home, args)
    if args.action == 'vault-key-init':
        return initialise_vault_key(home)
    if args.action == 'doctor':
        report = {'ok': False, 'project': args.project, 'existingConfig': (home / '.env').is_file()}
        try:
            platform = docker_platform()
            memory = not args.host_only and not memory_disabled(home) and memory_supported()
            report.update(hostPlatform=platform, memoryMounts=memory,
                          composeVersion=run(['docker', 'compose', 'version', '--short'], capture=True).stdout.strip(),
                          desktop='remote' if args.host_only else 'native' if platform == BOX['platform'] else 'emulated-amd64',
                          existingVolumes=sorted(volume_backup.project_volumes(args.project)), resources=daemon_resources())
            help_text = run(['docker', 'compose', 'up', '--help'], capture=True).stdout
            if '--wait-timeout' not in help_text:
                raise ValueError('This Compose version cannot wait for service health. Install a Compose v2 with up --wait-timeout.')
            report['hostDataVolumes'] = run(['docker', 'volume', 'ls', '-q', '--filter', 'label=com.docker.compose.volume=host-data'], capture=True).stdout.splitlines()
            if report['existingConfig']:
                run(compose(args, home, memory=memory) + ['config', '--quiet'])
                report['webClientUrl'] = web_client_url(instance_env(home))
                check_free_ports(compose(args, home), args.project, bool(report['existingVolumes']))
                check_web_address(home)
            if not args.host_only:
                check_box_execution(platform)
            report['ok'] = True
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            report['error'] = str(error)
        print(json.dumps(report))
        if not report['ok']:
            raise SystemExit(1)
        return
    dc = compose(args, home, memory=args.action in ('up', 'update', 'recover') and not args.host_only and not memory_disabled(home) and memory_supported())
    if args.action in ('status', 'logs', 'setup-key'):
        return run(dc + {'status': ['ps', '--all'], 'logs': ['logs', '--tail', '100', 'host'],
                         'setup-key': ['exec', '-T', 'host', 'cat', '/data/setup-key']}[args.action])
    if args.action == 'admin':
        env = {**os.environ, 'ROKBOT_URL': 'http://127.0.0.1:8000'}
        flags = [arg for k in ('ROKBOT_URL', 'ROKBOT_ADMIN_PASSWORD', 'GROKBOT_ADMIN_PASSWORD', 'MODEL_API_KEY') if k in env for arg in ('-e', k)]
        extra = args.arguments or ['help']
        if extra[0] == 'setup':
            extra = [*extra, '--setup-key-file', '/data/setup-key']
        return run(dc + ['exec', '-T', *flags, 'host', '/exec-daemon/node', 'tools/host-admin.mjs', *extra], env=env)
    with volume_backup.project_lock(args.project):
        return operate(args, home, dc)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        raise SystemExit(str(error)) from error
