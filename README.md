# 3MF G-code Preview

Preview 3MF models and sliced G-code in VS Code. Explore the full toolpath, inspect individual layers, and follow the print sequence. The viewer is read-only and never changes the original file.

<img src="resources/readme/overview.png" width="480" alt="A 20 mm cup shown as a colored 3D toolpath, with layer controls and print times beside it">

*A sliced 20 mm cup with 200 layers. The preview shows the complete print, path types, layer range, and slicer time estimates in one view.*

## Explore a print

### Focus on the layers you need

Drag the two handles or enter layer numbers to show a range. Switch to **Single layer** when you want to inspect one slice, and use **Top view** to see its path layout.

Set **Zoom** with a whole-number percentage, the −/+ buttons, or the mouse wheel. Hold **Ctrl** while scrolling for faster zoom. View presets and opening another plate reset zoom to 100%.

<img src="resources/readme/layer-range.png" width="480" alt="The first 55 layers of the cup shown from above, with the upper layer set to 55">

### See individual paths

Switch between filament-style paths and center lines. Color paths by type, speed, or tool; use the legend to hide categories and show travel moves separately. Only path types, speed bands, and action markers present in the selected plate appear in their lists. The path-order slider and play button reveal how the selected layers are printed.

Display choices are shared across files and restored when you reopen the preview. Layer selection and playback position stay with the current preview. The 3D grid uses 10 mm squares.

Preview and comparison tabs keep their view in memory when you switch away. Returning to a tab preserves its state without automatically reloading the file.

An orange banner appears when a file changes or is deleted. In a comparison it identifies the affected side (A or B). Choose **Reload** to read the latest files while keeping your view and layer selection where possible. Close the banner with **×** to dismiss it until the next change.

<img src="resources/readme/single-layer.png" width="480" alt="Layer 55 shown as center lines colored by speed">

Another model shows how the two path displays handle a dense, detailed region:

<img src="resources/readme/toolpaths-filament.png" width="480" alt="Close-up of colored filament-style paths around a circular feature">

*Filament view shows the approximate width of each deposited path.*

The side panel shows heights and path dimensions for the selected layers; the footer shows details at the current playback position. Footer details stay on one line to keep the playback controls in place. Click **Details** to read or copy the full text in a scrollable popover. Estimated and default dimensions are labeled.

<img src="resources/readme/toolpaths-lines.png" width="240" alt="The same close-up displayed as colored center lines">

*The same area in Line view reveals the individual path routes.*

### Check what is in the file

For 3MF files, open **Structure** to browse the project, plates, objects, and parts. Select an item to view its available settings, and use the search field to find a parameter or value. The information shown depends on what the file contains.

Under **Filament**, select a slot by number and color to see its settings. **Embedded presets** lists process, printer, and filament presets stored in the 3MF.

The viewer also shows available print-time estimates and optional action markers. Click the marker or toolpath heading to expand or collapse its list.

<img src="resources/readme/structure.png" width="480" alt="Project tree and project-level settings from the sliced cup 3MF">

<img src="resources/readme/parameter-filter.png" width="480" alt="A part's parameter table filtered by keyword">

## Install and open

In VS Code, open the Extensions view, search for `3MF G-code Preview`, and install it from the Marketplace. Then open a `.gcode`, `.gcode.3mf` or `.3mf` file. If another editor opens it, choose **Reopen Editor With…** and select **3MF G-code Preview**.

You can also run **3MF G-code Preview: Open 3MF or G-code** from the Command Palette.

For a toolpath preview, the 3MF must contain sliced G-code. In Bambu Studio, **Export plate sliced file** creates this kind of file. A 3MF project without G-code can show its model geometry, but this extension cannot slice it.

You can also open text `.gcode` files exported by OrcaSlicer, PrusaSlicer, and UltiMaker Cura. Available path types depend on the slicer; unrecognized types appear as **Other**. Tool colors distinguish tools and do not reproduce the actual filament colors. Binary `.bgcode` and UltiMaker `.ufp` packages are not supported.

The interface follows the VS Code display language: Japanese for Japanese locales and English otherwise. Names stored in the 3MF stay as written in the file.

## Compare two files

Select two `.gcode` or `.3mf` files in Explorer, right-click and choose **3MF G-code Preview: Compare selected files**. Select a plate for each file when needed. The Command Palette command also accepts two files through a file picker.

Open **Structure → Parameter differences** to compare saved settings values side by side, including when either file lacks G-code. Select a scope in the tree to filter the table. The tree shows difference counts and expands to show objects and parts. For projects with multiple plates, select the structure plate to compare. Toolpath, G-code comment, and text comparisons require G-code in both files.

For inheritable object and part settings, the comparison shows effective values from the project and their sources. Value differences, including entries present on one side, are counted in green. Source-only differences are counted in blue. The table uses the same colors. Settings whose values cannot be resolved within the file are marked **Cannot compare**.

Comparison runs automatically when the files load or you change a plate or coordinate rounding. **Reload** rereads both original files and updates the comparison while retaining available plate selections and rounding. Inside **Structure**, **Structure / settings source** switches the metadata shown between A and B; it does not change the compared paths.

The comparison shows file-byte and selected-G-code hashes, executable command-text equality, settings differences, and an overlay: gray for common segments, red for A only, blue for B only, and orange for differing attributes or direction. Layers are synchronized by physical Z, not layer number. Click a path to open its read-only source, or use **Text diff** for the complete VS Code text comparison.

Comparison uses the normal preview's toolbar, vertical layer-range controls, single-layer mode, filament/line rendering, feature/speed/tool coloring, zoom and playback. Action and current-position markers are hidden throughout comparison, including A/B views. Comparison controls add **Overlay / A / B**, difference coloring and category filters. **Results / settings differences** contains strict equality, hashes and settings changes. Overlay playback visits A then remaining B segments within each physical Z; it is display order, not printer execution order. A/B views preserve each input's original path order and slicer time estimates.

**Conditions / direction** identifies matched endpoints with different speed, tool, width, height, feature, source-command E or direction. Turn it off to focus on path positions, or on to inspect printing conditions. Width and height differences can change bead geometry; small numerical differences are included. The category does not judge print quality. The comparison sidebar includes this explanation under **How to read differences**.

Coordinate rounding affects only the overlay, never the strict equality results. Paths are matched by segment endpoints; partial overlaps and differently split paths are not merged. Attribute matching includes speed, tool, width, height, type, direction and source-command E value; it does not simulate firmware or establish semantic equivalence of modal commands. Inputs remain unchanged.

## What to expect

The viewer draws a preview from the file's model and G-code. Filament-style paths approximate deposited material; they are not a measurement of the finished print. Print times come from the slicer's estimates. Action markers are derived from G-code and may differ from printer behavior. The viewer does not determine seam positions or simulate firmware-specific commands.

Ironing is shown schematically, and underlying fill may remain visible. The preview does not simulate how material spreads or deforms.

The input limit is 256 MiB per 3MF archive and 128 MiB per standalone G-code file. Each preview or comparison reads up to 128 MiB per extracted entry and 256 MiB total per archive. Unused mesh files do not count toward the G-code preview limit.

The extension does not send a job to a printer or start a print.

## Support

Report bugs or request features through the [GitHub issue tracker](https://github.com/mm-lab-dev/3mf-gcode-preview/issues). See [Support](SUPPORT.md) for what to include in a report.

This is an unofficial project and is not affiliated with or endorsed by Bambu Lab. Licensed under the [MIT License](LICENSE).
