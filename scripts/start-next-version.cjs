// Update only version metadata after saving and committing the stable release.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const { createBuildInfo, syncVersion } = require('./sync-version.cjs');
const metadata = [
  'package.json',
  'package-lock.json',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
  'src-tauri/tauri.conf.json',
];
function nextBase(version) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!match)
    throw new Error(
      'Source must have a stable release version; development may already have advanced.'
    );
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}
function startNextVersion(source, buildRoot, { copy = fs.copyFileSync } = {}) {
  const version = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8')).version;
  const next = nextBase(version);
  const clean = cp.spawnSync('git', ['diff', '--quiet', 'HEAD', '--', ...metadata], {
    cwd: source,
    windowsHide: true,
  });
  if (clean.status !== 0)
    throw new Error('Commit the stable release metadata before advancing development.');
  const archive = path.join(buildRoot, 'release/archive');
  const saved =
    fs.existsSync(archive) &&
    fs.readdirSync(archive).some((name) => {
      const receipt = path.join(archive, name, 'release-info.json');
      return (
        fs.existsSync(receipt) && JSON.parse(fs.readFileSync(receipt, 'utf8')).version === version
      );
    });
  if (!saved) throw new Error('Save a verified release first: run release.ps1 Verify.');
  const originals = metadata.map((name) => [name, fs.readFileSync(path.join(source, name))]);
  for (const [name, bytes] of originals)
    if (!fs.readFileSync(path.join(buildRoot, name)).equals(bytes))
      throw new Error(
        'Source/local metadata differ; prepare the matching official workspace first: ' + name
      );
  const generated = createBuildInfo(next, false, new Date(), 'canary').version;
  syncVersion(buildRoot, generated);
  const generatedFiles = new Map(
    metadata.map((name) => [name, fs.readFileSync(path.join(buildRoot, name))])
  );
  const copied = new Set();
  const staged = new Map(
    metadata.map((name) => [name, path.join(source, name) + '.' + crypto.randomUUID() + '.tmp'])
  );
  try {
    // Stage complete files next to their destinations before replacing any source metadata.
    for (const name of metadata)
      copy(path.join(buildRoot, name), staged.get(name), fs.constants.COPYFILE_EXCL);
    for (const [name, bytes] of originals) {
      if (!fs.readFileSync(path.join(source, name)).equals(bytes))
        throw new Error('Source metadata changed during version preparation: ' + name);
      fs.renameSync(staged.get(name), path.join(source, name));
      copied.add(name);
    }
  } catch (error) {
    for (const [name, bytes] of originals) {
      if (
        copied.has(name) &&
        fs.readFileSync(path.join(source, name)).equals(generatedFiles.get(name))
      )
        fs.writeFileSync(path.join(source, name), bytes);
      fs.writeFileSync(path.join(buildRoot, name), bytes);
    }
    throw error;
  } finally {
    for (const temporary of staged.values()) fs.rmSync(temporary, { force: true });
  }
  return generated;
}
module.exports = { nextBase, startNextVersion };
if (require.main === module) {
  try {
    const [source, buildRoot] = process.argv.slice(2);
    if (!source || !buildRoot) throw new Error('Supply source and local build directories.');
    console.log('Development version prepared: ' + startNextVersion(source, buildRoot));
    console.log('Review and commit the five version metadata files.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
