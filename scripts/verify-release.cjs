// Validate and preserve the exact files intended for release.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const identity = require('../src-tauri/windows/msix-store.json');
const { signToolPath } = require('./windows-signing.cjs');
const {
  assets,
  githubFiles: uploadFiles,
  prepareGitHubFiles,
} = require('./github-release-files.cjs');
const githubFiles = [
  'yaoc-x64.exe',
  'yaoc-arm64.exe',
  'yaoc-x64-portable.zip',
  'yaoc-arm64-portable.zip',
  'yaoc-setup.exe',
  'yaoc-setup.exe.sig',
  'installer-update.json',
  'SHA256SUMS.txt',
  'LICENSE',
  'THIRD_PARTY_LICENSES.txt',
];
const msixFiles = [
  'yaoc-x64.msix',
  'yaoc-arm64.msix',
  'yaoc.msixbundle',
  'build-info.json',
  'SHA256SUMS.txt',
  'README.txt',
];
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function checksums(directory, expected) {
  const remaining = new Set(expected);
  for (const line of fs
    .readFileSync(path.join(directory, 'SHA256SUMS.txt'), 'utf8')
    .trim()
    .split(/\r?\n/)) {
    const match = /^([a-f0-9]{64})  (.+)$/i.exec(line);
    if (!match || !remaining.delete(match[2]))
      throw new Error('Unexpected or duplicate checksum entry.');
    if (hash(path.join(directory, match[2])) !== match[1].toLowerCase())
      throw new Error('Checksum mismatch: ' + match[2]);
  }
  if (remaining.size) throw new Error('Missing checksum entries: ' + [...remaining].join(', '));
}
function checkExecutable(file, version) {
  const result = cp.spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `
    $ErrorActionPreference = 'Stop'
    if ((Get-Item -LiteralPath $env:YAOC_VERIFY_EXE).VersionInfo.ProductVersion -ne $env:YAOC_VERIFY_VERSION) { throw 'Executable version mismatch.' }
  `,
    ],
    {
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, YAOC_VERIFY_EXE: file, YAOC_VERIFY_VERSION: version },
    }
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error('Executable verification failed: ' + path.basename(file));
  const signed = cp.spawnSync(signToolPath(), ['verify', '/pa', '/all', '/tw', file], {
    stdio: 'inherit',
    windowsHide: true,
  });
  if (signed.error) throw signed.error;
  if (signed.status !== 0)
    throw new Error('Authenticode signature/timestamp verification failed: ' + path.basename(file));
}
function verifyRelease(
  directory,
  {
    store = true,
    executableCheck = checkExecutable,
    storeVersion = process.env.YAOC_MSIX_VERSION,
  } = {}
) {
  const files = [...githubFiles, ...(store ? msixFiles.map((name) => 'msix/' + name) : [])];
  for (const name of files)
    if (!fs.statSync(path.join(directory, name)).isFile())
      throw new Error('Missing release file: ' + name);
  const update = JSON.parse(fs.readFileSync(path.join(directory, 'installer-update.json'), 'utf8'));
  const version = update.version;
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error('Expected an official stable release version.');
  const signature = fs.readFileSync(path.join(directory, 'yaoc-setup.exe.sig'), 'utf8').trim();
  if (!signature || !/^[A-Za-z0-9+/=]+$/.test(signature))
    throw new Error('Missing installer updater signature.');
  for (const arch of ['windows-x86_64', 'windows-aarch64']) {
    const entry = update.platforms?.[arch];
    if (
      entry?.signature !== signature ||
      entry?.url !== `https://github.com/lzs/yaoc/releases/download/v${version}/yaoc-setup.exe`
    )
      throw new Error('Incorrect updater entry: ' + arch);
  }
  checksums(directory, [
    'yaoc-x64.exe',
    'yaoc-arm64.exe',
    'yaoc-x64-portable.zip',
    'yaoc-arm64-portable.zip',
    'yaoc-setup.exe',
  ]);
  let packageVersion;
  if (store) {
    const msix = path.join(directory, 'msix');
    const info = JSON.parse(fs.readFileSync(path.join(msix, 'build-info.json'), 'utf8'));
    const receiptPath = path.join(directory, 'release-info.json');
    const receipt = fs.existsSync(receiptPath)
      ? JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
      : null;
    packageVersion = storeVersion || receipt?.storePackageVersion || version + '.0';
    if (
      info.applicationVersion !== version ||
      info.version !== packageVersion ||
      info.developmentIdentity !== false ||
      info.signed !== false ||
      Object.entries(identity).some(([key, value]) => info[key] !== value)
    )
      throw new Error('Stale MSIX package or incorrect Store identity/version.');
    for (const arch of ['x64', 'arm64'])
      if (info.payloads?.[arch] !== hash(path.join(directory, `yaoc-${arch}.exe`)))
        throw new Error('MSIX payload differs from release executable: ' + arch);
    checksums(msix, ['yaoc-x64.msix', 'yaoc-arm64.msix', 'yaoc.msixbundle']);
  }
  for (const name of ['yaoc-x64.exe', 'yaoc-arm64.exe', 'yaoc-setup.exe'])
    executableCheck(path.join(directory, name), version);
  const upload = path.join(directory, 'github');
  if (fs.existsSync(upload)) {
    if (JSON.stringify(fs.readdirSync(upload).sort()) !== JSON.stringify([...uploadFiles].sort()))
      throw new Error('GitHub upload folder must contain exactly the public release assets.');
    checksums(upload, assets);
    for (const name of assets)
      if (hash(path.join(upload, name)) !== hash(path.join(directory, name)))
        throw new Error('GitHub upload asset differs from release: ' + name);
  }
  return { version, storePackageVersion: packageVersion, files };
}
function snapshotRelease(directory, options = {}) {
  const verified = verifyRelease(directory, options);
  prepareGitHubFiles(directory);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destination = path.join(directory, 'archive', `official-${verified.version}-${stamp}`);
  fs.mkdirSync(destination, { recursive: true });
  for (const name of verified.files) {
    const output = path.join(destination, name);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.copyFileSync(path.join(directory, name), output);
    if (hash(output) !== hash(path.join(directory, name)))
      throw new Error('Snapshot copy failed: ' + name);
  }
  prepareGitHubFiles(destination);
  const receipt = {
    version: verified.version,
    storePackageVersion: verified.storePackageVersion,
    created: new Date().toISOString(),
    files: [...verified.files, ...uploadFiles.map((name) => 'github/' + name)],
  };
  // Only public artifact names and versions belong in the portable receipt.
  fs.writeFileSync(
    path.join(destination, 'release-info.json'),
    JSON.stringify(receipt, null, 2) + '\n'
  );
  return destination;
}
module.exports = { verifyRelease, snapshotRelease, checksums };
if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    if (!args[0]) throw new Error('Supply the release artifact directory.');
    const options = { store: !args.includes('--github-only') };
    if (args.includes('--snapshot')) {
      const saved = snapshotRelease(args[0], options);
      console.log('Verified release saved to: ' + saved);
      console.log('GitHub: upload every file in ' + path.join(saved, 'github'));
      if (options.store)
        console.log('Microsoft Store: upload ' + path.join(saved, 'msix', 'yaoc.msixbundle'));
    } else console.log('Verified official YAOC ' + verifyRelease(args[0], options).version);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
