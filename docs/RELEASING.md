# Releasing DoodleNote

This guide records the current release process. It is a
maintainer checklist, not proof that any particular release has completed.
Publishing a release, uploading artifacts, changing a production updater feed,
or making any other production mutation requires explicit authorization for
that release.

Canonical public release history lives in [GitHub Releases](https://github.com/Onyx-Dev-Labs/doodle-note/releases)
and the [DoodleNote changelog](https://www.doodlenote.ai/changelog). Git history
preserves earlier internal release-candidate notes.

## Release states

These states are separate gates:

- **Preparing:** Version, changelog, and source changes are being assembled and
  have not completed review.
- **Reviewed:** The proposed source and release scope have completed the required
  review and relevant checks. Reviewed does not mean merged or released.
- **Merged:** The reviewed source is on `main`. Merging does not create or
  publish an installer.
- **Packaged:** Platform artifacts were produced from the intended commit.
  Packaging alone does not prove signing, notarization, upload, or publication.
- **Signed:** The packaged artifact has a valid platform signature. A successful
  build is not signature evidence.
- **Notarized:** Apple accepted the macOS artifact and the distributed app and
  disk image have valid stapled tickets. This state does not apply to Windows.
- **Uploaded:** Versioned artifacts and any updater manifest reached their
  intended storage destination. Uploading is a production mutation but does not
  by itself create a GitHub Release or prove that public routes resolve them.
- **Published:** The authorized public release entry and downloads are visible.
  Publication does not prove that installed clients can discover the update.
- **Updater-visible:** The public updater manifest reports `<VERSION>` and its
  referenced artifact is reachable. The website installer route and updater
  feed are related but distinct checks.
- **Installed:** A clean or existing installation reports `<VERSION>` after the
  installer or in-app restart finishes.
- **Manually verified:** The installed build has passed the release-specific
  smoke test on supported hardware. CI, packaging, and installation are not
  substitutes for this check.

## Shared preparation and verification

Use the exact release commit throughout the checklist. Do not rebuild from a
different commit without restarting artifact verification.

```sh
pnpm install --frozen-lockfile
pnpm --filter desktop typecheck
pnpm --filter desktop test
pnpm --filter doodle-note-mcp test
pnpm --filter @repo/ai test
pnpm --filter @repo/db test
pnpm --filter web typecheck
pnpm --filter web test
pnpm --filter web auth-smoke
pnpm --filter web build
pnpm lint
pnpm audit --audit-level=low
```

On a Mac with a supported Xcode and Swift environment, also run:

```sh
pnpm engine:build
pnpm whisper:build
```

The normal push and pull-request checks are defined in
`.github/workflows/ci.yml`. They run the shared checks and build and smoke-test
the Windows package. `.github/workflows/codeql.yml` and
`.github/workflows/ios.yml` are separate security and iOS gates.

## macOS

The macOS package targets Apple Silicon and includes the Swift engine. The
packaging command is defined by the desktop package:

```sh
pnpm engine:build
pnpm --filter desktop package
```

The Mac package command builds the pinned Whisper CLI before bundling. It requires
CMake and an Apple Silicon compiler. This build embeds Metal shaders and the
license notice; it does not download a speech model. See [WHISPER.md](WHISPER.md).

`apps/desktop/electron-builder.yml` configures the Developer ID identity,
hardened runtime, ZIP and DMG targets, and notarization. Local packaging can
skip notarization when the Apple credentials are absent, so the command exiting
successfully is not evidence that a distributable build is signed and
notarized.

The manually dispatched **Mac release candidate** workflow in
`.github/workflows/mac-release.yml` runs on an Apple Silicon `macos-15` runner.
It checks the required credentials before installing dependencies, builds the
Swift and Whisper engines and brand assets, and requires Developer ID signing.
It notarizes the app and signed DMG, staples the DMG, refreshes its manifest hash,
and verifies signatures, team, tickets, Gatekeeper, version, archive payloads,
and updater hashes. The ZIP, DMG, manifest, and source/hash receipt are retained
as GitHub Actions artifacts for 14 days. The workflow has read-only repository
permissions and does not publish a feed, create a release, or push a branch.

Follow [GitHub macOS runner setup](qa/github-mac-runner-setup.md) to provision
credentials without sending their values through chat. A successful candidate
run still needs native release QA and the publication gates below. Download
and retain the exact candidate artifacts before retention expires; use those
same bytes for publication after QA. Rebuilding produces a new candidate that
must be verified again.

Use [receipt-bound Mac publication](qa/mac-publisher.md) to promote the retained
candidate. Start with `publish-release.mjs --mac --source-sha <candidate SHA>
--release-dir <payload directory> --dry-run`. Authorized live execution without
`--dry-run` uploads/verifies immutable payloads only. Explicit `--activate
--rollback-dir <evidence directory>` gates Blob manifest activation and a unique
static-manifest proposal on payload verification. The returned `stagedManifest`
path is for manual review/replacement of the intended static manifest, then a
separate reviewed deployment. The publisher leaves the checkout's static feed
untouched. The candidate workflow does not require a Blob upload token.

The old `pnpm release` rebuild-and-publish shortcut is no longer supported: its
publisher invocation lacks the required receipt source SHA. Do not use it for
promotion. Local packaging must complete notarization, stapling and
`verify-mac-release.sh`, then follow the same receipt-bound process. See the
publication guide for CLI migration, recovery and the unchanged Windows path.

### macOS checklist

- [ ] Release version is `<VERSION>` in the intended source files.
- [ ] Website changelog entry for `<VERSION>` is reviewed.
- [ ] Shared verification and supported `pnpm engine:build` pass.
- [ ] Release commit is reviewed and merged according to repository rules.
- [ ] ZIP and DMG are packaged from the recorded commit.
- [ ] App and DMG signatures validate for the expected Developer ID.
- [ ] App and DMG notarization submissions are accepted.
- [ ] Stapled tickets and Gatekeeper assessment validate on the distributed
  artifacts.
- [ ] Explicit publication authorization is recorded.
- [ ] Versioned ZIP, DMG, and `latest-mac.yml` are uploaded.
- [ ] Authorized GitHub Release and website changelog are public.
- [ ] `/updates/latest-mac.yml` reports `<VERSION>` and every referenced
  artifact is reachable.
- [ ] `/download/mac` without a download grant redirects to the
  `/download?platform=mac` email form, and after submitting the form it
  resolves to the `<VERSION>` DMG.
- [ ] A clean install reports `<VERSION>` and launches normally.
- [ ] An existing supported install discovers, downloads, restarts into, and
  reports `<VERSION>`.
- [ ] Capture, local transcription, note generation, and the release-specific
  change are manually verified on supported Mac hardware.

## Windows

Build the Windows x64 NSIS package on Windows with its native dependencies:

```sh
pnpm --filter desktop package:win
```

CI uses `package:win:ci` for Playwright recording tests. The inspector-enabled
app stays under `release-qa` and is never uploaded. A separate hardened build
produces the NSIS installer under `release`. Only the packaging step on pushes
to main receives `WINDOWS_CSC_LINK` and `WINDOWS_CSC_KEY_PASSWORD` when
configured. Unsigned artifacts are for QA only.

For production, set `DOODLENOTE_VC_REDIST_DIR` to the licensed Visual Studio
`VC/Redist/MSVC/<version>/x64/Microsoft.VC*.CRT` directory before building.
On authorized GitHub runners, set the repository variable
`WINDOWS_BUNDLE_VC_RUNTIME=true` to select that directory automatically.
Confirm [Microsoft's redistribution terms](https://learn.microsoft.com/en-us/cpp/windows/redistributing-visual-cpp-files?view=msvc-170)
apply to the build. Never source DLLs from an installed application.
Packaging checks the architecture and Microsoft signature of each runtime DLL
before and after copying it beside DoodleNote.exe. Production publication
requires these files even when the build machine has a system-wide runtime.

### Azure Artifact Signing

The **Windows signed candidate** workflow is manually dispatched on `main`.
Review the operation and commit SHA before approving the environment request.
The default `preflight` only checks the GitHub OIDC login and Azure identity.
It requires no redistribution permission and cannot establish that signing works.
The separate `sign-and-upload` operation requires runtime authorization and
signs and verifies the installer and app. Neither operation updates the website
or updater feed. The repository is public. Anyone signed in with read access
can download the candidate artifact during its seven-day retention period.
Run only for a build authorized for that audience.

1. Protect the GitHub environment `windows-signing` with a required reviewer
   and a deployment branch rule allowing only `main` before granting access.
2. Use a dedicated, single-tenant Microsoft Entra app registration. Under
   **Certificates & secrets → Federated credentials → Add credential**, select
   [Other issuer](https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation-create-trust)
   to enter the repository's [immutable GitHub OIDC subject](https://docs.github.com/en/actions/reference/security/oidc)
   exactly. Use issuer `https://token.actions.githubusercontent.com`,
   audience `api://AzureADTokenExchange`, and subject
   `repo:Onyx-Dev-Labs@308448605/doodle-note@1289433368:environment:windows-signing`.
   A subject without the numeric IDs will fail. No client secret is needed.
3. Grant that application's service principal the
   [Artifact Signing Certificate Profile Signer role](https://learn.microsoft.com/en-us/azure/artifact-signing/tutorial-assign-roles)
   scoped to `doodlenote-windows` in the East US account
   `onyx-doodlenote-signing` in resource group `rg-doodlenote-signing`.
4. Set environment variables `AZURE_CLIENT_ID` (Application ID),
   `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` in GitHub. Configure the
   Desktop OAuth credential as environment secret `DOODLENOTE_GOOGLE_CLIENT_SECRET`
   and enable the licensed runtime option described above.

For an authorized Windows build with Azure CLI access to the same profile,
`pnpm --filter desktop package:win:azure` builds and verifies without uploading.
The account and publisher are in `apps/desktop/electron-builder.azure.yml`.
Microsoft [renews certificates daily](https://learn.microsoft.com/en-us/azure/artifact-signing/concept-certificate-management).
Install the x64 Windows SDK signing tools on the verification host. Both
the installer and app must pass `signtool verify /pa /all /v /tw` without
warnings. The verifier also checks Authenticode trust, timestamps, the Onyx
Dev Labs LLC publisher and the profile-specific extended key usage. Recreating
the profile requires a reviewed update to that identifier in
`windows-signature-policy.ps1`.

### Windows publication

The existing `release:win` command rebuilds using the conventional certificate
configuration. It does not promote a prebuilt Azure candidate.
For conventional signing, supply electron-builder credentials through the release
environment. Verify the installer and app on a Windows host with permission
to run the repository's PowerShell verification script. The publisher checks
the exact package version, installer name, size, both SHA-512 values, nonempty
blockmap and matching, timestamped Authenticode signing identities. It uploads the two
payloads before the feed. The Windows release command publishes externally.

```sh
pnpm --filter desktop release:win
```

The current public beta path is separate:

```sh
pnpm --filter desktop publish:win-beta
```

That script uploads versioned beta artifacts and `latest-beta.yml` without
changing the production `latest.yml` updater feed. Both Windows publication
commands mutate production storage and require explicit authorization.

### Windows checklist

- [ ] Release or beta version is `<VERSION>` in the intended source files.
- [ ] Website changelog entry for `<VERSION>` is reviewed.
- [ ] Shared verification passes.
- [ ] Windows CI packaging and packaged-native-module smoke checks pass.
- [ ] Release commit is reviewed and merged according to repository rules.
- [ ] NSIS installer, blockmap, and intended manifest are packaged from the
  recorded commit.
- [ ] Signing state is recorded accurately. Do not describe an unsigned beta as
  signed or production-ready.
- [ ] For production publication, Authenticode validation passes through
  `release:win`.
- [ ] Explicit publication authorization is recorded.
- [ ] Authorized artifacts and the intended manifest are uploaded.
- [ ] Authorized GitHub Release and website changelog are public when applicable.
- [ ] `/download/win` without a download grant redirects to the
  `/download?platform=win` email form, and after submitting the form it
  resolves to the intended beta installer.
- [ ] The production `/updates/latest.yml` changes only for an authorized signed
  production release.
- [ ] A clean Windows 10/11 x64 install reports `<VERSION>` and launches.
- [ ] Packaged transcription, local model loading, capture, note generation,
  update behavior, and the release-specific change are manually verified.

## Closeout

- [ ] Record the release commit and artifact checksums without recording secrets
  or personal filesystem paths.
- [ ] Confirm GitHub Releases and the website changelog agree on the public
  release history.
- [ ] Confirm package versions, public manifests, website download routes, and
  installed versions agree where they are intended to agree.
- [ ] Record passing, failing, skipped, and environment-blocked checks
  separately.
- [ ] Do not mark the release complete until publication, updater visibility,
  installation, and manual verification have each been observed.

### Google Calendar credential gate

Before an official desktop release, securely supply
`DOODLENOTE_GOOGLE_CLIENT_SECRET` for DoodleNote's existing **Desktop** OAuth
registration. The Mac workflow uses the identically named repository secret.
Local `pnpm --filter desktop package` and `release:win` check for it before
building. Generic `build` and CI `package:win` remain credential-free and do not
qualify as Google-enabled production packages. Do not reuse a previously built
bundle after changing the credential. Verify the packaged app's fresh Google
connect, calendar list, selected events, expiry refresh and quit/relaunch before
publication. Keep Microsoft connected for an isolation test: a Google failure
must preserve Google cached events, allow Microsoft to refresh, display the
Google error, and leave the last fully successful sync timestamp unchanged.

Credential values are injected into the main process, never committed. Installed
binaries can be inspected; this is not confidential-server secret storage.
Rotation and public OAuth verification remain maintainer operations, not end-user
setup. A source fix does not repair previously installed versions until a tested,
approved update is distributed.
