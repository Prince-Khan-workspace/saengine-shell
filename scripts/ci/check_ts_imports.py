# SPDX-License-Identifier: AGPL-3.0-only
"""The import rule of the suite split (docs/app-split-plan.md) for the interface's TypeScript.

    python scripts/ci/check_ts_imports.py            # fail on an import that is not in the baseline
    python scripts/ci/check_ts_imports.py --update   # drop repaired imports from the baseline
    python scripts/ci/check_ts_imports.py --summary  # what is left, by program

The sister of check_imports.py. Every SAEngine file below ``workbench/src/vs`` belongs to the shared
interface or to one program, and the rest of the workbench (Code - OSS) counts as shared. Shared
code imports only shared code, with no exception: a program is built without the others, so such an
import would not compile there. A program imports shared code and itself (the app with every program
may import them all); ``ts-import-baseline.json``
lists the program-to-program imports that existed when the rule started, and can only get shorter.

Type-only and dynamic imports count too, and so do the tests.
"""

from __future__ import annotations

import argparse
import json
import posixpath
import re
import sys
from collections import Counter
from functools import cache
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SOURCE = REPO / "workbench" / "src" / "vs"
BASELINE = Path(__file__).with_name("ts-import-baseline.json")

SHARED = "shared"
#: The entry files, which list the programs of a build: they may import anything.
LISTS = "lists"

#: The single app with every program: Run All, the New Project wizard, the assistant. It may import
#: the programs, and none of them may import it.
APP = "app"


def _in(folder: str, owner: str, *names: str) -> dict[str, str]:
    return {f"workbench/contrib/saengine{folder}/{name}": owner for name in names}


#: Path prefix (below ``workbench/src/vs``) -> owner; the longest prefix wins. A test belongs to the
#: owner of the file it is named after ("contrib/x/test/browser/a.test.ts": "contrib/x/browser/a").
OWNERS = {
    "": SHARED,  # Code - OSS, platform/saengine and services/saengine*
    "workbench/workbench.common.main.ts": LISTS,
    "workbench/workbench.desktop.main.ts": LISTS,
    "workbench/saengine.programs.": LISTS,
    **{
        f"workbench/contrib/saengine{name}/": SHARED
        for name in ("Feedback", "Model", "Project", "Ribbon", "SaveStatus", "Update")
    },
    # Pages of single programs that live among the shared project screens.
    **_in("Project", APP, "browser/actions.", "browser/newBuilding"),
    **_in("Project", APP, "electron-browser/newBuilding"),
    **_in("Project", "drawings", "browser/drawing", "browser/exports.", "browser/exportsEditor."),
    **_in("Project", "drawings", "browser/media/drawings.", "browser/media/exportsEditor."),
    **_in("Project", "drawings", "browser/u3Panels."),
    **_in("Project", "bim", "browser/importReport", "browser/media/importReport."),
    **_in("Project", "bim", "browser/revitLink.contribution.", "browser/structuralImport"),
    # The ribbon tools and windows of no single program.
    **_in("Ribbon", APP, "browser/ribbonCatalogGroups.", "browser/u6eDataPanels."),
    **_in("Ribbon", APP, "browser/verificationPanel."),
    **_in("Ai", APP, ""),
    **_in("Automation", APP, ""),
    **_in("Automation", SHARED, "common/", "electron-browser/automationActions."),
    **_in("Automation", SHARED, "electron-browser/automationBackend."),
    # One editor with a tab for each program's tool, and what it asks the engine.
    **_in("Office", SHARED, ""),
    **_in("Office", "bim", "browser/bimStudies."),
    **_in("Soil", "soil", ""),
    # Four programs' editors, and the forms for the project's JSON files that several open.
    **_in("Library", "libraries", ""),
    **_in("Library", SHARED, "browser/jsonDocumentEditor.", "browser/schemaForm."),
    **_in("Library", SHARED, "browser/libraryEditorInput.", "browser/libraryEditors."),
    **_in("Library", SHARED, "browser/media/libraryEditor.", "browser/codePacksModel."),
    **_in("Library", SHARED, "browser/hazardLookup.", "common/"),
    **_in("Library", "codes", "browser/codePacks", "browser/codeValuesModel.", "browser/codes"),
    **_in("Library", "codes", "browser/media/codePacks.", "browser/settings"),
    **_in("Library", "codes", "electron-browser/packages."),
    **_in("Library", "floorplan", "browser/grids", "browser/structureEditor."),
    **_in("Library", "bim", "browser/bim", "browser/buildingEditor.", "browser/ifcDataPanels."),
    **_in("Library", "bim", "electron-browser/bimBackend."),
    **_in("Cad", "floorplan", ""),
    **_in("Structure", "floorplan", ""),
    # One editor for the coordination and the four services; each program registers its own.
    **_in("Mep", SHARED, ""),
    **_in("Mep", "coordination", "browser/coordination.", "browser/coordinationRibbon"),
    **_in("Mep", "coordination", "browser/mepDataPanels.contribution."),
    **_in("Mep", "coordination", "electron-browser/mepBackend."),
    **{
        f"workbench/contrib/saengineMep/{name}": program
        for program in ("plumbing", "hvac", "electrical", "fire")
        for name in (
            f"browser/{program}.",
            f"browser/{program}DataPanels.",
            f"browser/{program}Ribbon",
            f"electron-browser/{program}Backend.",
        )
    },
    **_in("Mep", "hvac", "browser/energyDataPanels.", "browser/environmentDataPanels."),
    **_in("Fem", "fem", ""),
    **_in("Fem", APP, "browser/runAllTitleBar.", "electron-browser/runAll"),
    # The charts, and the 3D view (in the trees of the programs that have packages/fem-viewer).
    **_in("Fem", SHARED, "browser/femChart.", "browser/femChartData.", "browser/media/femChart."),
    **_in("Fem", SHARED, "browser/viewerModule.", "browser/viewerTools."),
    **_in("Fem", SHARED, "browser/media/viewerTools."),
    **_in("Substructure", "substructure", ""),
    **_in("Boq", "boq", ""),
    **_in("Report", "drawings", ""),
    **_in("Report", SHARED, "browser/reportBuild."),
}

