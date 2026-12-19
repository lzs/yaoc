// Keep the GitHub upload folder limited to the public release assets.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assets = [
  'yaoc-x64-portable.zip',
  'yaoc-arm64-portable.zip',
  'yaoc-setup.exe',
  'yaoc-setup.exe.sig',
  'installer-update.json',
  'LICENSE',
  'THIRD_PARTY_LICENSES.txt',
];
const githubFiles = [...assets, 'SHA256SUMS.txt'];
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function prepareGitHubFiles(directory) {
  const output = path.join(directory, 'github');
  // Check inputs before replacing an existing upload set.
  for (const name of assets)
    if (!fs.statSync(path.join(directory, name)).isFile())
      throw new Error('Missing GitHub asset: ' + name);
  fs.mkdirSync(output, { recursive: true });
  for (const name of fs.readdirSync(output))
    if (!githubFiles.includes(name))
      throw new Error('Unexpected file in GitHub upload folder: ' + name);
  for (const name of assets) fs.copyFileSync(path.join(directory, name), path.join(output, name));
  fs.writeFileSync(
    path.join(output, 'SHA256SUMS.txt'),
    assets.map((name) => `${hash(path.join(output, name))}  ${name}`).join('\n') + '\n'
  );
  return output;
}
module.exports = { assets, githubFiles, prepareGitHubFiles };
