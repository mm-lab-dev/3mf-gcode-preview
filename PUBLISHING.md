# 0.6.5 release checklist

Source repository: https://github.com/mm-lab-dev/3mf-gcode-preview

`npm run package` builds a VSIX for local review. Its `vscode:prepublish` hook builds the extension before packaging; it does not publish to the Marketplace.

Version 0.6.5 was prepared on 2026-12-02. Local package: `test-results/3mf-gcode-preview-0.6.5.vsix` (22 files, 3,428,943 bytes). Package, lockfile and VSIX manifest versions match; bundled code and translations match the repository, and sample/test files are excluded. README content matches after the packaging tool rewrites relative links to repository URLs. See [the verification record](TESTING.md) for test results. Marketplace publication is pending.

VSIX SHA-256: `4a8f8b690202fbd06b03304320a871c2ab54a45c2a73d6e0619a7dbe0fa51811`.

Release changes: keep footer details on one line to stabilize the preview and playback controls; add a compact information-icon Details button and a scrollable popover with full text, live playback updates and keyboard access. The proposed selected-layer panel redesign is deferred and is not included.

Local installation: run **Extensions: Install from VSIX...** in VS Code and select the prepared file.

## Before publishing

1. Confirm that the Marketplace publisher account can publish under the `mm-lab` ID in `package.json`.
2. Verify that `resources/icon.png` appears in the Marketplace listing, and prepare representative screenshots made with files that may be shown publicly.
3. Check representative sliced 3MF files, large plates, and a real Remote-SSH session on supported installations.
4. Review README, SUPPORT, the MIT license, third-party notices, and the packaged VSIX file list.
5. Confirm that local `.gcode.3mf` samples are absent from the VSIX.
6. After publication is explicitly authorized, commit and push the prepared source, then publish with `npm run publish` or upload the reviewed VSIX through Marketplace publisher management.