_IMPORT = re.compile(
    r"""^[ \t]*(?:import|export)\b(?:[^;'"]*?\bfrom\s*|\s*)['"](?P<static>[^'"]+)['"]"""
    r"""|\bimport\(\s*(?:/\*.*?\*/\s*)?['"](?P<dynamic>[^'"]+)['"]\s*\)""",
    re.MULTILINE,
)


class UnknownFolder(ValueError):
    """A SAEngine folder that no entry of OWNERS covers."""


@cache
def owner(path: str) -> str:
    """The program (or ``shared``/``lists``) that a file (a path below src/vs) belongs to."""
    path = path.replace("/test/", "/", 1)
    best = max((prefix for prefix in OWNERS if path.startswith(prefix)), key=len)
    if not best and path.startswith("workbench/contrib/saengine"):
        raise UnknownFolder(path)
    return OWNERS[best]


def imports_of(path: str, text: str) -> set[str]:
    """The files that a file imports by relative path, as paths below src/vs."""
    found = set()
    for match in _IMPORT.finditer(text):
        name = match["static"] or match["dynamic"]
        if name.startswith("."):
            target = posixpath.normpath(posixpath.join(posixpath.dirname(path), name))
            found.add(re.sub(r"\.js$", ".ts", target))
    return found


def wrong_way(source: Path = SOURCE) -> set[str]:
    """Every import that breaks the rule, as "source -> target"."""
    found = set()
    for file in source.rglob("*.ts"):
        text = file.read_text(encoding="utf-8")
        path = file.relative_to(source).as_posix()
        if "saengine" not in text and "saengine" not in path:
            continue
        here = owner(path)
        if here in (LISTS, APP):
            continue
        for target in imports_of(path, text):
            if owner(target) not in (SHARED, here):
                found.add(f"{path} -> {target}")
    return found


def from_shared(edges: set[str]) -> set[str]:
    return {edge for edge in edges if owner(edge.split(" -> ")[0]) == SHARED}


def summary(edges: set[str]) -> str:
    count = Counter(tuple(owner(end) for end in edge.split(" -> ")) for edge in edges)
    lines = [f"{a:>13} -> {b:<13} {n:4}" for (a, b), n in count.most_common()]
    return "\n".join([*lines, f"{len(edges)} wrong-way imports"])


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--update", action="store_true", help="drop repaired imports")
    parser.add_argument("--accept-new", action="store_true", help="also list new ones (moves only)")
    parser.add_argument("--summary", action="store_true", help="what is left, by program")
    args = parser.parse_args(argv)

    try:
        current = wrong_way()
    except UnknownFolder as error:
        print(f"{error} belongs to no program: add its folder to OWNERS in {Path(__file__).name}.")
        return 1
    shared = from_shared(current)
    current -= shared
    listed = set(json.loads(BASELINE.read_text(encoding="utf-8"))) if BASELINE.exists() else set()
    if args.update or args.accept_new:
        listed = current if args.accept_new else current & listed
        BASELINE.write_text(json.dumps(sorted(listed), indent=1) + "\n", encoding="utf-8")
    new, repaired = current - listed, listed - current
    if args.summary:
        print(summary(current | shared))
    if shared:
        print("Shared interface code imports a program (docs/app-split-plan.md, section 6):")
        print("\n".join(f"  {edge}" for edge in sorted(shared)))
    if new:
        print("New imports from one program into another (docs/app-split-plan.md, section 6):")
        print("\n".join(f"  {edge}" for edge in sorted(new)))
    if shared or new:
        print("Move the shared part into the shared interface, or call the program's command.")
    if repaired:
        print("Repaired, still in the baseline (run scripts/ci/check_ts_imports.py --update):")
        print("\n".join(f"  {edge}" for edge in sorted(repaired)))
    if shared or new or repaired:
        return 1
    print(
        f"Import rule kept; no shared file imports a program, {len(current)} old "
        "program-to-program imports left."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
