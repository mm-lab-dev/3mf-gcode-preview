# Changelog

## 0.7.4 — 2026-12-27

- Compare saved settings side by side from **Structure → Parameter differences**, including 3MF projects without sliced G-code.
- Browse differences by project, plate, object, part, filament slot or embedded preset. Search by key or value and filter the table to show differences.
- See effective settings and their sources, including values inherited by individual entries in a speed setting. Value changes and source changes have separate counts.
- Compare part types and keep matching objects paired through renames, layout changes and the removal of other objects. The table flags settings it cannot fully compare.

## 0.7.3 — 2026-12-25

- Browse individual filament settings and embedded presets in **Structure**. Hover over a settings heading to see its source file.

## 0.7.2 — 2026-12-24

- Show a dismissible notice when a preview or comparison file changes or is deleted. Reload only on request.
- Keep the current view, zoom, plate and layer selection when reloading where possible.

## 0.7.1 — 2026-12-24

- Fix preview and comparison failures caused by large, unused meshes in sliced 3MF files.
- Raise the 3MF file size limit from 128 MiB to 256 MiB.

## 0.7.0 — 2026-12-21

- Add two-file G-code and sliced 3MF comparison with highlighted path, settings and text differences.
- Preserve the preview when switching tabs without reloading files.
- Add Japanese and English labels and messages for comparison.

## 0.6.5 — 2026-12-02

- Keep playback details on a single line so long text does not resize the preview or move the playback controls.
- Add an information-icon Details button that opens the full text above the controls, with scrolling, keyboard access, and live updates during playback.

## 0.6.4 — 2026-11-26

- Make mouse panning follow the grabbed surface without inertia, including at high zoom.
- Translate corrupt 3MF and invalid UTF-8 G-code errors into Japanese.

## 0.6.3 — 2026-11-26

- Update dependencies.

## 0.6.2 — 2026-11-26

- Improve filament joins and reduce rendering load while keeping detail consistent during camera movement.
- Add whole-number zoom controls and make Ctrl+wheel zoom consistent across focus changes.

## 0.6.1 — 2026-11-18

- Shorten the README to focus on viewer controls, displayed information, and practical limitations.

## 0.6.0 — 2026-11-18

- Show path Z, layer pitch, deposited Z bounds, width, and bead height for the selected layers, plus dimensions and their specified, estimated, or default origins at the current playback position.
- Honor slicer width and height comments, preserve thin ironing sections at the same path Z, and improve dimensional estimates for missing tags, adaptive layers, and volumetric extrusion.
- Distinguish ironing display width and path spacing from the slicer's equivalent extrusion section. Estimate spacing from nearby paths, with the file setting as a fallback, and improve thin-pass shading without increasing physical thickness.
- Preserve section dimensions across width, height, and tool changes, and keep bead height vertical on sloped paths.
- Complete Japanese translations for input-size, binary G-code, and feature-name-limit errors, and verify the added dimension labels in English.

## 0.5.0 — 2026-11-16

- Make the action-marker and toolpath lists independently expandable, and save their open/closed states.
- Add a saved Current path position toggle so the white cursor can be hidden with the other markers.
- Show action markers across the selected layer range up to the current path position, preserving side-view inspection. Keep markers round and use a toolpath depth mask to hide only portions overlapped by foreground paths in other layers.
- Correct marker masking in angled views and improve depth precision for thin layers, including when zooming.
- Draw wipes as thin continuous yellow strokes along their actual motion paths instead of a sphere at every move.

## 0.4.0 — 2026-11-15

- Open standalone text G-code files alongside sliced 3MF files.
- Expand cross-slicer feature colors to distinguish overhang walls, support interfaces, floating vertical shells, ironing, prime towers, and gap infill.
- Show original slicer feature names in legend tooltips and path details; keep unknown names under Other.
- List only feature types, extrusion-speed bands, and action markers present in the selected plate. Keep visibility controls available across layer selection and playback, and preserve preferences across files.
- Provide Japanese and English labels for the added categories and use distinct gray shades for prime towers and Other paths.
- Update the extension description and README for G-code support.

## 0.3.0 — 2026-10-08

- Add a project-rooted structure tree with a parameter table for the selected project, plate, object, or part.
- Show settings and metadata from Bambu-style project, model, and slice configuration files and the main 3MF model, grouped by source.
- Filter the selected item's parameters by keyword and retain the search term when selecting another tree item. Keep shared object settings available from each plate while associating instance settings with their plate.
- Provide Japanese and English labels for the new view and update the README screenshot.

## 0.2.2 — 2026-10-05

- Save display preferences across files and synchronize changes between open previews. Layer range and playback position remain specific to each preview.
- Move the layer-range slider beside the settings panel and extend it to the height of the preview area.
- Keep the 3D grid spacing fixed at 10 mm, regardless of model size.
- Add screenshots showing layer selection, path rendering, and file structure to the README.

## 0.2.1 — 2026-10-03

- Rename the custom editor ID to `3mfGcodePreview.editor` and the open command ID to `3mfGcodePreview.open`.
- If you assigned `*.3mf` to the previous `layerViewer.3mf` ID or bound the previous `layerViewer.open` command, update your VS Code settings or keybindings to use the new IDs.

## 0.2.0 — 2026-10-03

Initial release.

- Preview sliced `.gcode.3mf` toolpaths and model-only `.3mf` files in a read-only VS Code editor.
- Inspect layer ranges, cumulative path playback, print-time estimates, action markers, and plate/object/part structure.
- Switch between filament-style and line rendering, with feature, speed, and tool colors and visibility controls.
- Use the viewer in Japanese or English according to the VS Code display language.
