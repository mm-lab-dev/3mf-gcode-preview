# 0.7.0 release checklist

Source repository: https://github.com/mm-lab-dev/3mf-gcode-preview

Prepared on 2026-12-21. The release adds two-file G-code comparison and includes the reviewed rendering, warning and tab-retention fixes. Package and lockfile versions are 0.7.0. Marketplace publication, source push and release tagging have not been performed.

## Release contents

- Explorer two-file selection and Command Palette comparison, independent plate selection, physical-Z overlay, exact file/G-code hashes, command-text and settings differences, and VS Code text diff.
- The normal viewer controls and source bead geometry are reused. Comparison hides all action/current-position markers and has one set of difference filters.
- Comparison runs automatically. Structure/settings source selection is inside Structure and changes metadata only. Reload rereads both original files.
- Normal and comparison tabs retain their context while hidden.
- Japanese and English UI labels, dialogs, owned error messages and parser diagnostics are checked. Filenames, setting keys/values and source G-code stay as supplied; unknown system diagnostics remain intact.
- Local slicer research, samples, dependency caches, tests and generated test results are excluded from the VSIX. Existing research directories are preserved locally.

## Build and verify the reviewed artifact

Run from the repository root in PowerShell:

```powershell
New-Item -ItemType Directory -Force test-results,node-cache | Out-Null
$env:TEMP=(Resolve-Path test-results).Path
$env:TMP=$env:TEMP
$env:npm_config_cache=(Resolve-Path node-cache).Path
npm run package -- --out test-results/3mf-gcode-preview-0.7.0.vsix
npm run check:package -- test-results/3mf-gcode-preview-0.7.0.vsix
```

The package checker verifies package/lockfile/VSIX versions, final build assets, bundled translations, changelog and excluded files, and prints the VSIX SHA-256. The local record is `test-results/0.7.0-package-check.json`.

Reviewed artifact: 26 entries, 3,720,801 bytes. SHA-256: `5e93f8952a71cbeb1ed27e02d78b5106962778901bbcaeba6a69379b6b9cad6e`.

Install the reviewed artifact using **Extensions: Install from VSIX...** and select `test-results/3mf-gcode-preview-0.7.0.vsix`. Test results are recorded in [TESTING.md](TESTING.md).

## Publication

Before publication, confirm access to the `mm-lab` publisher and review the prepared source and artifact. After publication is explicitly authorized, commit/tag/push the reviewed source and publish the reviewed VSIX through Marketplace publisher management or `vsce publish --packagePath test-results/3mf-gcode-preview-0.7.0.vsix`. Using the reviewed package avoids rebuilding a different artifact at publication time.

A real Remote-SSH session has not been revalidated for 0.7.0. The local integration test covers read-only virtual filesystem input, normal/model previews, two-file comparison and tab retention.
