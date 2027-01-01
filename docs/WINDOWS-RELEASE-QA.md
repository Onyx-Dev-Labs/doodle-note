# Windows release acceptance

The current delivery target is a Windows x64 beta. A working short transcript
does not establish production readiness. Keep ONY-231 open until the installed
candidate has passed the physical checks below.

## Automated recording smoke

Use `pnpm --filter desktop package:win:ci` for an unpacked test app under
`release-qa`. Playwright requires the inspector on that build. The production
installer uses the separate `package:win` configuration and output directory.
Only the production configuration is eligible for distribution.

Both QA and production builds rely on the system Microsoft Visual C++ x64
runtime for on-device notes. Keep [Microsoft’s runtime](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist)
out of the package. Test recording and transcription with the runtime absent.

Run recorder regressions with the packaged Electron runtime.

```sh
node apps/desktop/scripts/test-electron-runtime.cjs apps/desktop/release-qa/win-unpacked/DoodleNote.exe
```

The runtime checks include interrupted WAV recovery, recording write failures,
temporary audio cleanup, model retry and capture drain. The single-instance
smoke below also sends synthetic audio through the packaged audio worklet.

Set `DOODLE_LONG_AUDIO_TEST=1` before running the runtime checks to include
a three-hour synthetic stereo WAV. Allow 660 MiB of free temporary space.
The test checks both channels through the last sample and reports peak memory
growth for reading and splitting PCM. Measure recognition, playback and total
app memory separately during a real meeting.

For end-to-end capture, install Playwright 1.62.1 separately and set
`DOODLE_PLAYWRIGHT_MODULE` to its module directory if it is not resolvable.
Prepare a synthetic speech WAV and a model cache containing the live Zipformer
and final Whisper models. Use only synthetic or explicitly approved fixtures.

```sh
node apps/desktop/scripts/smoke-windows-refinement.cjs <packaged-exe> <models-directory> <synthetic.wav> <expected-phrase>
```

The script creates an isolated temporary profile, injects synthetic microphone
audio, verifies live captions, saved audio, refinement, replacement and session
persistence, and terminates only its own application process tree. The source
profile and the user's installed app are not modified. The expected phrase is
a flow check. Score the entire final transcript separately for accuracy.

Repeat with `--interruptions` to end the synthetic microphone track and send
Electron suspend and resume events. The test requires two successful recoveries
and a plausible saved duration. It does not put the computer to sleep.
For development checks, build the desktop app, pass the Electron executable
as the first argument and append `--development`. Record that result separately
from packaged and installed acceptance.

### Extended Windows recording

The Windows CI job runs the three-hour PCM test and a short, interrupted live
meeting with synthetic speech. A manual CI run accepts `windows_minutes` of
120 or 240 for a real-time recording with transcription and refinement.
Keep the computer awake and allow time for the final transcription pass.
The QA process logs combined Electron working sets once a minute. These can
include shared pages more than once. Check for sustained growth and record
finalization time. Retain only synthetic test evidence.

To repeat locally with Windows PowerShell, use an isolated writable folder
for the model cache. The first run downloads and verifies both speech models.
Use an existing synthetic WAV if speech synthesis is unavailable.

```powershell
$exe = "apps/desktop/release-qa/win-unpacked/DoodleNote.exe"
$fixture = Join-Path $env:TEMP "doodle-qa-speech.wav"
$models = Join-Path $env:TEMP "doodle-qa-models"
./apps/desktop/scripts/new-windows-speech-fixture.ps1 -Destination $fixture
node apps/desktop/scripts/smoke-windows-refinement.cjs $exe $models $fixture "team meeting" --prepare-models --interruptions --minutes=120
```

The long test loops speech. It checks caption activity near the end, WAV
length, recovery events, successful finalization and persisted transcript
content. It does not test a physical audio endpoint or an installed upgrade.

### Check local notes on Windows

After activating Fast in a QA profile, run the source-level smoke test with
the path to that profile's models folder. The test checks the existing model
against the catalog and uses only synthetic inputs. It never downloads weights
or opens the meeting library.

```powershell
pnpm --filter @repo/ai exec tsx scripts/local-notes-smoke.ts "C:\path\to\qa-profile\models"
```

Record model load time separately from each generation. Review the output
even if the assertions pass. The confirmation number 749 carries no assignment.
Priya commits to sending Mia the revised budget by Friday. The Tuesday call
is a suggestion, the shipping estimate has no owner, and the contract sender
declines to send it. Reject invented agreements or assignments in prose as
well as checklists. Repeat the 749 case in the installed app using General,
reopen the meeting and compare generated notes, rough notes and transcript.

## Signed install and upgrade checks

Run **Windows signed install QA** on `main` after signing. Supply the numeric
GitHub Actions run IDs for two successful **Windows signed candidate** builds
from `main`. Use the current desktop version as `candidate_run` and a strictly
older version as `baseline_run`. Both artifacts must still be available.
The signing workflow retains them for seven days.

Each job starts on a separate GitHub-hosted Windows runner. Do not run the
installer harness on a personal computer. It uses the runner's default profile
and performs an actual per-user installation.

- **clean** installs the candidate, checks the signed app and the version shown
  in Settings, and confirms that the same version triggers no download.
- **upgrade** installs the baseline and points that copy's updater at a
  loopback beta feed. It cancels the first download, retries, compares the
  cached installer with the signed candidate, and clicks **Restart to update**.
  Require a new process reporting the target version, a valid installed app
  signature and restoration of the normal feed URL.

