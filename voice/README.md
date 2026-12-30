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
apollo ears on         listen for "Hey Apollo" (ears off to stop, ears on its own shows what it heard)
apollo alarm           hear the alarm sound (apollo alarm classic / bells / morning to change it)
apollo voices          hear the voices to choose from (`apollo voice 2` picks one)
apollo status
```

- **Voice:** Azure (`voice` in `/var/lib/apollo-voice/config.json`), speaking sentence by sentence as Claude writes. If Azure refuses, is offline, or the monthly cutoff in Stats > Apollo voice is reached, Kokoro on the Pi takes over.
- **Tone:** wording and punctuation do most of it (`src/core/voicePrompt.ts`). Apollo can also start a sentence with a tag such as `[cheerful]`; it becomes an Azure speaking style if the voice has it, and is taken out of the saved chat. The style markup counts towards the allowance (about 60 to 90 characters).
- **Quick answers:** while he's still talking, the ears tell Apollo to load his data (`/prepare`, `relay/ahead.mts`), and saving the question happens alongside Claude rather than before it.
- **Learning:** the `how_i_behave` tool saves how he wants Apollo to behave (`src/core/learned.ts`, shown in Stats > Apollo voice). A few minutes after a spoken chat, `relay/learn.mts` looks back at it for anything he corrected; it only counts his own words, and a habit can never switch off asking before risky things.
- **Alarms** ring in short bursts, getting louder, until he says stop (up to about 6 minutes). The gaps are there so "stop" can be heard, and the classic one goes quiet at once when someone speaks over it. Plain ones ("wake me up at half seven") are set on the Pi with no Claude, and spoken times are worked out in code (`clock`). "Snooze" gives nine more minutes.
- **HD voices** aren't listed in Azure's free allowance, so check Cost Management after switching to one.
- **Speaking up** (`relay/nudges.mts` decides, `voice/daily.py` says it): ten minutes before anything timed, tomorrow's tests and homework after five, rain, Liverpool goals, and reminders he asked for (`remind_me`). A reminder nobody answers is kept until he next speaks to Apollo. Nothing but reminders and goals between 10pm and 8am, or during a focus block. "Stop telling me things" turns it off.
- **Briefing and recap** (`src/core/routines.ts`): the briefing is offered when he stops a morning alarm, the recap once a night after 9:30.
- **Using the PC** (`relay/control/`, see `relay/README.md`): while Apollo is in control, plain "Apollo" wakes it, "Apollo, stop" is caught by the word spotter itself, and nothing else it hears counts as Reg, so sound from the PC can't steer it.
- **Good night** (`Bedtime` in `voice/daily.py`): asks about the usual alarm (worked out from the ones he sets) and putting the PC to sleep, in one question, with no Claude. **"I'm home"** wakes the PC, opens his things, and Apollo says what matters tonight.
- **Focus sessions** run on the Pi (`Focus` in `voice/daily.py`), and carry on after a restart.
- **Weather** is Open-Meteo and **goals** are ESPN's open scoreboard: neither needs a key.
- **Instant commands** (no Claude): stop, volume, timers, the time and date. Everything else goes to Apollo, which can use `voice_control`.
- **Ears** (`ears.py`, off until switched on): a small spotter listens for "Hey Apollo", and Parakeet (NVIDIA Open Model License) turns speech into text, both on the Pi. Sound is never saved or sent; only words said to Apollo go on to it. After each reply he has 30 seconds to answer without the name; "bye Apollo" ends that. The first `apollo ears on` fetches about 500 MB. Apollo's own voice is taken out of the mic (WebRTC echo cancelling) so it can be interrupted, and while it's talking just "Apollo" is enough.
- **Yes / allow** out loud settles the one PC command Apollo has just asked about (`settleCard` in `relay/voice.mts`, not the AI). Risky ones need the word "allow".
- **Two private lines**, 127.0.0.1 only, sharing `VOICE_TOKEN`: the service asks the relay on 4517 (`relay/voice.mts`), and Apollo controls the speaker on 4518.
- **Logs:** `journalctl -u apollo-voice -f`
