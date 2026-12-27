# 0.7.4 release checklist

Source repository: https://github.com/mm-lab-dev/3mf-gcode-preview

Prepared on 2026-12-27. The package and lockfile use version 0.7.4. Publication is pending.

## Release contents

- **Structure → Parameter differences** compares saved settings by project, plate, object, part, filament slot or embedded preset, including 3MF projects without sliced G-code.
- The comparison shows effective values, their sources and part type changes. Object matching uses model resource definitions to follow objects through layout and name changes and the removal of other objects.

## Build and verify the reviewed artifact

Run from the repository root in PowerShell:

```powershell
New-Item -ItemType Directory -Force test-results,node-cache | Out-Null
$env:TEMP=(Resolve-Path test-results).Path
$env:TMP=$env:TEMP
$env:npm_config_cache=(Resolve-Path node-cache).Path
npm run package -- --out test-results/3mf-gcode-preview-0.7.4.vsix
npm run --silent check:package -- test-results/3mf-gcode-preview-0.7.4.vsix | Set-Content test-results/0.7.4-package-check.json -Encoding utf8
```

The package checker verifies package, lockfile and VSIX versions, final build assets, bundled translations, changelog and excluded files. It prints the VSIX SHA-256. The local record is `test-results/0.7.4-package-check.json`.

The reviewed artifact contains 26 entries and 3,728,861 bytes. Its SHA-256 is `193f1eedac677a6034a4c7951631edd436366ac5d769c151b96eca718292ff8a`.

Install the reviewed artifact using **Extensions: Install from VSIX...** and select `test-results/3mf-gcode-preview-0.7.4.vsix`. Test results are recorded in [TESTING.md](TESTING.md).

## Publication

Before publication, confirm access to the `mm-lab` publisher and review the prepared source and artifact. After publication is explicitly authorized, commit, tag and push the reviewed source and publish the reviewed VSIX through Marketplace publisher management or `vsce publish --packagePath test-results/3mf-gcode-preview-0.7.4.vsix`. Use the reviewed package for publication.

Remote-SSH verification is pending for 0.7.4.
