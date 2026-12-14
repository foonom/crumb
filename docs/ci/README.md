# CI workflow recipes

GitHub Actions only reads workflows from `.github/workflows/`, but the automation
token used by this checkout cannot create or update files under that directory
(the GitHub App is missing the `workflows` permission). Pushing a workflow change
is rejected before it reaches `main`.

The ready-to-run workflow files therefore live in this directory:

| Recipe | Install as |
|---|---|
| `ci.yml` | `.github/workflows/ci.yml` |
| `e2e.yml` | `.github/workflows/e2e.yml` |
| `spike-android.yml` | `.github/workflows/spike-android.yml` |
| `spike-desktop.yml` | `.github/workflows/spike-desktop.yml` |

To enable CI, copy a recipe into `.github/workflows/` and commit it with an
account or token that has `workflows` permission (or paste it through the GitHub
web editor). Keep the installed workflow byte-for-byte identical to the recipe
here; review changes in one place, then copy.

The recipes assume the repository root is the pnpm workspace and use the
`packageManager` field in `package.json` for the pnpm version.
