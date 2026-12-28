# Apollo's voice (Raspberry Pi)

Speaks Apollo's replies on the speaker in Reg's room. Its own service and user, separate from the relay.

Set up: `cd ~/noesis && git pull && bash voice/setup.sh`. Then:

```
apollo chat            type to Apollo, it answers out loud
apollo ask "..."       one question
apollo say "..."       speak a line
apollo stop            stop talking
apollo volume 40       or +10 / -10
apollo status
```

- **Voice:** Azure (`voice` in `/var/lib/apollo-voice/config.json`), speaking sentence by sentence as Claude writes. If Azure refuses, is offline, or the monthly cutoff in Stats > Apollo voice is reached, Kokoro on the Pi takes over.
- **Instant commands** (no Claude): stop, volume, timers, the time. Everything else goes to Apollo, which can use `voice_control`.
- **Two private lines**, 127.0.0.1 only, sharing `VOICE_TOKEN`: the service asks the relay on 4517 (`relay/voice.mts`), and Apollo controls the speaker on 4518.
- **Logs:** `journalctl -u apollo-voice -f`
