# 0.7.3 release checklist

Source repository: https://github.com/mm-lab-dev/3mf-gcode-preview

Prepared on 2026-12-25. The package and lockfile use version 0.7.3. No publication, tag or source push has been performed.

## Release contents

- The Structure tree shows numbered filament slots with color swatches and embedded process, printer and filament presets. Localized settings headings show the source path on hover.

## Build and verify the reviewed artifact

Run from the repository root in PowerShell:

```powershell
New-Item -ItemType Directory -Force test-results,node-cache | Out-Null
$env:TEMP=(Resolve-Path test-results).Path
$env:TMP=$env:TEMP
$env:npm_config_cache=(Resolve-Path node-cache).Path
npm run package -- --out test-results/3mf-gcode-preview-0.7.3.vsix
npm run --silent check:package -- test-results/3mf-gcode-preview-0.7.3.vsix | Set-Content test-results/0.7.3-package-check.json -Encoding utf8
```

The package checker verifies package/lockfile/VSIX versions, final build assets, bundled translations, changelog and excluded files, and prints the VSIX SHA-256. The local record is `test-results/0.7.3-package-check.json`.

Reviewed artifact contains 26 entries and 3,712,152 bytes. SHA-256 is `75c8bb8b6d95fe107771edfaa2e5f36e59158913831bbdf3b896e11ce9162188`.

Install the reviewed artifact using **Extensions: Install from VSIX...** and select `test-results/3mf-gcode-preview-0.7.3.vsix`. Test results are recorded in [TESTING.md](TESTING.md).

## Publication

Before publication, confirm access to the `mm-lab` publisher and review the prepared source and artifact. After publication is explicitly authorized, commit/tag/push the reviewed source and publish the reviewed VSIX through Marketplace publisher management or `vsce publish --packagePath test-results/3mf-gcode-preview-0.7.3.vsix`. Using the reviewed package avoids rebuilding a different artifact at publication time.

A real Remote-SSH session has not been revalidated for 0.7.3. Local integration tests cover changes, deletion and recreation outside the workspace, read-only virtual files, previews, comparison and tab retention.
