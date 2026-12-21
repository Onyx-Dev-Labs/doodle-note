# DoodleNote 1.0.2 for Mac

The release fixes clipped opening words in Bark. The website entry stays marked Unreleased until publication. This source change leaves the updater feeds and Windows distribution unchanged.

## What to check

- Start dictation with captions off. The pill shows three dots while starting. The rising chime and waveform indicate the first microphone buffer, even if the speech model is still loading. Cancel before capture and confirm a late chime never plays.
- With Only my voice enabled, start speaking immediately at the chime. Try a short phrase, a longer sentence, a noisy opening and a second speaker. The filter can reconsider a rejected opening for about 2.5 seconds. Stopping prompts an immediate final decision.
- Repeat with Only my voice off and verify that the opening words still arrive. Check paste into the focused field and confirm a cancelled dictation inserts nothing.

![Bark waiting for the microphone above the active waveform](assets/bark-1.0.2-startup.png)

## Development verification

A synthetic enrolled voice with noise over the first 1.125 seconds lost 840 ms of speech on 1.0.1. With the same audio the patched engine dropped 0 ms and recovered the opening phrase. Both engines silenced the separate test speaker. The local Dev build also passed a user dictation test. These checks precede signed candidate verification.

Run the standalone speaker filter tests in addition to the Swift package suite.

```sh
swiftc -parse-as-library engine/Sources/engine/VoiceGate.swift engine/tests/VoiceGateTests.swift -o /tmp/doodle-voice-gate-tests
/tmp/doodle-voice-gate-tests
```

## Publication

Follow [the macOS release checklist](../RELEASING.md) and [receipt-bound publisher](mac-publisher.md). Record the approved source commit, candidate, artifact hashes, native smoke tests and live feed checks with the publication change.

## Published candidate

- [Source PR #300](https://github.com/Onyx-Dev-Labs/doodle-note/pull/300) was approved and merged. The reviewed candidate commit `29489e60786eaa301aea4f240b26538e0c42aea7` and squash merge `54562748cfeafefb8fde10405ec2f0079684e580` have identical Git trees.
- [Mac signing run 50890306328](https://github.com/Onyx-Dev-Labs/doodle-note/actions/runs/50890306328) produced artifact `17476269179`. Apple accepted the app and disk image. Signature, stapling, Gatekeeper, ZIP/DMG equality and manifest checks passed on the runner and locally on macOS 27.2.1 ARM64.
- The retained package passed audio import and merge checks, failure preservation, native module loading, worker and MCP smoke tests. The signed engine preserved the noisy opening and suppressed the other test speaker. The bundle and receipt hashes were unchanged after testing.
- [GitHub Release v1.0.2](https://github.com/Onyx-Dev-Labs/doodle-note/releases/tag/v1.0.2) carries the retained artifacts. The publisher verified the full ZIP and DMG from Blob and the public update routes. It saved rollback evidence before updating the Blob manifest. This change copies its staged manifest byte for byte. Windows feeds are unchanged.

| File | SHA-256 |
| --- | --- |
| DoodleNote-1.0.2-arm64-mac.zip | `2ac455acd4e659d051ecaac0a8f196c0b3e38f44093e8c08442e2852fad25096` |
| DoodleNote-1.0.2-arm64.dmg | `c3e5a4c39c6ba0e39e0f2bc3ebf88c6eb212b14ae6c2877206da0c2046c2cf4c` |
| latest-mac.yml | `628996f0c1fbede8bf76c3a41731e318b392d1fe8b61332b955cb707f04c8058` |

After deployment, check the public updater, changelog and download route. These checks do not establish a successful in-app update and relaunch from 1.0.1.
