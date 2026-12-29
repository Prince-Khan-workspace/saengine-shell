# SPDX-License-Identifier: AGPL-3.0-only
"""Tests of the interface's import rule (scripts/ci/check_ts_imports.py).

python -m pytest -q scripts/ci/tests
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "check_ts_imports.py"
spec = importlib.util.spec_from_file_location("check_ts_imports", SCRIPT)
rule = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rule)

CONTRIB = "workbench/contrib/"


@pytest.fixture
def source(tmp_path, monkeypatch):
    """An empty source folder, and a baseline of its own."""
    monkeypatch.setattr(rule, "BASELINE", tmp_path / "baseline.json")
    monkeypatch.setattr(rule.wrong_way, "__defaults__", (tmp_path / "vs",))
    return tmp_path / "vs"


def write(source: Path, name: str, text: str) -> None:
    path = source / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_owner_takes_the_longest_prefix_and_a_test_follows_its_file():
    project = CONTRIB + "saengineProject/"
    assert rule.owner(project + "browser/projectParts.ts") == "shared"
    assert rule.owner(project + "browser/newBuildingModel.ts") == "app"
    assert rule.owner(project + "test/browser/newBuildingModel.test.ts") == "app"
    assert rule.owner(project + "browser/exportsEditorInput.ts") == "shared"
    assert rule.owner(project + "browser/actions.contribution.ts") == "app"
    ribbon = CONTRIB + "saengineRibbon/browser/"
    assert rule.owner(ribbon + "u6eDataPanels.contribution.ts") == "app"
    assert rule.owner(ribbon + "ribbonActions.contribution.ts") == "shared"
    mep = CONTRIB + "saengineMep/"
    assert rule.owner(mep + "browser/mepEditor.ts") == "shared"
    assert rule.owner(mep + "browser/fire.contribution.ts") == "fire"
    assert rule.owner(mep + "test/browser/fireDocument.test.ts") == "shared"
    assert rule.owner("workbench/saengine.programs.desktop.ts") == "lists"
    assert rule.owner("base/common/uri.ts") == "shared"
    with pytest.raises(rule.UnknownFolder):
        rule.owner(CONTRIB + "saengineNew/browser/a.ts")


def test_finds_every_form_of_import(source):
    soil = "../../saengineSoil/browser/"
    write(
        source,
        CONTRIB + "saengineFem/browser/a.ts",
        f"import '{soil}media/a.css';\n"
        f"import type {{ B }} from '{soil}b.js';\n"
        f"import {{\n\tC,\n\tD,\n}} from '{soil}c.js';\n"
        f"export {{ E }} from '{soil}e.js';\n"
        f"const f = await import('{soil}f.js');\n"
        "import { G } from './g.js';\nimport { H } from '../../saengineProject/browser/h.js';\n",
    )
    targets = {edge.rsplit("/", 1)[1] for edge in rule.wrong_way()}
    assert targets == {"a.css", "b.ts", "c.ts", "e.ts", "f.ts"}


def test_shared_code_never_imports_a_program(source, capsys):
    write(
        source,
        CONTRIB + "saengineRibbon/browser/a.ts",
        "import { X } from '../../saengineSoil/browser/x.js';\n",
    )
    assert rule.main(["--accept-new"]) == 1  # not even through the baseline
    assert "Shared interface code imports a program" in capsys.readouterr().out
    assert json.loads(rule.BASELINE.read_text(encoding="utf-8")) == []


def test_baseline_can_only_get_shorter(source):
    name = CONTRIB + "saengineFem/browser/a.ts"
    write(source, name, "import { X } from '../../saengineSoil/browser/x.js';\n")
    assert rule.main([]) == 1
    assert rule.main(["--accept-new"]) == 0
    assert rule.main([]) == 0
    write(source, name, "export const saengine = 1;\n")
    assert rule.main([]) == 1  # repaired, still listed
    assert rule.main(["--update"]) == 0
    assert rule.main([]) == 0


def test_the_app_with_every_program_may_import_them(source):
    name = CONTRIB + "saengineAi/browser/a.ts"
    write(source, name, "import { X } from '../../saengineSoil/browser/x.js';\n")
    assert rule.wrong_way() == set()


def test_the_entry_lists_may_import_every_program(source):
    write(
        source,
        "workbench/saengine.programs.common.ts",
        "import './contrib/saengineSoil/browser/a.js';\n",
    )
    assert rule.wrong_way() == set()


def test_the_workbench_keeps_the_rule():
    assert rule.wrong_way(rule.SOURCE) == set()
