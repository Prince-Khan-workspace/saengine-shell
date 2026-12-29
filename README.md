# SAEngine Shell

The shared desktop interface that the Hub and the 14 programs build with. It gives them the Code-OSS shell, ribbon, common editor frames, project services, viewers, theme, and the build and installer scripts. Each program compiles in its own copy with only its own screens.

> **Status: first export, 0.1.0.** This repository holds the shared interface of the suite: the Code-OSS workbench without the programs' screens, the 3D view loaders, the viewers and the build scripts; the history of its files comes from [saengine](https://github.com/Prince-Khan-workspace/saengine), at commit `006aa37f5d56`. Exported files are edited there and arrive here with the next export; this repository's own files are described in [AGENTS.md](AGENTS.md).

## What the code already does

These exist in the single app today.

- Draws a ribbon that shows tabs and buttons for the active editor, from a catalogue of tabs, groups and buttons. ([ribbonRegistry.ts](https://github.com/Prince-Khan-workspace/saengine/blob/beta/workbench/src/vs/workbench/contrib/saengineRibbon/browser/ribbonRegistry.ts))
- Shows a ribbon tool's inputs, results, tables and notes in one common panel, and can fill inputs from the selected member. ([engineDataPanelEditor.ts](https://github.com/Prince-Khan-workspace/saengine/blob/beta/workbench/src/vs/workbench/contrib/saengineProject/browser/engineDataPanelEditor.ts))
- Knows the open project and its part folders, and restores a protected folder or main file that is deleted. ([saengineProjectService.ts](https://github.com/Prince-Khan-workspace/saengine/blob/beta/workbench/src/vs/workbench/services/saengineProject/browser/saengineProjectService.ts))
- Shares one selected member, storey, grid line, object type or MEP item between the plan, 3D views, tables, explorer and properties. ([modelSelection.ts](https://github.com/Prince-Khan-workspace/saengine/blob/beta/workbench/src/vs/workbench/services/saengineProject/common/modelSelection.ts))
- Lets several engineers edit one part file at the same time through a Yjs relay that one of them hosts on the office network. ([coEditingRelay.ts](https://github.com/Prince-Khan-workspace/saengine/blob/beta/workbench/src/vs/platform/saengine/node/coEditingRelay.ts))
- Draws analysis models and results in 3D, with section cuts, measuring and hiding of elements. ([index.ts](https://github.com/Prince-Khan-workspace/saengine/blob/beta/packages/fem-viewer/src/index.ts))
- Shows Saved, Unsaved changes, Saving or Save failed in the status bar, and saves automatically by default. ([saveStatus.contribution.ts](https://github.com/Prince-Khan-workspace/saengine/blob/beta/workbench/src/vs/workbench/contrib/saengineSaveStatus/browser/saveStatus.contribution.ts))
- Builds the Windows installer with a bundled Python, and can include EnergyPlus, LibreCAD and LibreDWG as optional components. ([build-installer.ps1](https://github.com/Prince-Khan-workspace/saengine/blob/beta/scripts/build-installer.ps1))

## Project files

**Edits or publishes**

- No project part of its own: editors save the part of the program they belong to
- For developers: the shell source, viewer packages, and the build and installer scripts the programs use

**Reads, never edits**

| What | From |
| --- | --- |
| JSON Schemas, defaults and guardrail limits, generated for the editors | [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core) |
| The descriptions of ribbon tools: id, title, part and input fields | [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core) |
| Planned: project files, revisions and change notices, through the project store | [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core) |

## The work, in order

1. Move the helpers that several screens share into common shell code. Other screen folders import from the Soil folder on 36 lines (26 of them in the MEP screens; mostly a number formatter and an SVG helper), from the Library folder on 31 (schema form, JSON document editor), and from the FEM folder on 9 (viewer loader, analysis runner).
2. Remove the imports from the project, ribbon and model folders into program folders, and add an import check for TypeScript like the Python one.
3. Define how a program registers its editors, ribbon tabs and Python engine with the shell.
4. Divide the ribbon catalogue and its generated file by program.
5. Add the project store client and carry selection and "Open in ..." between programs through it.
6. Turn the build, installer and CI scripts into ones that take a program's name, icon, version and Python packages.
7. Release a first version and build the Hub and Soil with it, then measure their size, memory and start time.

## Done when

- [ ] The shell builds and starts with an empty test program and no engineering screens.
- [ ] No shell folder imports a program's folder.
- [ ] The same scripts build an installer for the Hub and one for Soil, and both can be installed side by side.
- [ ] A selection made in one program reaches another program that has the same project open.

## What has to be untangled first

11 imports in the shared interface code reach into a program today.

| With | Imports | Repair |
| --- | ---: | --- |
| saengineLibrary | 7 | All seven are in saengineProject: six in the New Project wizard and archive flows, which move to the Hub, and one in the backend file. Move the package template, code pack list and hazard lookup interfaces they use into common code. |
| saengineCad | 2 | Both lines are in one ribbon test; move those tests to Floor Plan. |
| saengineSoil | 1 | The New Project wizard uses the soil location and plot check commands; it moves to the Hub, and the shared request types move to common code. |
| saengineFem | 1 | The project backend file uses the analysis runner; move the part that finds and starts Python into the shell and leave the analysis runner in FEM. |

<details>
<summary>Code that moves in</summary>

| Path in the single app | What |
| --- | --- |
| [`workbench`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench) | The Code-OSS fork with its theme and Bangla language pack; the screens of one program move to that program |
| [`workbench/src/vs/platform/saengine`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/platform/saengine) | Co-editing, package download, local AI tool server and process services; the service that runs the analysis goes to FEM |
| [`workbench/src/vs/workbench/services/saengineProject`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/services/saengineProject) | Project, selection, part status, display unit and job services |
| [`workbench/src/vs/workbench/contrib/saengineRibbon`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineRibbon) | The ribbon and its catalogue |
| [`workbench/src/vs/workbench/contrib/saengineProject`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineProject) | The common editor frame, tool panels, theme and tables; the start page, overview and project flows go to the Hub, the exports page and drawing previews to Drawings, and the model import and the link to an external BIM add-in to 3D BIM |
| [`workbench/src/vs/workbench/contrib/saengineModel`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineModel) | Model explorer and properties views |
| [`workbench/src/vs/workbench/contrib/saengineSaveStatus`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineSaveStatus) | Save status |
| [`workbench/src/vs/workbench/contrib/saengineFeedback`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineFeedback) | The bug report and feedback form and the opt-in diagnostics, which every program needs |
| [`workbench/src/vs/workbench/contrib/saengineUpdate`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineUpdate) | The update check and component states, which each program needs for its own releases; the Hub adds the page for the whole suite |
| [`workbench/src/vs/workbench/contrib/saengineLibrary/browser`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineLibrary/browser) | Only the document form that several editors share: jsonDocumentEditor.ts, schemaForm.ts and libraryEditorInput.ts |
| [`workbench/src/vs/workbench/contrib/saengineFem/browser`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineFem/browser) | Only the viewer loader, viewer tools and chart drawing: viewerModule.ts, viewerTools.ts and femChart.ts |
| [`workbench/src/vs/workbench/contrib/saengineMep/browser`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineMep/browser) | Only the plan, form, results and reading parts that the MEP editors share: mepPlan.ts, planSvg.ts, mepForm.ts, mepResults.ts and mepRead.ts |
| [`workbench/src/vs/workbench/contrib/saengineSoil`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/workbench/src/vs/workbench/contrib/saengineSoil) | Only the drawing, number field and map helpers that other editors import |
| [`packages/fem-viewer`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/packages/fem-viewer) | The 3D viewer for building and analysis models |
| [`scripts/build-installer.ps1`](https://github.com/Prince-Khan-workspace/saengine/blob/beta/scripts/build-installer.ps1) | The installer build |
| [`scripts/installer`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/scripts/installer) | The parts the installer build uses: bundled Python, optional components, notices and smoke tests |
| [`scripts/ribbon`](https://github.com/Prince-Khan-workspace/saengine/tree/beta/scripts/ribbon) | The ribbon catalogue generator; each program keeps its own tabs |

</details>

## Not here

- Project file models, units and code packs: in [SAEngine Core](https://github.com/Prince-Khan-workspace/saengine-core)
- Start page, New Project wizard and project overview: in [SAEngine Hub](https://github.com/Prince-Khan-workspace/saengine-hub)
- Borehole editor and site map: in [SAEngine Soil](https://github.com/Prince-Khan-workspace/saengine-soil)
- Floor plan editor and the 2D CAD editor package (packages/cad-editor): in [SAEngine Floor Plan](https://github.com/Prince-Khan-workspace/saengine-floorplan)
- The viewer included with exported web models (packages/web-viewer): in [SAEngine Drawings](https://github.com/Prince-Khan-workspace/saengine-drawings)
- Analysis and result screens, which use the 3D viewer package: in [SAEngine FEM](https://github.com/Prince-Khan-workspace/saengine-fem)

## The suite

| | |
| --- | --- |
| Shared | [Core](https://github.com/Prince-Khan-workspace/saengine-core) · **Shell** |
| Hub | [Hub](https://github.com/Prince-Khan-workspace/saengine-hub) |
| Setup | [Soil](https://github.com/Prince-Khan-workspace/saengine-soil) · [Codes](https://github.com/Prince-Khan-workspace/saengine-codes) · [Libraries](https://github.com/Prince-Khan-workspace/saengine-libraries) |
| Modeling | [Floor Plan](https://github.com/Prince-Khan-workspace/saengine-floorplan) · [3D BIM](https://github.com/Prince-Khan-workspace/saengine-bim) |
| MEP | [Plumbing](https://github.com/Prince-Khan-workspace/saengine-plumbing) · [HVAC](https://github.com/Prince-Khan-workspace/saengine-hvac) · [Electrical](https://github.com/Prince-Khan-workspace/saengine-electrical) · [Fire](https://github.com/Prince-Khan-workspace/saengine-fire) · [Coordination](https://github.com/Prince-Khan-workspace/saengine-coordination) |
| Analysis | [FEM](https://github.com/Prince-Khan-workspace/saengine-fem) · [Substructure](https://github.com/Prince-Khan-workspace/saengine-substructure) |
| Deliverables | [BOQ](https://github.com/Prince-Khan-workspace/saengine-boq) · [Drawings](https://github.com/Prince-Khan-workspace/saengine-drawings) |

The programs install and run separately. They work on the same project folder.

## Licence

AGPL-3.0. See [LICENSE](LICENSE).