The jobs use the existing publisher and signing profile checks. They never
publish a feed. They exercise a full download and skip onboarding. Keep
separate evidence for first-run setup without the Visual C++ runtime,
physical devices, live calls and real sleep and wake.

## Physical acceptance

- Install the candidate on a clean Windows x64 machine without the Visual C++
  runtime. Verify the installation contains no bundled runtime DLLs or
  redistributable installer. In the [notes setup prompt](qa/assets/windows-runtime-setup.png),
  confirm that **Check again** reports
  the missing runtime and no notes model download starts. Skip setup and
  verify that a meeting still records, transcribes and saves.
- In **Settings → Notes model**, select **Download from Microsoft**. Confirm
  the system browser opens Microsoft's x64 download and DoodleNote never
  starts the installer. Run the Microsoft-signed installer manually, restart
  Windows if requested, then choose **Check again**. Confirm the model
  controls appear, activate a model and generate notes from the saved meeting.
  Relaunch and verify the selected model persists without another prompt.
- Repeat with the runtime already installed. Verify normal setup, previously
  downloaded models and explicitly configured providers remain usable.
- Test both a built-in microphone and a USB/Bluetooth headset on supported
  Windows devices. Record exact OS, CPU, app version and microphone model.
- Say “The final confirmation number is seven four nine,” then immediately
  click Stop. Do not speak the testing instruction. Confirm the final transcript
  contains “final confirmation number” and the complete number.
- Record varied names, dates, numbers, pauses, accents and speaking speeds.
  Compare saved audio with both provisional and final transcripts. Record word
  substitutions, omissions and additions; do not accept a model based on one
  successful sentence.
- On Teams, Zoom and Google Meet, use a test call with approved synthetic or
  consenting participants. Record the app or browser version and selected
  input and output devices. Compare local speech and remote playback with
  the saved channels. Check that headset reconnection keeps those roles.
- Capture microphone only, system audio only, and both together. Verify labels,
  chronology, playback seeking and final words. Start a recording immediately
  after app launch to exercise startup recovery.
- Test a 30–60 minute meeting, Stop/Resume, several recording parts, microphone
  switching, sleep/wake, and disconnect/reconnect. Confirm no lost or duplicated
  speech, runaway memory, or indefinitely pending finalization.
- Unplug a selected headset while recording both channels. Verify the system
  channel continues in sync, no other microphone opens, and reconnecting the
  headset restores capture. Repeat while manually choosing another microphone.
  Leave it unplugged for the full retry period and confirm a warning appears
  and the audio captured so far is saved. Stop during recovery and confirm
  reconnecting the device does not restart capture.
- While recording, close the window, choose Keep recording and restore it.
  Check that audio continued while minimized. Repeat with Cancel and with
  Stop, save and quit. Reopen and verify the last words and recording duration.
  Try Restart to update from Settings and the notification during recording
  and finalization. Confirm the download stays available until saving ends.
- Using an isolated test profile and synthetic audio, interrupt a merge and
  reopen. Check that all checkpoint audio is recovered once. Simulate a
  storage failure on a test volume and verify a visible warning, usable live
  text, and no automatic quit after a failed save. With Save meeting audio
  off, force-close and verify temporary audio is removed at the next launch.
- Verify fresh-profile model setup, interrupted download and retry, offline use
  after setup, and closing the app during refinement. Preserve usable live text
  and saved audio when refinement fails.
- Reopen the app and confirm transcript persistence, re-transcription, notes,
  export and configured sync. Keep personal recordings out of issues and logs.
- Upgrade an existing beta through Settings: discovery, download, progress,
  cancellation, retry, explicit Restart to update and the resulting version.
  Interrupt the network during a download: after 90 seconds without new bytes,
  Settings should show a short error and offer Retry update.

## Production gate

### Installer follow-up in 0.4.23

The two-launch regression reproduced two independent app/updater owners in
0.4.22. Windows now claims one instance per profile and routes another launch
to the existing app. The regression script is
`apps/desktop/scripts/test-single-instance.cjs <packaged-exe>` and uses the same
external Playwright module setting as the capture smoke above.

The updater now displays an installing state, dismisses its ready notification
when installation starts, and permits another attempt when the handoff reports
an error. Local `updates.log` in the app profile records lifecycle events,
process IDs and version numbers, with rotation at 512 KiB. It does not record
transcripts, audio, URLs, error messages or credentials.

These changes do not yet establish the cause of the reported NSIS Retry/Cancel
dialog. Verify the actual installed upgrade and retain the exact dialog text
plus update lifecycle log if it recurs. The 0.4.22-to-0.4.23 upgrade still runs
the 0.4.22 updater; the new handoff behavior applies to subsequent updates.

Outstanding production acceptance: code signing, first-attempt installed
upgrades, varied physical microphones/system audio, long meetings, device
interruptions, and fresh-machine model setup. Notes-generation speed is a
follow-up unless generation fails or prevents normal app use.

Record candidate commit, installer hash, observed checks, skipped environments
and remaining failures. Require a valid Windows Authenticode signature before
production publication through `release:win`. An unsigned beta is suitable for
authorized testing only; do not promote it by replacing `latest.yml`.

The initial repaired capture/refinement smoke still misrecognized one synthetic
access-code digit with Whisper tiny.en. The flow is verified; the representative
accuracy acceptance remains open and may require a stronger local model.
