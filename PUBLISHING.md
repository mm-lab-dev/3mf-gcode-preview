# 0.7.1 release checklist

Source repository: https://github.com/mm-lab-dev/3mf-gcode-preview

Prepared on 2026-12-24. The package and lockfile use version 0.7.1. No publication, tag or source push has been performed.

## Release contents

- The preview and comparison now count only the entries they extract. A large unused object mesh can no longer block preview of the embedded G-code.
- The 3MF input limit is 256 MiB. Standalone G-code and individual extracted entries retain their 128 MiB limit. The extraction budget is 256 MiB per archive, with a maximum of 10,000 entries including skipped files.
- English and Japanese diagnostics identify the affected entry when it exceeds the limit.

## Build and verify the reviewed artifact

Run from the repository root in PowerShell:

```powershell
New-Item -ItemType Directory -Force test-results,node-cache | Out-Null
$env:TEMP=(Resolve-Path test-results).Path
$env:TMP=$env:TEMP
$env:npm_config_cache=(Resolve-Path node-cache).Path
npm run package -- --out test-results/3mf-gcode-preview-0.7.1.vsix
npm run --silent check:package -- test-results/3mf-gcode-preview-0.7.1.vsix | Set-Content test-results/0.7.1-package-check.json -Encoding utf8
```

The package checker verifies package/lockfile/VSIX versions, final build assets, bundled translations, changelog and excluded files, and prints the VSIX SHA-256. The local record is `test-results/0.7.1-package-check.json`.

Reviewed artifact contains 26 entries and 3,704,341 bytes. SHA-256 is `9db0a56117a73c7762193c8faa5473c21f610b09dd8964d4dedf1811b65b47a6`.

Install the reviewed artifact using **Extensions: Install from VSIX...** and select `test-results/3mf-gcode-preview-0.7.1.vsix`. Test results are recorded in [TESTING.md](TESTING.md).

## Publication

Before publication, confirm access to the `mm-lab` publisher and review the prepared source and artifact. After publication is explicitly authorized, commit/tag/push the reviewed source and publish the reviewed VSIX through Marketplace publisher management or `vsce publish --packagePath test-results/3mf-gcode-preview-0.7.1.vsix`. Using the reviewed package avoids rebuilding a different artifact at publication time.

A real Remote-SSH session has not been revalidated for 0.7.1. The local integration test covers read-only virtual filesystem input, normal/model previews, two-file comparison and tab retention.
