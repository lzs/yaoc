const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const { verifyRelease, snapshotRelease, checksums } = require('../scripts/verify-release.cjs');
const { nextBase, startNextVersion } = require('../scripts/start-next-version.cjs');
const { syncVersion } = require('../scripts/sync-version.cjs');
const identity = require('../src-tauri/windows/msix-store.json');
const { assets, githubFiles, prepareGitHubFiles } = require('../scripts/github-release-files.cjs');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, '.local'), { recursive: true });
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const options = { executableCheck: () => {}, storeVersion: '1.2.3.0' };
function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value));
}
function hashes(directory, names) {
  fs.writeFileSync(
    path.join(directory, 'SHA256SUMS.txt'),
    names.map((name) => `${hash(path.join(directory, name))}  ${name}`).join('\n') + '\n'
  );
}
function fixture() {
  const dir = fs.mkdtempSync(path.join(root, '.local/release-check-'));
  for (const name of [
    'yaoc-x64.exe',
    'yaoc-arm64.exe',
    'yaoc-x64-portable.zip',
    'yaoc-arm64-portable.zip',
    'yaoc-setup.exe',
    'LICENSE',
    'THIRD_PARTY_LICENSES.txt',
  ])
    fs.writeFileSync(path.join(dir, name), name);
  fs.writeFileSync(path.join(dir, 'yaoc-setup.exe.sig'), 'c2lnbmF0dXJl');
  writeJson(path.join(dir, 'installer-update.json'), {
    version: '1.2.3',
    platforms: Object.fromEntries(
      ['windows-x86_64', 'windows-aarch64'].map((arch) => [
        arch,
        {
          signature: 'c2lnbmF0dXJl',
          url: 'https://github.com/lzs/yaoc/releases/download/v1.2.3/yaoc-setup.exe',
        },
      ])
    ),
  });
  hashes(dir, [
    'yaoc-x64.exe',
    'yaoc-arm64.exe',
    'yaoc-x64-portable.zip',
    'yaoc-arm64-portable.zip',
    'yaoc-setup.exe',
  ]);
  const msix = path.join(dir, 'msix');
  fs.mkdirSync(msix);
  for (const name of ['yaoc-x64.msix', 'yaoc-arm64.msix', 'yaoc.msixbundle', 'README.txt'])
    fs.writeFileSync(path.join(msix, name), name);
  writeJson(path.join(msix, 'build-info.json'), {
    ...identity,
    applicationVersion: '1.2.3',
    version: '1.2.3.0',
    developmentIdentity: false,
    signed: false,
    payloads: Object.fromEntries(
      ['x64', 'arm64'].map((arch) => [arch, hash(path.join(dir, `yaoc-${arch}.exe`))])
    ),
  });
  hashes(msix, ['yaoc-x64.msix', 'yaoc-arm64.msix', 'yaoc.msixbundle']);
  return dir;
}
test('release verifier checks both distribution sets and all executable signatures', () => {
  const dir = fixture();
  const checked = [];
  const result = verifyRelease(dir, {
    executableCheck: (file, version) => checked.push([path.basename(file), version]),
  });
  assert.equal(result.version, '1.2.3');
  assert.equal(result.storePackageVersion, '1.2.3.0');
  assert.equal(checked.length, 3);
  assert(checked.every(([, version]) => version === '1.2.3'));
  assert.throws(
    () =>
      verifyRelease(dir, {
        executableCheck: () => {
          throw Error('Unsigned executable');
        },
      }),
    /Unsigned executable/
  );
});
test('release verification rejects tampering, duplicate checksums, and paths outside the artifact set', () => {
  const dir = fixture();
  fs.appendFileSync(path.join(dir, 'yaoc-setup.exe'), 'changed');
  assert.throws(() => verifyRelease(dir, options), /Checksum mismatch/);
  const duplicate = fixture();
  const sums = path.join(duplicate, 'SHA256SUMS.txt');
  fs.appendFileSync(sums, fs.readFileSync(sums, 'utf8').split('\n')[0] + '\n');
  assert.throws(() => checksums(duplicate, ['yaoc-x64.exe']), /Unexpected or duplicate/);
  fs.writeFileSync(sums, '0'.repeat(64) + '  ../outside.exe\n');
  assert.throws(() => checksums(duplicate, ['yaoc-x64.exe']), /Unexpected or duplicate/);
});
test('Store validation rejects stale versions, identities, and same-version payload mismatches', () => {
  for (const change of [
    (info) => (info.applicationVersion = '1.2.2'),
    (info) => (info.version = '1.2.2.0'),
    (info) => (info.name = 'wrong.identity'),
    (info) => (info.developmentIdentity = true),
    (info) => (info.payloads.x64 = 'wrong'),
  ]) {
    const dir = fixture();
    const file = path.join(dir, 'msix/build-info.json');
    const info = JSON.parse(fs.readFileSync(file));
    change(info);
    writeJson(file, info);
    assert.throws(() => verifyRelease(dir, options), /MSIX|Store/);
  }
});
test('updater metadata must cover both architectures and the exact versioned installer', () => {
  for (const change of [
    (info) => delete info.platforms['windows-aarch64'],
    (info) => (info.platforms['windows-x86_64'].signature = 'wrong'),
    (info) => (info.platforms['windows-x86_64'].url = 'https://example.invalid/installer.exe'),
  ]) {
    const dir = fixture();
    const file = path.join(dir, 'installer-update.json');
    const info = JSON.parse(fs.readFileSync(file));
    change(info);
    writeJson(file, info);
    assert.throws(() => verifyRelease(dir, options), /Incorrect updater entry/);
  }
});
test('release snapshots copy only public artifacts and remain valid after active outputs change', () => {
  const dir = fixture();
  fs.writeFileSync(path.join(dir, 'private.key'), 'not-an-artifact');
  const saved = snapshotRelease(dir, options);
  for (const directory of [dir, saved]) {
    const upload = path.join(directory, 'github');
    assert.deepEqual(fs.readdirSync(upload).sort(), [...githubFiles].sort());
    checksums(upload, assets);
    for (const name of assets)
      assert.equal(hash(path.join(upload, name)), hash(path.join(directory, name)));
    assert(!fs.existsSync(path.join(upload, 'yaoc-x64.exe')));
    assert(!fs.existsSync(path.join(upload, 'yaoc-arm64.exe')));
  }
  const receipt = fs.readFileSync(path.join(saved, 'release-info.json'), 'utf8');
  assert(!receipt.includes(dir));
  assert(!receipt.includes('private.key'));
  assert(!fs.existsSync(path.join(saved, 'private.key')));
  fs.appendFileSync(path.join(dir, 'yaoc-x64.exe'), 'new build');
  assert.equal(verifyRelease(saved, options).version, '1.2.3');
  const github = snapshotRelease(fixture(), { ...options, store: false });
  assert(!fs.existsSync(path.join(github, 'msix')));
  assert.equal(verifyRelease(github, { ...options, store: false }).version, '1.2.3');
});
test('GitHub upload validation rejects extra files, tampering, and stale copies', () => {
  const dir = fixture();
  const upload = prepareGitHubFiles(dir);
  fs.writeFileSync(path.join(upload, 'private.key'), 'not-for-upload');
  assert.throws(() => prepareGitHubFiles(dir), /Unexpected file/);
  assert.throws(() => verifyRelease(dir, options), /exactly the public/);
  fs.unlinkSync(path.join(upload, 'private.key'));
  fs.appendFileSync(path.join(upload, 'yaoc-setup.exe'), 'changed');
  assert.throws(() => verifyRelease(dir, options), /Checksum mismatch/);
  hashes(upload, assets);
  assert.throws(() => verifyRelease(dir, options), /differs from release/);
  prepareGitHubFiles(dir);
  assert.equal(verifyRelease(dir, options).version, '1.2.3');
});
const metadata = [
  'package.json',
  'package-lock.json',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
  'src-tauri/tauri.conf.json',
];
function versionFixture() {
  const dir = fs.mkdtempSync(path.join(root, '.local/release-version-'));
  const source = path.join(dir, 'source');
  const build = path.join(dir, 'build');
  for (const target of [source, build]) {
    fs.mkdirSync(path.join(target, 'src-tauri'), { recursive: true });
    writeJson(path.join(target, 'package.json'), { name: 'yaoc', version: '1.2.3' });
    writeJson(path.join(target, 'package-lock.json'), {
      version: '1.2.3',
      packages: { '': { version: '1.2.3' } },
    });
    fs.writeFileSync(
      path.join(target, 'src-tauri/Cargo.toml'),
      '[package]\nname = "yaoc"\nversion = "1.2.3"\n'
    );
    fs.writeFileSync(
      path.join(target, 'src-tauri/Cargo.lock'),
      '[[package]]\nname = "yaoc"\nversion = "1.2.3"\n'
    );
    writeJson(path.join(target, 'src-tauri/tauri.conf.json'), { version: '1.2.3' });
    syncVersion(target, '1.2.3');
  }
  for (const args of [
    ['init', '-q'],
    ['add', '.'],
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-qm',
      'Release fixture',
    ],
  ]) {
    const result = cp.spawnSync('git', args, { cwd: source, windowsHide: true, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  const archive = path.join(build, 'release/archive/official-fixture');
  fs.mkdirSync(archive, { recursive: true });
  writeJson(path.join(archive, 'release-info.json'), { version: '1.2.3' });
  fs.writeFileSync(path.join(build, 'release/keep.exe'), 'original executable');
  return { source, build, archive };
}
test('next development version requires a stable committed release and a saved artifact set', () => {
  assert.equal(nextBase('2026.1.5'), '2026.1.6');
  assert.throws(() => nextBase('1.2.3-dev12121212'), /stable release/);
  const dirty = versionFixture();
  fs.appendFileSync(path.join(dirty.source, 'package.json'), '\n');
  assert.throws(() => startNextVersion(dirty.source, dirty.build), /Commit the stable release/);
  const unsaved = versionFixture();
  fs.unlinkSync(path.join(unsaved.archive, 'release-info.json'));
  assert.throws(() => startNextVersion(unsaved.source, unsaved.build), /Save a verified release/);
  const mismatched = versionFixture();
  fs.appendFileSync(path.join(mismatched.build, 'package.json'), '\n');
  assert.throws(
    () => startNextVersion(mismatched.source, mismatched.build),
    /Source\/local metadata differ/
  );
});
test('next-version preparation changes only metadata and rolls back a failed copy', () => {
  const fixture = versionFixture();
  const version = startNextVersion(fixture.source, fixture.build);
  assert.match(version, /^1\.2\.4-dev\d{8}$/);
  for (const name of metadata)
    assert(
      fs
        .readFileSync(path.join(fixture.source, name))
        .equals(fs.readFileSync(path.join(fixture.build, name)))
    );
  assert.equal(
    fs.readFileSync(path.join(fixture.build, 'release/keep.exe'), 'utf8'),
    'original executable'
  );
  assert.throws(() => startNextVersion(fixture.source, fixture.build), /already have advanced/);
  const rollback = versionFixture();
  const originals = metadata.map((name) => fs.readFileSync(path.join(rollback.source, name)));
  let copies = 0;
  assert.throws(
    () =>
      startNextVersion(rollback.source, rollback.build, {
        copy: (from, to) => {
          if (++copies === 2) {
            fs.writeFileSync(to, 'partial');
            throw Error('Copy fixture failure');
          }
          fs.copyFileSync(from, to);
        },
      }),
    /Copy fixture failure/
  );
  metadata.forEach((name, index) => {
    assert(fs.readFileSync(path.join(rollback.source, name)).equals(originals[index]));
    assert(fs.readFileSync(path.join(rollback.build, name)).equals(originals[index]));
  });
});
