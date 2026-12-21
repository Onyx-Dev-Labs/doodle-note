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
