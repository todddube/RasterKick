# Releasing RasterKick

## Versioning

[Semantic Versioning](https://semver.org), one version for the whole repo, set in `packages/extension/package.json` (`version`). While the extension is a preview, use `0.MINOR.PATCH`: bump MINOR for new features or anything breaking, PATCH for fixes. Tags are `v<version>` (for example `v0.1.0`). The Marketplace needs a plain `MAJOR.MINOR.PATCH`, so don't use `-beta` suffixes in the version: publish previews with `--pre-release` instead (odd minor = pre-release is the usual convention).

## Cut a release

1. Make sure `main` is green: `npm run check`, `npm run test:live` and `npm run test:e2e`.
2. Set the version in `packages/extension/package.json` and rename `## 0.0.1 (unreleased)` in `packages/extension/CHANGELOG.md` to the version and date.
3. Commit, then tag and push: `git tag v0.1.0 && git push origin main v0.1.0`.
4. The **Release** workflow (`.github/workflows/release.yml`) builds `rasterkick.vsix`, checks the tag matches the version, creates a GitHub release with the `.vsix` attached, and publishes to the Marketplace and Open VSX if their tokens are set.

## One-time Marketplace setup

1. Create the publisher **`retrodub`** at <https://marketplace.visualstudio.com/manage> (it must match `publisher` in `package.json`).
2. Create an Azure DevOps personal access token (organization: all accessible; scope **Marketplace → Manage**) and add it as the repository secret `VSCE_PAT`.
3. Optional, for VSCodium and others: create a token at <https://open-vsx.org> and add it as `OVSX_PAT`.
4. Before the first publish: check the README renders (images use `raw.githubusercontent.com` URLs), the icon is 128×128+ PNG, and `npx vsce ls` in `packages/extension` lists only what you mean to ship.

Publishing is skipped when its secret is not set, so a tag always gives you a GitHub release with the `.vsix`.

## Install what you built

`npm run package`, then `code --install-extension dist/rasterkick.vsix --force` and reload the window.
