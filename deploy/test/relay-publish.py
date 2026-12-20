"""Exercise production relay hooks with only system commands replaced, never touch VPS/live."""
import argparse
import contextlib
import gzip
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import sqlite3
import stat
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('publisher', 'deploy/hosted/remote.py')
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)

def archive(base, build, version=2, omit_migration=False):
    directory = base / build
    directory.mkdir()
    names = ['node/bin/node', 'src/main.mjs', 'src/cli.mjs', 'src/smoke.mjs', 'drizzle/0001-initial.sql']
    if version == 2 and not omit_migration:
        names.append('drizzle/0002-members.sql')
    for name in names:
        file = directory / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text('fixture')
    (directory / 'build.json').write_text(
        json.dumps(
            {
                'build': build,
                'mode': 'relay',
                'schemaVersion': version,
                'files': {name: hashlib.sha256(b'fixture').hexdigest() for name in names},
            }
        )
    )
    target = base / (build + '.tar')
    with tarfile.open(target, 'w') as bundle:
        for file in directory.rglob('*'):
            if file.is_file():
                bundle.add(file, arcname=str(file.relative_to(directory)))
    return str(target)


def relay_database(base, name='relay.sqlite', user_version=1, revoked=1):
    database = base / 'state' / name
    database.parent.mkdir(exist_ok=True)
    with sqlite3.connect(database) as connection:
        connection.executescript(f"PRAGMA journal_mode=WAL; PRAGMA user_version={user_version}; CREATE TABLE hosts(id TEXT, revoked INTEGER); INSERT INTO hosts VALUES ('host',{revoked});")
    return database

@contextlib.contextmanager
def production(base, database, command=lambda args: None, stamps=None):
    """The relay hooks as on vibench-hosted, with only runuser, systemctl and curl replaced. The runuser stand-in logs its
    arguments and runs the rest as this test's user; the publisher's snapshot directory is a private one of this user."""
    runuser = base / 'runuser'
    runuser.write_text('#!/bin/sh\necho "$@" >> "$0.log"\nshift 3\nexec "$@"\n')
    runuser.chmod(0o755)
    patches = [
        patch.dict(publisher.ROOTS, {'relay': str(base / 'target')}),
        patch.object(publisher, 'RELAY_DATABASE', database),
        patch.object(publisher, 'PRE_RELEASE_BACKUPS', base / 'root' / 'pre-release'),
        patch.object(publisher, 'RELAY_USER', [str(runuser), *publisher.RELAY_USER[1:]]),
        patch.object(publisher, 'command', command),
        contextlib.redirect_stdout(io.StringIO()),
        contextlib.redirect_stderr(io.StringIO()),
    ]
    if stamps: patches.append(patch.object(publisher.time, 'strftime', lambda _: next(stamps)))
    with contextlib.ExitStack() as stack:
        for item in patches: stack.enter_context(item)
        yield base / 'root' / 'pre-release'

def deploy(base, build):
    return argparse.Namespace(root=str(base/'target'),kind='relay',local_test=False,command='deploy',archive=archive(base,build),fault=None)

class RelayReleaseTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        # realpath: macOS temp dirs sit behind /var -> /private/var, and the publisher refuses linked snapshot paths.
        self.base = Path(os.path.realpath(temp.name))

    def test_failed_health_restores_program_and_preserves_consistent_database(self):
        base = self.base
        root = base / 'target'
        database = relay_database(base)
        calls = []
        def command(args):
            calls.append(args)
            if args[0] == 'curl' and args[-1].startswith('https:') and len(calls) > 5:
                raise RuntimeError('public health failed')
        with production(base, database, command) as snapshots:
            publisher.transaction(deploy(base,'a'*40))
            with self.assertRaisesRegex(RuntimeError,'public health'):
                publisher.transaction(deploy(base,'b'*40))
            self.assertEqual(publisher.current_build(root),'a'*40)
            self.assertEqual(calls[-1],['systemctl','restart','vibench-relay'])
            self.assertEqual(len(list(snapshots.glob('*.sqlite'))),2)
            for snapshot in snapshots.glob('*.sqlite'):
                with sqlite3.connect(snapshot) as restored:
                    self.assertEqual(restored.execute('SELECT revoked FROM hosts').fetchone(),(1,))
                    self.assertEqual(restored.execute('PRAGMA user_version').fetchone(),(1,))
            self.assertFalse(any('live' in str(call) or 'dispatcher' in str(call) for call in calls))

    def test_snapshot_is_named_after_the_target_build_not_the_staging_directory(self):
        base = self.base
        stamps = iter(['20261102T000001', '20261102T000002', '20261102T000003'])
        with production(base, relay_database(base), stamps=stamps) as snapshots:
            publisher.transaction(deploy(base,'a'*40))
            publisher.transaction(deploy(base,'b'*40))
            publisher.transaction(argparse.Namespace(root=str(base/'target'),kind='relay',local_test=False,command='rollback',build='a'*40,fault=None))
        self.assertEqual(
            sorted(p.name for p in snapshots.iterdir()),
            ['20261102T000001-'+'a'*40+'.sqlite', '20261102T000002-'+'b'*40+'.sqlite', '20261102T000003-'+'a'*40+'.sqlite'],
        )

    # Security review #9: vibench-relay owns /var/lib/vibench-relay, so anything there may be a link it planted.
    def test_snapshot_is_read_as_the_relay_user_and_kept_in_a_private_directory_outside_its_state(self):
        base = self.base
        database = relay_database(base)
        with production(base, database) as snapshots:
            publisher.transaction(deploy(base,'a'*40))
        self.assertEqual((base/'runuser.log').read_text().splitlines(), [f'-u vibench-relay -- {sys.executable} -I - {database}'])
        self.assertFalse((database.parent/'backups').exists())
        self.assertEqual(stat.S_IMODE(snapshots.stat().st_mode), 0o700)
        [snapshot] = snapshots.iterdir()
        self.assertEqual(stat.S_IMODE(snapshot.stat().st_mode), 0o600)

    def test_a_backups_link_in_the_relay_state_directory_is_never_followed(self):
        base = self.base
        database = relay_database(base)
        outside = base / 'outside'
        outside.mkdir()
        (database.parent/'backups').symlink_to(outside)
        with production(base, database):
            publisher.transaction(deploy(base,'a'*40))
        self.assertEqual(list(outside.iterdir()), [])

    def test_a_linked_database_is_refused_not_copied(self):
        base = self.base
        other = relay_database(base, 'other.sqlite', revoked=7)
        database = other.parent / 'relay.sqlite'
        database.symlink_to(other)
        with production(base, database) as snapshots:
            with self.assertRaisesRegex(ValueError, 'regular file owned by the relay user'):
                publisher.transaction(deploy(base,'a'*40))
            self.assertIsNone(publisher.current_build(base/'target'))
        self.assertEqual(list(snapshots.glob('*')) if snapshots.exists() else [], [])

    def test_a_planted_snapshot_path_is_not_followed(self):
        base = self.base
        target = base / 'outside' / 'planted'
        target.parent.mkdir()
        directory = base / 'root' / 'pre-release'
        directory.mkdir(parents=True, mode=0o700)
        (directory / ('20261103T000001-'+'a'*40+'.sqlite')).symlink_to(target)
        with production(base, relay_database(base), stamps=iter(['20261103T000001'])):
            with self.assertRaises(FileExistsError):
                publisher.transaction(deploy(base,'a'*40))
        self.assertFalse(target.exists())

    def test_a_shared_or_linked_snapshot_directory_is_refused(self):
        base = self.base
        directory = base / 'root' / 'pre-release'
        directory.mkdir(parents=True, mode=0o700)
        directory.chmod(0o755)
        database = relay_database(base)
        with production(base, database):
            with self.assertRaisesRegex(ValueError, 'private directory'):
                publisher.transaction(deploy(base,'a'*40))
        directory.rmdir()
        elsewhere = base / 'elsewhere'
        elsewhere.mkdir(mode=0o700)
        directory.symlink_to(elsewhere)
        with production(base, database):
            with self.assertRaisesRegex(ValueError, 'private directory'):
                publisher.transaction(deploy(base,'b'*40))
        self.assertEqual(list(elsewhere.iterdir()), [])

    def test_unsupported_schema_is_refused_before_switching(self):
        base = self.base
        with production(base, relay_database(base, user_version=3)):
            with self.assertRaisesRegex(ValueError, 'unsupported live schema'):
                publisher.transaction(deploy(base,'a'*40))
            self.assertIsNone(publisher.current_build(base/'target'))

    def test_v2_snapshot_and_same_schema_rollback_preserve_new_state(self):
        base = self.base
        database = relay_database(base, user_version=2)
        with production(base, database, stamps=iter(['a', 'b', 'c'])) as snapshots:
            publisher.transaction(deploy(base, 'a' * 40))
            publisher.transaction(deploy(base, 'b' * 40))
            with sqlite3.connect(database) as db:
                db.executescript('CREATE TABLE members(revision); INSERT INTO members VALUES (9);')
            publisher.transaction(
                argparse.Namespace(
                    root=str(base / 'target'),
                    kind='relay',
                    local_test=False,
                    command='rollback',
                    build='a' * 40,
                    fault=None,
                )
            )
            for file in [database, next(snapshots.glob('c-*.sqlite'))]:
                with sqlite3.connect(file) as db:
                    self.assertEqual(db.execute('PRAGMA user_version').fetchone(), (2,))
                    self.assertEqual(db.execute('SELECT revision FROM members').fetchone(), (9,))

    def test_missing_second_migration_and_old_bundle_are_refused(self):
        base = self.base
        with production(base, relay_database(base, user_version=2)):
            for version in [1, 2]:
                args = argparse.Namespace(
                    root=str(base / 'target'),
                    kind='relay',
                    local_test=False,
                    command='deploy',
                    archive=archive(base, str(version) * 40, version, True),
                    fault=None,
                )
                with self.assertRaisesRegex(ValueError, 'unsupported relay bundle'):
                    publisher.transaction(args)

    def test_first_migration_probe_failure_only_restarts_v1_if_migration_rolled_back(self):
        base = self.base
        database = relay_database(base)
        root = base / 'target'
        old = 'a' * 40
        archive(base, old, 1)
        (root / 'releases').mkdir(parents=True)
        (base / old).rename(root / 'releases' / old)
        publisher.switch(root, old)
        for version in (1, 2):
            build = str(version) * 40

            def command(args):
                if args[0] == 'curl':
                    with sqlite3.connect(database) as db:
                        db.execute(f'PRAGMA user_version={version}')
                    raise RuntimeError('probe failed')

            with production(base, database, command):
                with self.assertRaisesRegex(RuntimeError, 'probe failed'):
                    publisher.transaction(deploy(base, build))
                self.assertEqual(publisher.current_build(root), old if version == 1 else build)


unittest.main()
