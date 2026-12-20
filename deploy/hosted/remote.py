"""Release transaction. Runs via SSH stdin; local tests use uv and isolated roots."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request

ROOTS = {'app': '/srv/vibench-web', 'nightly': '/srv/vibench-web-nightly', 'relay': '/opt/vibench-relay'}
RELAY_DATABASE = Path('/var/lib/vibench-relay/relay.sqlite')
# Pre-release snapshots: root's own directory next to the six-hourly backup's work directory (deploy repo backup role),
# never inside /var/lib/vibench-relay, which the relay user owns and could fill with links (security review #9).
PRE_RELEASE_BACKUPS = Path('/opt/backups/vibench-relay/pre-release')
RELAY_USER = ['runuser', '-u', 'vibench-relay', '--']
# Run as the relay user (python3 -I - <database>, program on stdin): writes a consistent copy of the live database to
# stdout. A link the relay user planted then reaches nothing it could not read already; root only writes the bytes.
# The deploy repo's backup-vibench-relay.sh runs the same program.
SNAPSHOT_READER = """import os, sqlite3, stat, sys
path = sys.argv[1]
info = os.lstat(path)
if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid():
    sys.exit('relay database must be a regular file owned by the relay user')
source = sqlite3.connect('file:' + path + '?mode=ro', uri=True)
if source.execute('PRAGMA user_version').fetchone()[0] not in (1, 2):
    sys.exit('unsupported live schema: explicit migration/restore required')
copy = sqlite3.connect(':memory:')
source.backup(copy)
sys.stdout.buffer.write(copy.serialize())
"""
SANDBOX_FILES = ['sandbox/frame.html', 'sandbox/frame.js']
IMMUTABLE = 'public, max-age=31536000, immutable'
# Never answered with index.html: the service worker owns /__download/, the others belong to a Mac host.
PRIVATE_PATHS = [
    '__download',
    '__download/',
    '__download/probe',
    'api/auth/methods',
    'dispatcher/x',
    'agent/x',
    'cli/download',
    'assets/not-present.js',
]
# A release with the page sandbox has its shell in sandbox/, which only its sandbox site serves. Asked
# only of such a release: before the role has the sandbox site, the app site falls back to index.html here.
SANDBOX_PRIVATE_PATHS = ['sandbox', 'sandbox/', 'sandbox/frame.html', 'sandbox/frame.js']
PAGES = ['', 'probe', '__release/deep/link']
# Never answered by the sandbox site: it has the shell and nothing else, not the app.
NOT_THE_SANDBOX = ['', 'index.html', 'build.json', 'sw.js', 'probe', 'sandbox/frame.html', 'assets/not-present.js']


def build_id(value):
    if not re.fullmatch(r'[a-f0-9]{40}', value):
        raise ValueError('invalid build: expected full git SHA')
    return value


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def safe_path(value):
    path = PurePosixPath(value)
    if path.is_absolute() or '..' in path.parts or '\\' in value or not path.parts:
        raise ValueError('unsafe path')
    return path


def unpack(archive, destination):
    with tarfile.open(archive) as bundle:
        members = bundle.getmembers()
        seen = set()
        for member in members:
            if member.name in ('.', './'):
                continue
            path = safe_path(member.name)
            if str(path) in seen or not (member.isfile() or member.isdir()):
                raise ValueError('duplicate, link or special file in archive')
            seen.add(str(path))
            target = destination / str(path)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.extractfile(member) as source, target.open('xb') as output:
                    shutil.copyfileobj(source, output)
                target.chmod(0o755 if member.mode & 0o111 else 0o644)


def validate(directory, args):
    kind = args.kind
    manifest = json.loads((directory / 'build.json').read_text())
    build_id(manifest['build'])
    if manifest['mode'] != kind:
        raise ValueError('wrong component')
    files = manifest['files']
    actual = {str(p.relative_to(directory)) for p in directory.rglob('*') if p.is_file()}
    if actual != set(files) | {'build.json'}:
        raise ValueError('manifest must cover every file')
    for name, expected in files.items():
        safe_path(name)
        file = directory / name
        if file.is_symlink() or not re.fullmatch('[0-9a-f]{64}', expected) or digest(file) != expected:
            raise ValueError('checksum mismatch: ' + name)
    if any(p.is_symlink() for p in directory.rglob('*')):
        raise ValueError('symlink in release')
    if kind == 'hosted':
        required = {'index.html', 'sw.js', 'manifest.webmanifest'}
        if (
            not required <= set(files)
            or manifest['origin'] != args.site
            or manifest['relayUrl'] != 'wss://relay.vibench.dev/ws'
        ):
            raise ValueError('invalid hosted manifest')
        if any(
            name.endswith('.map') or any(part.startswith('.') for part in PurePosixPath(name).parts) for name in files
        ):
            raise ValueError('private file or sourcemap in hosted release')
        if any(not re.search(r'-[A-Za-z0-9_-]{8,}\.[^/]+$', name) for name in files if name.startswith('assets/')):
            raise ValueError('asset is not fingerprinted')
        for key in ['apiVersion', 'tunnelVersion']:
            if type(manifest[key]) is not int or manifest[key] < 1:
                raise ValueError('invalid version')
        csp = manifest.get('csp')
        if not header_value(csp):
            raise ValueError('hosted manifest must carry the CSP the site sends')
        # A build before the page sandbox has none of it; one with it has all of it, for this sandbox site.
        sandbox = sorted(name for name in files if name.startswith('sandbox/'))
        if (sandbox or 'sandboxCsp' in manifest or 'sandboxOrigin' in manifest) and (
            sandbox != SANDBOX_FILES
            or manifest.get('sandboxOrigin') != args.sandbox_site
            or not header_value(manifest.get('sandboxCsp'))
        ):
            raise ValueError('invalid page sandbox in hosted manifest')
    elif (
        not {
            'node/bin/node',
            'src/main.mjs',
            'src/cli.mjs',
            'src/smoke.mjs',
            'drizzle/0001-initial.sql',
            'drizzle/0002-members.sql',
        }
        <= set(files)
        or manifest.get('schemaVersion') != 2
    ):
        raise ValueError('unsupported relay bundle/schema')
    return manifest


def header_value(value):
    return type(value) is str and bool(value) and '\n' not in value and '"' not in value


def current_build(root):
    link = root / 'current'
    if not link.is_symlink():
        if link.exists():
            raise ValueError('current must be a symlink')
        return None
    target = os.readlink(link)
    value = build_id(Path(target).name)
    if target != 'releases/' + value:
        raise ValueError('current escaped releases')
    return value


def switch(root, build):
    next_link = root / 'current.next'
    next_link.unlink(missing_ok=True)
    if build is None:
        (root / 'current').unlink(missing_ok=True)
    else:
        next_link.symlink_to('releases/' + build)
        next_link.replace(root / 'current')


def shared_assets(root, directory, manifest):
    for name, expected in manifest['files'].items():
        if not name.startswith('assets/'):
            continue
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            if target.is_symlink() or digest(target) != expected:
                raise ValueError('shared asset collision')
        else:
            shutil.copyfile(directory / name, target)
            target.chmod(0o644)


def command(args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL, timeout=60)


def private_directory(path):
    """The publisher's own directory: created 0700, refused when any part of the path is a link or it is shared."""
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = os.lstat(path)
    if (
        os.path.realpath(path) != str(path)
        or not stat.S_ISDIR(info.st_mode)
        or info.st_uid != os.geteuid()
        or info.st_mode & 0o077
    ):
        raise ValueError('snapshot directory must be a private directory of the publisher: ' + str(path))
    return path


