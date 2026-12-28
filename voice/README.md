# Apollo's voice (Raspberry Pi)

Speaks Apollo's replies on the speaker in Reg's room. Its own service and user, separate from the relay.

Set up: `cd ~/noesis && git pull && bash voice/setup.sh`. Then:

```
apollo chat            type to Apollo, it answers out loud
apollo ask "..."       one question
apollo say "..."       speak a line
apollo tones           hear each tone (about 1,300 characters of allowance)
apollo stop            stop talking
apollo volume 40       or +10 / -10
apollo output          where the sound goes: "controller" (or another USB sound device), "bluetooth"
apollo mic             record 6 seconds from the plugged-in mic and play it back
apollo status
```

- **Voice:** Azure (`voice` in `/var/lib/apollo-voice/config.json`), speaking sentence by sentence as Claude writes. If Azure refuses, is offline, or the monthly cutoff in Stats > Apollo voice is reached, Kokoro on the Pi takes over.
- **Tone:** wording and punctuation do most of it (`src/core/voicePrompt.ts`). Apollo can also start a sentence with a tag such as `[cheerful]`; it becomes an Azure speaking style if the voice has it, and is taken out of the saved chat. The style markup counts towards the allowance (about 60 to 90 characters).
- **Instant commands** (no Claude): stop, volume, timers, the time. Everything else goes to Apollo, which can use `voice_control`.
- **Two private lines**, 127.0.0.1 only, sharing `VOICE_TOKEN`: the service asks the relay on 4517 (`relay/voice.mts`), and Apollo controls the speaker on 4518.
- **Logs:** `journalctl -u apollo-voice -f`
