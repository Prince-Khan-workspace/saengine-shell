# Working in SAEngine Shell

This repository is one program of the SAEngine suite. It holds the shared interface of the suite: the Code-OSS workbench without the programs' screens, the 3D view loaders, the viewers and the build scripts, with the
history of those files exported from
[saengine](https://github.com/Prince-Khan-workspace/saengine) (commit `006aa37f5d56a120795f4f6d94bb8f3870ed928e`) by
`scripts/split/export.py`.

## The branches

- **`source`** is the generated export: never edit it here. Changes to exported files are made in
  `saengine` and arrive here with the next export; the exported tree keeps that repository's
  layout.
- **`main`** merges `source` and adds this repository's own files: the README status, this file,
  CONTRIBUTING.md, `suite.lock.json` (the core and shell commits this program builds with) and
  the CI workflow.

## The rules

- A program imports the shared core and itself, never another program; the shared core imports no
  program (docs/app-split-plan.md, section 6, in `saengine`).
- A program writes only its own parts in a project, and the single values its
  `programs/shell/program.json` names under `mayEdit`; the store and engine refuse the rest.
- The project files and the package versions are pinned in `suite.lock.json`; a new version of
  core or shell is taken by changing the pin in a commit on `main`.

## Checks

```console
python scripts/ci/check_ts_imports.py
```