def read_relay():
    """Read the live database as the relay user; write the copy into root's directory, never through a link."""
    read = subprocess.run(
        [*RELAY_USER, sys.executable, '-I', '-', str(RELAY_DATABASE)],
        input=SNAPSHOT_READER.encode(),
        capture_output=True,
        timeout=60,
        cwd='/',
    )
    if read.returncode:
        raise ValueError('snapshot failed: ' + read.stderr.decode(errors='replace').strip()[-300:])
    if not read.stdout.startswith(b'SQLite format 3\x00'):
        raise ValueError('snapshot is not a SQLite database')
    return read.stdout


def snapshot_relay(build):
    data = read_relay()
    # Named after the target build: on deploy, the release directory is still the random staging dir.
    snapshot = private_directory(PRE_RELEASE_BACKUPS) / (time.strftime('%Y%m%dT%H%M%S') + '-' + build + '.sqlite')
    descriptor = os.open(snapshot, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(descriptor, 'wb') as output:
        output.write(data)
        os.fsync(output.fileno())


def restore_relay_program(root, old):
    if old and json.loads((root / 'releases' / old / 'build.json').read_text())['schemaVersion'] == 1:
        # The first v2 process may have committed before its health check failed. Stop it
        # before checking the schema so a pending restart cannot migrate behind our back.
        command(['systemctl', 'stop', 'vibench-relay'])
        # SQLite user_version is the big-endian word at offset 60. Never open relay data as root.
        if int.from_bytes(read_relay()[60:64], 'big') != 1:
            command(['systemctl', 'restart', 'vibench-relay'])
            return False
    switch(root, old)
    command(['systemctl', 'restart' if old else 'stop', 'vibench-relay'])
    return True


def relay_prepare(directory, build, args):
    if args.local_test:
        return
    command([*RELAY_USER, str(directory / 'node/bin/node'), str(directory / 'src/smoke.mjs')])
    # lexists: a dangling link the relay user planted is refused by the reader, not skipped as a first deploy.
    if os.path.lexists(RELAY_DATABASE):
        snapshot_relay(build)


def fetch(url):
    try:
        with urllib.request.urlopen(url, timeout=15) as response:
            return response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, error.read()


def expect_headers(path, headers, manifest, cache, key='csp'):
    if headers.get('Content-Security-Policy') != manifest[key]:
        raise ValueError('Content-Security-Policy differs from build.json ' + key + ': /' + path)
    if headers.get('Cache-Control') != cache:
        raise ValueError('Cache-Control must be ' + cache + ': /' + path)
    if headers.get('X-Content-Type-Options') != 'nosniff':
        raise ValueError('missing nosniff: /' + path)


def expect_sandbox_headers(path, headers, manifest):
    """The sandbox site's: its CSP, no-cache and nosniff, and one Referrer-Policy that sends no referrer."""
    expect_headers(path, headers, manifest, 'no-cache', 'sandboxCsp')
    # get_all: a second, wider one beside it would be the one a browser goes by.
    if headers.get_all('Referrer-Policy') != ['no-referrer']:
        raise ValueError('Referrer-Policy must be no-referrer, once: /' + path)


def probe_hosted(site, root, manifest):
    """Every public file of the current release and every kept asset, as the site serves them."""
    for path in PRIVATE_PATHS + (SANDBOX_PRIVATE_PATHS if 'sandboxCsp' in manifest else []):
        status, headers, _ = fetch(site + '/' + path)
        if status != 404:
            raise ValueError('private/missing route must return 404: /' + path)
        expect_headers(path, headers, manifest, 'no-cache')
    current = root / 'current'
    files = {path: 'index.html' for path in PAGES}
    files.update(
        {name: name for name in [*manifest['files'], 'build.json'] if not name.startswith(('assets/', 'sandbox/'))}
    )
    for path, file in files.items():
        status, headers, body = fetch(site + '/' + path)
        if status != 200 or hashlib.sha256(body).hexdigest() != digest(current / file):
            raise ValueError('public content mismatch: /' + path)
        expect_headers(path, headers, manifest, 'no-cache')
        media = (headers.get('Content-Type') or '').split(';')[0]
        expected = {'index.html': 'text/html', 'sw.js': 'text/javascript', 'build.json': 'application/json'}.get(
            file, 'application/manifest+json' if file.endswith('.webmanifest') else media
        )
        if media != expected:
            raise ValueError('Content-Type must be ' + expected + ': /' + path)
    for asset in sorted(p for p in (root / 'assets').rglob('*') if p.is_file()):
        path = str(asset.relative_to(root))
        status, headers, body = fetch(site + '/' + path)
        if status != 200 or hashlib.sha256(body).hexdigest() != digest(asset):
            raise ValueError('public content mismatch: /' + path)
        expect_headers(path, headers, manifest, IMMUTABLE)


def probe_sandbox(site, root, manifest):
    """The sandbox site: the current release's shell and nothing else, every response with its headers."""
    for path in NOT_THE_SANDBOX:
        status, headers, _ = fetch(site + '/' + path)
        if status != 404:
            raise ValueError('the sandbox site must serve only its shell, not: /' + path)
        expect_sandbox_headers(path, headers, manifest)
    for file, media in [('frame.html', 'text/html'), ('frame.js', 'text/javascript')]:
        status, headers, body = fetch(site + '/' + file)
        if status != 200 or hashlib.sha256(body).hexdigest() != digest(root / 'current' / 'sandbox' / file):
            raise ValueError('sandbox content mismatch: /' + file)
        expect_sandbox_headers(file, headers, manifest)
        if (headers.get('Content-Type') or '').split(';')[0] != media:
            raise ValueError('Content-Type must be ' + media + ': /' + file)


def probe(root, manifest, args):
    if args.fault == 'health':
        raise ValueError('injected health failure')
    if args.kind == 'relay':
        if not args.local_test:
            probe_relay()
        return
    if args.local_test and not args.probe_url:
        return
    # A rehearsal never reaches the public sandbox site: it names the local one, or the build has none.
    if args.local_test and 'sandboxCsp' in manifest and not args.sandbox_probe_url:
        raise ValueError('a build with the page sandbox is rehearsed with --sandbox-probe-url')
    probe_hosted(args.probe_url or args.site, root, manifest)
    # A build before the page sandbox: its site is not asked, so such a build rolls back before the role has it.
    if 'sandboxCsp' in manifest:
        probe_sandbox(args.sandbox_probe_url or args.sandbox_site, root, manifest)


def probe_relay():
    command(['systemctl', 'restart', 'vibench-relay'])
    command(
        [
            'curl',
            '--fail',
            '--silent',
            '--retry',
            '8',
            '--retry-connrefused',
            '--retry-delay',
            '1',
            '--max-time',
            '5',
            'http://127.0.0.1:3470/healthz',
        ]
    )
    command(['curl', '--fail', '--silent', '--max-time', '15', 'https://relay.vibench.dev/healthz'])


def transaction(args):
    root = Path(args.root)
    key = args.kind
    if args.kind == 'hosted':
        if not args.profile or not args.site or not args.sandbox_site:
            raise ValueError('missing hosted profile')
        key = args.profile
    if not args.local_test and str(root) != ROOTS[key]:
        raise ValueError('invalid production root')
    if args.command == 'status':
        current = current_build(root)
        manifest = json.loads((root / 'releases' / current / 'build.json').read_text()) if current else {}
        print(
            json.dumps(
                {
                    'current': current,
                    'versions': {
                        key: manifest[key]
                        for key in ['apiVersion', 'tunnelVersion', 'schemaVersion', 'nodeVersion']
                        if key in manifest
                    },
                    'releases': sorted(
                        p.name for p in (root / 'releases').glob('*') if re.fullmatch('[a-f0-9]{40}', p.name)
                    ),
                }
            )
        )
        return
    root.mkdir(parents=True, exist_ok=True)
    lock = (root / '.publish.lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    old = current_build(root)
    staging = None
    switched = False
    try:
        releases = root / 'releases'
        releases.mkdir(exist_ok=True)
        if args.command == 'deploy':
            staging = Path(tempfile.mkdtemp(prefix='.staging-', dir=releases))
            if args.fault == 'upload':
                raise ValueError('injected partial upload')
            unpack(args.archive, staging)
            manifest = validate(staging, args)
            if manifest.get('testOnly') and not args.local_test:
                raise ValueError('test fixture cannot be deployed to production')
            if args.fault == 'checksum':
                raise ValueError('injected checksum failure')
            release = releases / manifest['build']
            if release.exists():
                raise ValueError('immutable build already exists; use rollback')
            if args.fault == 'permission':
                raise PermissionError('injected permissions failure')
            staging.chmod(0o755)
            if args.kind == 'relay':
                relay_prepare(staging, manifest['build'], args)
            if args.fault == 'rename':
                raise OSError('injected rename failure')
            staging.rename(release)
            staging = None
        else:
            release = releases / build_id(args.build)
            if release.is_symlink():
                raise ValueError('release symlink')
            manifest = validate(release, args)
            if manifest.get('testOnly') and not args.local_test:
                raise ValueError('test fixture cannot be deployed to production')
            if args.kind == 'relay':
                relay_prepare(release, manifest['build'], args)
        if args.kind == 'hosted':
            shared_assets(root, release, manifest)
        switch(root, manifest['build'])
        switched = True
        probe(root, manifest, args)
        print(json.dumps({'ok': True, 'current': manifest['build'], 'previous': old}))
    except Exception as error:
        if switched:
            if args.kind == 'relay' and not args.local_test:
                if not restore_relay_program(root, old):
                    print(
                        json.dumps({'ok': False, 'error': str(error), 'restored': None, 'retained': manifest['build']}),
                        file=sys.stderr,
                    )
                    raise
            else:
                switch(root, old)
        print(json.dumps({'ok': False, 'error': str(error), 'restored': old}), file=sys.stderr)
        raise
    finally:
        if staging is not None:
            shutil.rmtree(staging)
        lock.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['deploy', 'rollback', 'status'])
    parser.add_argument('--kind', choices=['hosted', 'relay'], required=True)
    parser.add_argument('--profile', choices=['app', 'nightly'])
    parser.add_argument('--site')
    parser.add_argument('--sandbox-site')
    parser.add_argument('--root', required=True)
    parser.add_argument('--archive')
    parser.add_argument('--build')
    parser.add_argument('--local-test', action='store_true')
    parser.add_argument('--fault', choices=['upload', 'checksum', 'permission', 'rename', 'health'])
    # Rehearsal only: probe a local Caddy serving --root instead of the public site (and its sandbox site).
    parser.add_argument('--probe-url')
    parser.add_argument('--sandbox-probe-url')
    args = parser.parse_args()
    if (args.fault or args.probe_url or args.sandbox_probe_url) and not args.local_test:
        raise ValueError('faults and probe URLs only in local test mode')
    if args.sandbox_probe_url and not args.probe_url:
        raise ValueError('--sandbox-probe-url only together with --probe-url')
    transaction(args)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(type(error).__name__ + ': ' + str(error), file=sys.stderr)
        sys.exit(1)
