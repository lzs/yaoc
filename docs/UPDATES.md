# Distribution and updates

For the short, scripted release process, see [RELEASING.md](RELEASING.md); the Store-only checklist is [STORE_RELEASE.md](STORE_RELEASE.md).

YAOC ships one combined per-user NSIS installer (`yaoc-setup.exe`) and standalone single-file executables for Windows x64 and ARM64. Both contain the same application executable for a given architecture/version. "Portable" means no installer is required; settings stay on the Windows account.

Both modes share %APPDATA%\yaoc and the WebView2 profile at %LOCALAPPDATA%\io.github.lzs.yaoc. DPAPI-protected credentials remain account-bound. A user-profile file lock is acquired before mode detection, credentials, WebView2, notification integration or hotkeys. Another launch signals the primary to show its window and exits. Only one instance can use the shared profile, including across logon sessions (Windows cannot focus another session's desktop).

The installer creates install-metadata.json next to yaoc.exe, containing formatVersion 1 and the absolute installDirectory. Metadata may be UTF-8 or NSIS UTF-16LE. Missing metadata means portable; malformed, inaccessible or location-mismatched metadata produces a startup error. Copy a standalone executable into a separate directory to use portable mode. About shows the active mode and executable/data paths.

## Updates

Both modes check official releases using https://github.com/lzs/yaoc/releases/latest/download/installer-update.json. Versions must be stable SemVer newer than the running version; Beta builds also check official releases only. Discovery uses HTTPS; installer bytes require Tauri signature verification, independently of Authenticode. Discovery information alone never authorizes code execution.

Installed mode uses tauri-plugin-updater, pinned in Cargo, to download/verify the combined NSIS installer (the same signed file for both architecture entries). The download URL must belong to the exact versioned lzs/yaoc release. Installation verifies the bytes again and passes the running installation directory to NSIS. Existing drafts, attachments, active responses and unsaved/saving files block the confirmed install/restart action. Tauri saves window state before exiting, and NSIS waits for the exact installed executable to become writable before modifying it. No process-name-wide termination is used. Installation errors are reported; there is no automatic startup-crash rollback. Re-run a trusted installer if recovery is needed.

Portable mode only reports the newer version and opens the official release page. Quit YAOC including the tray icon, download and extract the matching x64/ARM64 portable ZIP and replace the old executable with the extracted file. Shared settings remain intact. Backend commands reject download and install in portable mode. There is no portable self-replacement implementation, custom signed manifest or predecessor-wait protocol.

## Windows integration and uninstall

NSIS owns YAOC's standard shortcut, shortcut AUMID and installed notification registration. The application selects its process AUMID but never creates shortcuts or rewrites installed registration. Both modes use native Windows toast notifications. Portable mode registers only HKCU\Software\Classes\AppUserModelId\io.github.lzs.yaoc.portable, with display name YAOC Portable and an icon cached at %LOCALAPPDATA%\io.github.lzs.yaoc\notifications\portable.png. It uses tauri-winrt-notification directly with that identity, including when hidden in the tray. It creates no shortcut and never modifies the installed AUMID. Clicking an on-screen portable toast shows the running app; activation from Notification Center after the toast expires or after YAOC exits is not implemented. Windows notification settings and Do Not Disturb still apply.

Portable registration persists between launches to preserve Windows notification settings and history. All portable copies share this one account-wide identity; moving or deleting an executable leaves no executable-path registration. Launching portable YAOC repairs its owned registration/icon. To remove portable integration permanently, quit all portable copies, delete only HKCU\Software\Classes\AppUserModelId\io.github.lzs.yaoc.portable and its cached portable.png icon. The installed uninstaller leaves these portable-owned resources intact.

The vendored NSIS template comes from tauri-cli-v2.10.1 under MIT/Apache-2.0. YAOC removes its data-deletion checkbox and deletion code completely; no data-deletion command-line switch exists. Ordinary and silent uninstalls and upgrades preserve both shared data directories. Uninstall deletes only installer-owned application files, metadata and integration. It uses the actual installation directory and leaves unrelated files and portable copies intact. Windows DPAPI master keys are never touched. Upgrade does not remove installed notification identity.

## Build and publish

Local development builds are now called **Canary**: unsigned portable executables, without installers. Beta is reserved for requested prerelease distribution with signed executables and installers; Official is a requested stable signed release with Tauri updater signatures. See [BUILD.md](BUILD.md#build-channel-policy) for the policy; `scripts/build-local.ps1` defaults to Canary, and the About badge shows the channel. The following commands describe the Beta distribution packaging path (`build-local.ps1 -Channel Beta`):

```powershell
npm.cmd run dist:all
npm.cmd run notices
npm.cmd run package:installers
```

The packaging command captures the ARM64 payload first, then bundles both existing executables in one x64-hosted NSIS installer using native OS architecture detection and then invokes package:portable, preserving three rolling backup generations in release/archive/. If Windows still holds the oldest image open, it is moved to release/archive/.in-use so the active session can continue; a later packaging run removes it after it exits. Outputs are release/yaoc-x64.exe, yaoc-arm64.exe, yaoc-setup.exe, plus yaoc-x64-portable.zip and yaoc-arm64-portable.zip (each containing the matching EXE, LICENSE and THIRD_PARTY_LICENSES.txt), notices and SHA256SUMS.txt covering the loose EXEs and ZIPs. Embedded WebView2Loader.dll is retained; portable copies still require the WebView2 runtime. NSIS can bootstrap the runtime.

Beta packaging can be unsigned for local testing. It does not publish official update metadata. If no updater public key was compiled into a Beta, installed update checks explain that installation is unconfigured and direct the user to manual downloads.

Official builds must be requested explicitly. The former npm run updates:keygen command created a PKCS8 identity for the removed custom portable updater. It is not the Tauri signing format. Generate a separate Tauri key pair once, keeping the existing signing directory and leaving the old files untouched.

Run locally from the repository root. Use an existing secure signing directory outside the repository, and choose a password when prompted:

```powershell
$yaocSigningDir = Read-Host "Existing secure signing directory (outside the repository)"
npm.cmd exec -- tauri signer generate -w "$yaocSigningDir\yaoc-tauri-updater.key"
```

Do not use --force or overwrite an existing key. Keep the resulting yaoc-tauri-updater.key and its password securely backed up; yaoc-tauri-updater.key.pub is the shareable public key. Reuse this new Tauri identity for subsequent releases. Do not commit private signing material.

Before each official build, configure the same PowerShell session:

```powershell
$yaocSigningDir = Read-Host "Existing secure signing directory (outside the repository)"
$env:YAOC_UPDATER_PUBLIC_KEY = (Get-Content -Raw "$yaocSigningDir\yaoc-tauri-updater.key.pub").Trim()
$env:TAURI_SIGNING_PRIVATE_KEY = "$yaocSigningDir\yaoc-tauri-updater.key"
$yaocKeyPassword = Read-Host "Tauri updater key password" -AsSecureString
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [System.Net.NetworkCredential]::new('', $yaocKeyPassword).Password
```

The password is supplied to the signing tool through this process's environment; the hidden prompt avoids putting it in command history. Do not print or share the password/private key. With the environment configured, the explicitly requested official build sequence is:

```powershell
npm.cmd run release:package
```

The release:package command checks the signing environment, adds the Cargo and LLVM-MinGW tools to its child PATH, and runs check, release, notices and package:installers in order. It stops on the first failure, builds both architectures, and uses the current base version. It does not tag or publish anything. Keep the signing variables loaded until it finishes.

After signing, clear the password from the shell environment:

```powershell
Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
Remove-Variable yaocKeyPassword
```

YAOC supports optional Windows Authenticode signing with the owner's Certum Code Signing in the Cloud certificate. Install SimplySign Desktop and Windows SDK Signing Tools for Desktop Apps, then connect SimplySign Desktop using the phone app before building. From the network source checkout, run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-local.ps1 -Channel Beta -Sign
```

This builds a signed Beta in the local workspace (the wrapper rejects `-Sign` for the default Canary channel), automatically selecting the single valid code-signing certificate and finding SignTool. If multiple certificates exist, add `-CertificateThumbprint "YOUR_CERTIFICATE_THUMBPRINT"`. An official build still requires an explicit request and the separate Tauri updater signing environment above. The certificate thumbprint is public; SimplySign tokens and PINs stay in its apps and are never stored in source.

For direct local packaging, set `YAOC_AUTHENTICODE_THUMBPRINT` to the certificate thumbprint and optionally `TAURI_WINDOWS_SIGNTOOL_PATH` to an explicit SignTool path before `npm.cmd run package:installers`. Tauri signs each application after its bundle marker is patched, signs NSIS plugins and the uninstaller, and signs the installer before generating detached updater signatures. The capture hook verifies the application signature and timestamp before embedding it. Packaging verifies installers and both portable payloads before creating ZIPs and checksums; a failed signature or missing timestamp stops packaging. Do not sign distributed files afterward, as that invalidates checksums and detached updater signatures.

Without `-Sign` or `YAOC_AUTHENTICODE_THUMBPRINT`, existing unsigned build/CI workflows remain available. Authenticode does not replace Tauri updater signing and does not guarantee immediate SmartScreen reputation. MSIX bundle signing remains separate; its manifest publisher must match the certificate subject.

References: [Certum SimplySign setup](https://support.certum.eu/en/installation-of-the-simplysign-applications/), [Certum signing guide](https://files.certum.eu/documents/manual_en/CS-Code_Signing_in_the_Cloud_Signtool_jarsigner_signing.pdf), [Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool).

The custom NSIS template captures the exact bundle-type-patched application payload before Tauri restores its input. Packaging promotes that payload to the target executable and portable outputs, then hashes it. A verified pristine backup allows repeat packaging. Tauri generates detached updater signatures for the completed combined installer.

package:installers generates installer-update.json for official builds from the combined installer .sig file, mapping both Windows architectures to the same URL and signature. Official packaging collects the eight upload files in `release/github/`, with checksums covering that upload set. Publish every file in that folder (prefer its verified archive copy) together as an immutable non-prerelease GitHub release tagged v<version>. Never publish Beta artifacts as official updates. No Tauri private signing identity is supplied by this repository.

## GitHub Actions signing

The manual `Build official release draft` workflow builds native x64 and ARM64 executables, packages the combined NSIS installer, and creates a draft GitHub Release. It never publishes the draft automatically. It uses the current base version; bump matching manifests and lockfiles before starting work toward a new release.

Configure the repository's `release` environment under Settings > Environments:

- Allow only the `main` branch and require approval from the release owner. A solo maintainer must be allowed to approve their own run.
- Set the environment variable `YAOC_UPDATER_PUBLIC_KEY` to the contents of `yaoc-tauri-updater.key.pub`.
- Set the environment secret `TAURI_SIGNING_PRIVATE_KEY` to the contents of the existing `yaoc-tauri-updater.key`, not its local path.
- Set the environment secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to that key's password. Never put the password in a workflow input, source file, or command-line argument.

The `main` branch requires pull requests with owner approval from non-admin contributors, dismisses stale approvals after new commits, and blocks force pushes and deletion. `.github/CODEOWNERS` assigns all files to `@lzs`, including workflow files and other inputs executed during signing. The owner retains the administrator override for solo maintenance, so their direct pushes do not require a separate pull-request approval. The release environment still requires approval even for owner-triggered releases. The owner can change repository protections; these controls do not protect against compromise of the owner account.

GitHub Actions cannot securely prompt for a password during a running job. Approval authorizes the job to use its stored secrets; it does not supply the password. The private key and password are exposed only to the installer packaging/signing step, while the public key is available during compilation. Code executed by the signing step can access its secrets, so review release code and dependency changes before approval. Keep the same key pair securely backed up outside GitHub.

To create an official draft explicitly:

```powershell
gh workflow run release.yml --repo lzs/yaoc --ref main
```

Approve the pending `release` environment request on the run page. Verify the draft's artifacts before manually publishing it. To keep the key password off GitHub, use the local signing procedure above instead and upload the completed signed artifacts; do not trigger this workflow without its required signing configuration.

## Native acceptance checks

Validate on x64 and ARM64 Windows: install, update, confirmed restart, missing runtime, notifications, hotkeys and second-launch focusing. Check absent/corrupt/stale/copied metadata; switch between installed and portable launches and confirm profiles and localStorage are shared. Test a Unicode/spaced installation path. Verify uninstall (interactive and silent) and upgrades retain sentinel files in both data directories and unrelated files in the installation directory. After uninstall, portable YAOC must still open the same profile. Verify portable checks show only manual-download actions and backend install/download calls fail. Test locked installed files and failed installer downloads/signatures without changing portable copies. Native GUI and signed-release testing requires an interactive Windows host and signing credentials.
