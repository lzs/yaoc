# Microsoft Store release checklist

GitHub and Microsoft Store are separate destinations. This checklist assumes a final, tested official build; see [RELEASING.md](RELEASING.md) for the complete process.

## Prepare the file

From the source checkout:

```powershell
.\scripts\release.ps1 PackageStore
```

If you have not built the official release yet, use `BuildOfficial` instead; it already includes Store packaging. Connect SimplySign and have the existing Tauri key available for that full build. Packaging-only does not need the key/password or another signing session.

The command checks the existing stable build, runs MakeAppx, verifies the outputs, and prints a saved archive folder. **Upload `<saved-folder>/msix/yaoc.msixbundle`**. The bundle includes x64 and ARM64. Do not upload the GitHub installer/portable ZIPs in this MSIX submission.

Official packaging uses the public identity in `src-tauri/windows/msix-store.json` and defaults to package version `<app-version>.0`. The verifier rejects stale versions, wrong identities, and mismatched payloads. The outer bundle remains unsigned for Store submission; Microsoft signs approved packages.

## Update the submission

1. In Partner Center, select the existing YAOC app and start/open its update submission.
2. **Packages:** upload the saved bundle, wait for validation, and confirm version and x64/ARM64 coverage. Remove superseded packages from the draft once replacement coverage is confirmed. The live version stays available during review.
3. **Store listings:** update What's new and screenshots, including `docs/assets/store-floating-compact.png`. Review support/privacy links.
4. Keep Pricing and availability, Properties, and Age ratings unchanged if still accurate and complete.
5. Save the `runFullTrust` justification below. Put demo instructions in the separate reviewer-notes field if available.
6. Under **Submission options**, choose automatic publication or a manual hold. Review and **Submit for certification**. For a manual hold, return to **Publish now** after approval.
7. After publication, verify a fresh installation and an update from the previous Store version.

## Capability justification — use exactly this text

> YAOC is a Tauri-based Win32 desktop application packaged as MSIX. It requires runFullTrust to run its native executable and use Windows desktop APIs for WebView2 hosting, window management, local settings, and user-initiated file operations, including conversation exports. It runs with the signed-in user's standard permissions and does not require administrator privileges.

## Optional notes for certification

> Select Built-in Demo Gateway (Offline Test), connect, and send a message; no external account is needed. Use the title-bar pin or Alt+Shift+M for floating compact mode, then its translucency button for a translucent background. Microsoft Edge WebView2 Runtime is required.

## Before publishing

Complete Windows App Certification Kit and native package testing on both architectures. Test a separately signed copy on a test machine or use a Store flight. Store/MSIX copies use package-private state, removed on uninstall, and Store/MSIX updates rather than the NSIS updater.

The saved archive protects upload files from later Canary builds. Prepare it before advancing development with `release.ps1 NextVersion`. The detailed signing and SDK references remain in [BUILD.md](BUILD.md) and [UPDATES.md](UPDATES.md).

Microsoft references: [Package upload](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/upload-app-packages), [update submissions](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/publish-update-to-your-app-on-store), and [publishing options](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/manage-submission-options).
