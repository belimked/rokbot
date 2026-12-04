"""Backups that keep only the newest client update packages, and their recovery, without a Docker socket."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import unittest

import deployment_volumes as fixtures
from deployment_volumes import backup, deploy, PROJECT, HOST_TAG

MAC_ARM, MAC_X64, WIN = 'darwin-arm64', 'darwin-x64', 'win32-x64'


class UpdateCatalogue:
    """Writes /data/updates the way the Host update service lays it out: newest release first."""

    def __init__(self, volume):
        self.root = volume/'updates'
        self.releases = []
        for directory in ('artifacts/android', 'artifacts/ios', 'artifacts/macos', 'artifacts/windows',
                          'artifacts/linux', 'deltas'):
            (self.root/directory).mkdir(parents=True, exist_ok=True)
        (self.root/'manifest-signing-key.json').write_text('{"fixture": "signing key"}')

    def file(self, relative, content):
        path = self.root/relative
        path.write_bytes(content)
        path.chmod(0o600)
        return backup.hashlib.sha256(content).hexdigest()

    def publish(self, platform, target, version, *, track='stable', asar=True, delta_from=None):
        ext = {'macos': 'zip', 'windows': 'exe', 'android': 'apk'}[platform]
        name = f'RokBot-{version}-{target}.{ext}'
        record = {'id': f'{target}-{version}-{track}', 'platform': platform, 'targetPlatform': target, 'track': track,
                  'version': version, 'filename': name,
                  'sha256': self.file(f'artifacts/{platform}/{name}', f'{name} installer'.encode() * 50),
                  'publishedAt': f'2026-12-0{len(self.releases) % 9 + 1}T00:00:00Z', 'deltas': [], 'asarDeltas': []}
        if asar:
            record['asarFilename'] = f'RokBot-{version}-{target}.asar'
            record['asarSha256'] = self.file(f'artifacts/{platform}/{record["asarFilename"]}', f'{version} asar'.encode() * 40)
        if delta_from:
            for key, kind in (('deltas', 'installer'), ('asarDeltas', 'asar')):
                delta = f'{target}-{kind}-{delta_from}-to-{version}.rbdelta'
                record[key].append({'filename': delta, 'sha256': self.file(f'deltas/{delta}', delta.encode())})
        self.releases.insert(0, record)
        self.save()
        return record

    def save(self):
        (self.root/'updates.json').write_text(json.dumps({'version': 1, 'publicIosFeed': False, 'releases': self.releases}))


def archived_names(path):
    with tarfile.open(path) as archive:
        return {name[2:] if name.startswith('./') else name for name in archive.getnames()}


class LatestUpdatesTests(unittest.TestCase):
    def setUp(self):
        self.f = fixtures.VolumeTests()
        self.f.setUp()
        self.addCleanup(self.f.doCleanups)
        self.e = self.f.e
        self.backups = self.f.home.parent/'backups'
        self.backups.mkdir()
        self.e.stack()
        self.updates = UpdateCatalogue(self.e.root/(PROJECT+'_host-data'))
        for platform, target in (('macos', MAC_ARM), ('windows', WIN)):
            self.updates.publish(platform, target, '1.3.0')
            self.updates.publish(platform, target, '1.3.1', delta_from='1.3.0')
            self.updates.publish(platform, target, '1.3.2', delta_from='1.3.1')
        (self.updates.root/'artifacts/windows/RokBot-unpublished-upload.exe').write_bytes(b'orphan upload')

    def take(self, name):
        destination = self.backups/(PROJECT+'-'+name)
        with contextlib.redirect_stdout(io.StringIO()):
            backup.backup(PROJECT, destination, HOST_TAG, updates='latest')
        return destination, json.loads((destination/'manifest.json').read_text())

    def newest(self, *targets):
        files = set()
        for target in targets:
            release = next(r for r in self.updates.releases if r['targetPlatform'] == target)
            files.add(f'artifacts/{release["platform"]}/{release["filename"]}')
            if release.get('asarFilename'):
                files.add(f'artifacts/{release["platform"]}/{release["asarFilename"]}')
            files.update('deltas/'+d['filename'] for d in release['deltas'] + release['asarDeltas'])
        return files

    def test_catalogue_selection_follows_every_feed_the_host_serves(self):
        self.updates.publish('macos', MAC_X64, '1.3.2', asar=False)
        self.updates.publish('macos', MAC_ARM, '1.4.0-nightly', track='nightly')
        self.updates.publish('android', 'android', '3283', asar=False)
        catalogue = json.loads((self.updates.root/'updates.json').read_text())
        catalogue['releases'].append({'platform': 'windows', 'track': 'dogfood', 'targetPlatform': WIN,
                                      'filename': '../escape.exe', 'sha256': '0'*64})
        files, invalid = backup.latest_update_files(catalogue)
        expected = self.newest(MAC_ARM, MAC_X64, WIN, 'android')
        nightly = next(r for r in self.updates.releases if r['track'] == 'nightly')
        expected |= {'artifacts/macos/'+nightly['filename'], 'artifacts/macos/'+nightly['asarFilename']}
        stable_arm = next(r for r in self.updates.releases if r['targetPlatform'] == MAC_ARM and r['track'] == 'stable')
        expected |= {'artifacts/macos/'+stable_arm['filename'], 'artifacts/macos/'+stable_arm['asarFilename']}
        expected |= {'deltas/'+d['filename'] for d in stable_arm['deltas'] + stable_arm['asarDeltas']}
        self.assertEqual(set(files), expected)
        self.assertEqual(invalid, ['../escape.exe'])
        self.assertNotIn('artifacts/macos/RokBot-1.3.1-darwin-arm64.zip', files)
        self.assertEqual(files['artifacts/macos/'+stable_arm['filename']], stable_arm['sha256'])
        with self.assertRaises(ValueError):
            backup.latest_update_files({'releases': {}})

    def test_backup_omits_older_packages_and_recovery_restores_a_complete_newest_release(self):
        source, manifest = self.take('20261204T033000Z')
        expected = self.newest(MAC_ARM, WIN)
        self.assertEqual(manifest['schema'], 'rokbot-volumes/v2')
        self.assertEqual({r['path'] for r in manifest['updates']['files']}, expected)
        self.assertEqual(manifest['updates']['omittedFiles'], 2 * (2 + 4) + 1)  # per platform: 1.3.0 pair, 1.3.1 pair + deltas; orphan
        self.assertEqual(manifest['updates']['missing'], [])
        names = archived_names(source/(PROJECT+'_host-data.tar.gz'))
        self.assertTrue({'updates/updates.json', 'updates/manifest-signing-key.json', 'updates/artifacts/macos',
                         'updates/deltas', 'payload'} <= names)
        self.assertFalse([n for n in names if n.startswith(('updates/artifacts/macos/', 'updates/artifacts/windows/',
                                                             'updates/deltas/'))])
        for path in expected:
            self.assertEqual((source/'updates-latest'/path).read_bytes(), (self.updates.root/path).read_bytes())

        with contextlib.redirect_stdout(io.StringIO()):
            backup.restore(source, 'recovered', HOST_TAG)
        restored = self.e.root/'recovered_host-data'/'updates'
        catalogue = json.loads((restored/'updates.json').read_text())
        files, _ = backup.latest_update_files(catalogue)
        for path, digest in files.items():
            self.assertEqual(backup.sha(restored/path), digest, path)
            self.assertEqual((restored/path).stat().st_mode & 0o777, 0o600)
            self.assertEqual(int((restored/path).stat().st_mtime), int((self.updates.root/path).stat().st_mtime))
        self.assertFalse((restored/'artifacts/macos/RokBot-1.3.0-darwin-arm64.zip').exists())
        self.assertFalse((restored/'artifacts/windows/RokBot-unpublished-upload.exe').exists())
        self.assertEqual((restored/'manifest-signing-key.json').read_text(), '{"fixture": "signing key"}')
        self.assertEqual((self.e.root/'recovered_box-home'/'payload').read_bytes(), b'box-home: original')

    def test_unchanged_packages_are_hard_linked_and_a_new_release_copies_only_its_files(self):
        first, _ = self.take('20261204T033000Z')
        start = len(self.e.calls)
        second, manifest = self.take('20261205T033000Z')
        self.assertFalse([c for c in self.e.calls[start:] if c[0] == 'run' and '-cf' in c], 'nothing re-read')
        self.assertEqual(manifest['updates']['linkedFiles'], len(self.newest(MAC_ARM, WIN)))
        for path in self.newest(MAC_ARM, WIN):
            self.assertTrue((second/'updates-latest'/path).samefile(first/'updates-latest'/path))

        self.updates.publish('macos', MAC_ARM, '1.3.3', delta_from='1.3.2')
        start = len(self.e.calls)
        third, manifest = self.take('20261206T033000Z')
        copied = [c for c in self.e.calls[start:] if c[0] == 'run' and '-cf' in c]
        self.assertEqual(len(copied), 1)
        self.assertEqual(set(copied[0][copied[0].index('--')+1:]), self.newest(MAC_ARM))
        self.assertEqual((manifest['updates']['copiedFiles'], manifest['updates']['linkedFiles']),
                         (len(self.newest(MAC_ARM)), len(self.newest(WIN))))
        for path in self.newest(WIN):
            self.assertTrue((third/'updates-latest'/path).samefile(first/'updates-latest'/path))

        # Deleting the oldest backup leaves the later ones complete.
        backup.shutil.rmtree(first)
        with contextlib.redirect_stdout(io.StringIO()):
            backup.restore(second, 'recovered', HOST_TAG)

    def test_republished_file_with_same_name_is_copied_again(self):
        first, _ = self.take('20261204T033000Z')
        release = self.updates.releases[0]
        relative = f'artifacts/{release["platform"]}/{release["filename"]}'
        old = (self.updates.root/relative).stat()
        # Same name, size and mtime: only the catalogue checksum tells the rebuilt package apart.
        release['sha256'] = self.updates.file(relative, b'R' * old.st_size)
        os.utime(self.updates.root/relative, (old.st_atime, old.st_mtime))
        self.updates.save()
        second, manifest = self.take('20261205T033000Z')
        path = relative
        self.assertEqual((second/'updates-latest'/path).read_bytes(), b'R' * old.st_size)
        self.assertFalse((second/'updates-latest'/path).samefile(first/'updates-latest'/path))
        self.assertEqual(manifest['updates']['checksumMismatch'], [])

    def test_unreadable_catalogue_or_failed_copy_falls_back_to_a_complete_archive(self):
        (self.updates.root/'updates.json').write_text('{not json')
        with contextlib.redirect_stderr(io.StringIO()) as notice:
            source, manifest = self.take('20261204T033000Z')
        self.assertIn('archived in full', notice.getvalue())
        self.assertEqual(manifest['schema'], 'rokbot-volumes/v1')
        self.assertNotIn('updates', manifest)
        self.assertFalse((source/'updates-latest').exists())
        self.assertIn('updates/artifacts/macos/RokBot-1.3.0-darwin-arm64.zip',
                      archived_names(source/(PROJECT+'_host-data.tar.gz')))

        self.updates.save()
        self.e.fail = lambda cmd: cmd[0] == 'run' and '-cf' in cmd
        with contextlib.redirect_stderr(io.StringIO()):
            source, manifest = self.take('20261205T033000Z')
        self.assertNotIn('updates', manifest)
        self.assertFalse(list(source.glob('*updates-latest*')))
        self.assertEqual({c['State']['Status'] for c in self.e.containers.values()}, {'running'})

    def test_restore_verifies_the_update_snapshot_before_creating_volumes(self):
        source, manifest = self.take('20261204T033000Z')
        package = source/'updates-latest'/sorted(self.newest(WIN))[0]
        original = package.read_bytes()
        package.write_bytes(original[:-1] + b'X')
        with self.assertRaisesRegex(ValueError, 'checksum'):
            backup.restore(source, 'recovered', HOST_TAG)
        package.write_bytes(original)
        path = source/'manifest.json'
        for broken in ({**manifest, 'updates': {**manifest['updates'], 'files': [{'path': '../../etc/passwd',
                                                                                  'bytes': 1, 'mtime': 1}]}},
                       {key: value for key, value in manifest.items() if key != 'updates'},
                       {**manifest, 'schema': 'rokbot-volumes/v1'}):
            path.write_text(json.dumps(broken))
            with self.assertRaises(ValueError):
                backup.restore(source, 'recovered', HOST_TAG)
        self.assertFalse(any(c[:2] == ['volume', 'create'] for c in self.e.calls))

    def test_deploy_backup_option_and_recover_into_a_new_project(self):
        args = ['--home', str(self.f.home), '--project', PROJECT]
        deploy.main([*args, 'init'])
        with contextlib.redirect_stdout(io.StringIO()) as out:
            deploy.main([*args, 'backup', '--updates', 'latest'])
        summary = json.loads(out.getvalue().strip().splitlines()[0])
        self.assertEqual(summary['updates']['files'], len(self.newest(MAC_ARM, WIN)))
        source = Path(summary['backup'])
        self.assertTrue((source/'updates-latest').is_dir())
        with contextlib.redirect_stdout(io.StringIO()):
            deploy.main([*args, 'backup'])
        full = sorted((self.f.home/'backups').iterdir())[-1]
        self.assertFalse((full/'updates-latest').exists())
        self.assertEqual(json.loads((full/'manifest.json').read_text())['schema'], 'rokbot-volumes/v1')

        for c in list(self.e.containers):
            self.e.docker(['stop', c])
        target = ['--home', str(self.f.home.parent/'home-recovered'), '--project', 'recovered']
        deploy.main([*target, 'init', '--port', '18090'])
        with contextlib.redirect_stdout(io.StringIO()):
            deploy.main([*target, 'recover', '--directory', str(source)])
        restored = self.e.root/'recovered_host-data'/'updates'
        for path in self.newest(MAC_ARM, WIN):
            self.assertEqual((restored/path).read_bytes(), (self.updates.root/path).read_bytes())
        self.assertEqual(self.e.containers['recovered-host']['State']['Status'], 'running')


if __name__ == '__main__':
    with contextlib.redirect_stdout(io.StringIO()):
        unittest.main()
