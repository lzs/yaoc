# Release YAOC: GitHub and Microsoft Store

Run the commands below from the source checkout in PowerShell. Build products stay in the local workspace (by default, your Documents folder under `Builds/yaoc`). No command commits, tags, uploads, or publishes automatically.

## Commands

| Command | Use it for |
| --- | --- |
| `.\scripts\release.ps1 BuildOfficial` | Signed x64/ARM64 build, GitHub downloads, Store bundle, checks, and a verified archive |
| `.\scripts\release.ps1 PackageStore` | Add a Store bundle to an existing matching official build; no key/password needed |
| `.\scripts\release.ps1 Verify` | Verify existing release outputs and save an upload-ready archive |
| `.\scripts\release.ps1 NextVersion` | Advance the committed stable version to the next development patch without rebuilding |

`BuildOfficial` and `PackageStore` already verify and archive their outputs. You do not need to run `Verify` again afterward. `Verify` is useful for builds made using the older commands.

If PowerShell execution policy blocks a command, use this prefix instead:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\release.ps1 BuildOfficial
```

## 1. Prepare and build

- Start from the reviewed commit on `main`, with source changes committed and CI passing. Confirm the intended version has not already been published.
- Have Node/npm, Rust, LLVM-MinGW, and Windows SDK signing/packaging tools installed. Connect the signing certificate in SimplySign Desktop.
- Reuse the existing Tauri updater private key and its adjacent `.pub` file, stored outside both the checkout and the build workspace.

```powershell
.\scripts\release.ps1 BuildOfficial
```

The script prompts for the existing key file and its password. It restores signing environment variables afterward; it does not save credentials. The build runs dependency audits, formatting, TypeScript and frontend tests, both native builds, native Rust tests, Clippy, browser tests, license notices, installer/portable packaging, and MSIX packaging. A missing `cargo-audit` is installed at the CI-pinned version.

Verification checks checksums, stable versions, timestamped Authenticode signatures, installer update metadata, and the Store identity and matching payloads. It then prints a verified folder under the local `release/archive/official-<version>-<timestamp>/`. **For GitHub, upload every file in its `github/` subfolder; for Microsoft Store, upload `msix/yaoc.msixbundle`.** The active `release/github/` folder also contains the GitHub upload set, but prefer the saved archive so later builds cannot replace the files you intend to distribute. No separate manual checksum/signature commands are needed.

If you already built the signed official executables but forgot MSIX:

```powershell
.\scripts\release.ps1 PackageStore
```

Useful options:

- `-GitHubOnly`: omit Store packaging/verification for a GitHub-only release.
- `-BuildRoot <local-directory>`: choose a different local workspace, or set `YAOC_BUILD_ROOT` privately.
- `-SigningKeyPath <key-file>`: avoid the path prompt, or set `YAOC_TAURI_KEY_PATH` privately. The password remains a hidden prompt.
- `-CertificateThumbprint <thumbprint>`: select a certificate when more than one is available.
- `Verify -ArtifactsPath <saved-folder>`: recheck an archived release.
- `-WhatIf`: preview an action without building, signing, copying, or changing versions.

## 2. Do the remaining manual testing

Test the final artifacts on x64 and ARM64: launch/install, pairing or demo connection, chat/attachments, workspace saves, notifications/tray/hotkeys, compact mode in both themes, and upgrade/uninstall behavior. Run Windows App Certification Kit and test the MSIX package through a properly signed test copy or Store flight.

Automation cannot replace these native acceptance checks. For detailed platform behavior or troubleshooting, see [BUILD.md](BUILD.md) and [UPDATES.md](UPDATES.md).

## 3. Publish to GitHub

Review and commit the generated stable version metadata, then tag that commit. Replace no existing published tag or artifacts. Run each step only after the preceding one succeeds:

```powershell
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
git add -- package.json package-lock.json src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/tauri.conf.json THIRD_PARTY_LICENSES.txt
git commit -m "Release YAOC $version"
if ($LASTEXITCODE -ne 0) { throw 'Release commit failed.' }
git tag -a "v$version" -m "YAOC $version"
if ($LASTEXITCODE -ne 0) { throw 'Release tag failed.' }
git push origin main "v$version"
```

Use the repository's review process if branch protection requires it. If the stable release commit/tag already exists, do not recreate it.

Create a draft on [GitHub Releases](https://github.com/lzs/yaoc/releases/new), select the release tag, and **upload every file inside `<saved-folder>/github/`**. This folder contains exactly the eight GitHub assets, including a `SHA256SUMS.txt` covering those uploads. No files need to be selected from the archive root.

Review the notes and assets, then publish as a stable release and mark it latest. Check the download links and installed update flow. Keep loose executable backups and archive receipts local.

## 4. Submit to Microsoft Store

GitHub publication does not update Microsoft Store. In the existing YAOC app in Partner Center:

1. Start an update or open the draft submission.
2. Under **Packages**, upload **`msix/yaoc.msixbundle` from the verified archive**. Confirm its version and both architectures validated; remove superseded packages from this draft when coverage is preserved.
3. Under **Store listings**, update What's new and screenshots. The compact screenshot is `docs/assets/store-floating-compact.png`.
4. Keep other sections unchanged if accurate. Save the capability justification below. Choose automatic publishing or a manual hold under Submission options.
5. Review and select **Submit for certification**. If held for manual publication, use **Publish now** after approval. Test a Store update/fresh install after publication.

For the `runFullTrust` justification, use:

> YAOC is a Tauri-based Win32 desktop application packaged as MSIX. It requires runFullTrust to run its native executable and use Windows desktop APIs for WebView2 hosting, window management, local settings, and user-initiated file operations, including conversation exports. It runs with the signed-in user's standard permissions and does not require administrator privileges.

Optional reviewer testing notes belong in **Notes for certification**, separately:

> Select Built-in Demo Gateway (Offline Test), connect, and send a message; no external account is needed. Use the title-bar pin or Alt+Shift+M for floating compact mode, then its translucency button for a translucent background. Microsoft Edge WebView2 Runtime is required.

Official packages use `src-tauri/windows/msix-store.json` for the public Partner Center identity. The Store version defaults to `<app-version>.0` and must be newer than the existing Store package. The outer bundle is intentionally unsigned; Microsoft signs approved submissions. Store package updates use the Store/MSIX path, not the GitHub installer updater. See the [Store-only checklist](STORE_RELEASE.md).

## 5. Start the next development version

Once the final release artifacts are safely archived and the stable metadata is committed:

```powershell
.\scripts\release.ps1 NextVersion
```

For example, stable `2026.1.5` becomes `2026.1.6-devMMDDHHMM`. The command checks for a saved release and clean, matching metadata, generates the version locally, and returns only the five metadata files to source. It does not touch release executables. Review, commit, and push those changes normally.

## If something fails

Stop at the failure. Fix source/dependency issues before rebuilding; reconnect SimplySign or select the correct certificate for signing errors. A version/identity/payload mismatch means the Store package is stale or mismatched: regenerate it from the intended official build. Use a saved archive for uploads if a later build replaced active outputs. Never generate a new updater identity to resolve a password error.
