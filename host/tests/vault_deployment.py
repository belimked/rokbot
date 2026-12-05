"""Offline checks: no Docker subprocesses are invoked."""
from argparse import Namespace
import importlib.util
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('vault_deploy_under_test', Path(__file__).resolve().parents[1] / 'deploy.py')
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)
backup = deploy.volume_backup


class VaultDeployment(unittest.TestCase):
    def test_key_provisioning_is_explicit_and_cannot_overwrite(self):
        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp)
            (home / '.env').write_text('')
            args = Namespace(host_only=False, project='demo')
            self.assertNotIn(str(deploy.VAULT_COMPOSE), deploy.compose(args, home))
            if os.geteuid() != 0:
                with self.assertRaisesRegex(ValueError, 'as root'):
                    deploy.initialise_vault_key(home)
                return
            deploy.initialise_vault_key(home)
            key = home / 'vault-key' / 'vault.key'
            original = key.read_bytes()
            self.assertEqual(len(original), 32)
            self.assertEqual(stat.S_IMODE(key.stat().st_mode), 0o600)
            self.assertEqual(key.stat().st_uid, 0)
            with self.assertRaisesRegex(ValueError, 'not be overwritten'):
                deploy.initialise_vault_key(home)
            self.assertEqual(key.read_bytes(), original)
            for host_only in (False, True):
                dc = deploy.compose(Namespace(project='demo', host_only=host_only), home)
                self.assertEqual(dc[dc.index('--project-directory') + 1], str(home))
                self.assertIn(str(deploy.VAULT_COMPOSE), dc)
            key.unlink()
            self.assertIn(str(deploy.VAULT_COMPOSE), deploy.compose(args, home), 'a lost key is not replaced automatically')
            self.assertFalse(key.exists())

    @unittest.skipIf(sys.version_info < (3, 10), 'Compose preflight requires a supported deploy.py Python')
    def test_real_compose_config_when_available_never_needs_docker_engine(self):
        with patch.dict(os.environ, {'DOCKER_HOST': 'unix:///nonexistent',
                                    'ROKBOT_VAULT_BOX_ENV': '0', 'ROKBOT_VAULT_DETECT': ''}):
            try:
                deploy.run(['docker', 'compose', 'version', '--short'], capture=True)
            except (OSError, subprocess.SubprocessError):
                self.skipTest('Docker Compose CLI not available')
            if os.geteuid() != 0:
                self.skipTest('real key provisioning requires root')
            with tempfile.TemporaryDirectory() as temp:
                home = Path(temp)
                (home / '.env').write_text('')
                deploy.initialise_vault_key(home)
                for host_only, memory in ((False, False), (True, False), (False, True)):
                    args = Namespace(host_only=host_only, project='vault-config-test')
                    dc = deploy.compose(args, home, memory=memory)
                    services = ('host',) if host_only else ('host', 'box')
                    deploy.instance_images(dc, args.project, services, existing=False)
                    config = json.loads(deploy.run(dc + ['config', '--format', 'json'], capture=True).stdout)
                    env = config['services']['host']['environment']
                    self.assertEqual(env['ROKBOT_VAULT_BOX_ENV'], '0')
                    self.assertEqual(env['ROKBOT_VAULT_DETECT'], '')
                    if not host_only:
                        self.assertNotIn(backup.VAULT_KEY_MOUNT, [m['target'] for m in config['services']['box']['volumes']])

    def test_archiver_never_mounts_the_vault_key_bind(self):
        labels = {backup.PROJECT_LABEL: 'demo', 'com.docker.compose.service': 'host'}
        bind = {'Destination': backup.VAULT_KEY_MOUNT, 'Type': 'bind', 'Source': '/instance/vault-key', 'RW': False}
        managed = {'Destination': '/data', 'Type': 'volume', 'Name': 'demo_host-data', 'RW': True}
        record = {'Id': 'host-1', 'Image': 'sha256:' + 'b' * 64, 'State': {'Status': 'exited'}, 'Labels': labels,
                  'Mounts': [managed, bind], 'SubpathMounts': []}
        with tempfile.TemporaryDirectory() as temp, patch.object(backup, 'project_ids', return_value=['host-1']), \
                patch.object(backup, 'project_volumes', return_value={'demo_host-data'}), \
                patch.object(backup, 'inspect_containers', return_value=[record]), \
                patch.object(backup, 'local_lineage', return_value='demo'), patch.object(backup, 'verify_volumes'), \
                patch.object(backup, 'verify_users'), patch.object(backup, 'run') as run:
            destination = Path(temp) / 'backup'
            backup.backup('demo', destination, record['Image'], stopped=True)
            run.assert_called_once()
            command = run.call_args[0]
            self.assertIn('type=volume,src=demo_host-data,dst=/backup,readonly,volume-nocopy', command)
            self.assertNotIn('vault-key', repr(command))
            self.assertEqual(sorted(path.name for path in destination.iterdir()), ['demo_host-data.tar.gz', 'manifest.json'])
            bind['RW'] = True
            with self.assertRaisesRegex(ValueError, 'Invalid Host vault key mount'):
                backup.project_services('demo', ['host'])


if __name__ == '__main__':
    unittest.main()
