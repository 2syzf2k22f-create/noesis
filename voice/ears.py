"""Apollo's ears on the Raspberry Pi: waits for "Hey Apollo", then turns what Reg says into text for Apollo.

Everything here runs on the Pi. Sound is never saved or sent anywhere: only the words said to Apollo (after "Hey Apollo",
or within 30 seconds of its last reply) go on to it. Off until switched on:  apollo ears on
"""
import collections, difflib, hashlib, importlib, os, queue, re, subprocess, sys, tarfile, threading, time, urllib.request
import numpy as np
from daily import NIGHT

HOME = os.environ.get("APOLLO_VOICE_HOME", "/var/lib/apollo-voice")
SR = 16000
STEP = SR // 10  # a tenth of a second at a time
REPLY_TIME = 30  # seconds he has to answer without saying "Hey Apollo" again
FILES = "https://github.com/k2-fsa/sherpa-onnx/releases/download"
MODELS = {
    "spotter": (f"{FILES}/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2", "f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a"),
    "words": (f"{FILES}/asr-models/sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming.tar.bz2", "b27b56caa981ab573c6768ba1fb54a00775b34634ac69d8950059f0b3f790eeb"),
    "vad.onnx": (f"{FILES}/asr-models/silero_vad.onnx", "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6"),
}
# "Hey Apollo" as the spotter spells it, plus how it's often misheard
SPELT = ["▁HE Y ▁A PO LL O", "▁HE Y ▁A ▁PO LL O", "▁HE Y ▁A PO LO", "▁HI ▁A PO LL O"]
STOPS = ["▁A PO LL O ▁ST O P", "▁A PO LO ▁ST O P", "▁A ▁PO LL O ▁ST O P", "▁A PO LL O ▁ST O P ▁ST O P"]  # the brake, while it's working his PC
NAMED = ["▁A PO LL O", "▁A PO LO", "▁A ▁PO LL O"]  # just "Apollo": only counts while it's talking or an alarm is going

HEY = r"(?:hey|hi|hay|ok|okay|here|hair|hear|yo|oi|say|had|hello)"
NAME = r"(?!apolog)(?:[ae]\W?poll?[oa]\w*|apoll?\w*|(?:a |the )?(?:poll?[oa]\w*|paul[ao]?|poll?er|poll?ar|pull\w*|pollen|follow))"
WAKE = re.compile(rf"^.*?\b{HEY}\b\W*{NAME}\b\W*|^\W*(?:\w+\W+){{0,3}}?[ae]\W?poll?o\b\W*", re.I | re.S)
SURE = re.compile(rf"^\W*(?:\w+\W+){{0,2}}?(?:hey|hi|hay|ok|okay)\W+[ae]\W?poll?o\b\W*|^\W*[ae]poll?o[,.!?]\W*", re.I)  # clear enough to count on its own
OVER = re.compile(r"\b[ae]\W?poll?o\b", re.I)  # its name, said over the top of Apollo talking: no "hey" needed
NEARLY = re.compile(r"\b(?:[ae]\W?pol\w*|pollo\w*|paul\w*|pollen)\b", re.I)  # good enough once the spotter has heard the name too
HUSH = re.compile(r"\b(?:stop|snooze|shut up|enough|i'?m (?:up|awake))\b", re.I)  # said over an alarm
BYE = re.compile(r"^(?:(?:ok|okay|alright|all right|right|well|cool|great|nice|thanks|thank you|cheers|no)\W+)*(?:(?:good ?bye|bye(?:\W*bye)?|see (?:you|ya)(?: later)?|good ?night|that s (?:all|it|everything)|that ll be all|nothing else)(?:\W+(?:for now|then|now|thanks|thank you|cheers|apollo|a? ?polo|apolo))*|(?:by|buy|bye|goodbye) (?:apollo|apolo|a polo|a pollo|pollo|paula))$"
                 r"|^(?!what|did|can|could|should|where|why|how)(?:\w+ ){0,4}(?:by|bye|buy|goodbye) (?:apollo|apolo|a pollen|a polo|a pollo|your pollen)$|\bi said (?:by|bye|buy|goodbye)\b")
MIC_OFF = re.compile(r"^(?:please |can you )?(?:stop listening|(?:turn|switch) (?:off )?(?:your|the) (?:mic|microphone|ears)(?: off)?|mute (?:yourself|your mic|the mic))(?: please| now)?$")
HOLD_ON = re.compile(r"^(?:(?:no|okay|ok|oh|sorry|apollo|yeah|um|uh|just|actually) )*(?:stop|stop (?:it|there|talking|that|now)|wait|wait (?:a )?(?:sec|second|minute|moment)|hang on(?: a (?:sec|second|minute))?|hold on(?: a (?:sec|second|minute))?|one (?:sec|second|minute)|shut up|be quiet|quiet|enough|that s enough|pause|let me (?:speak|talk|finish))(?: (?:stop|wait|please|now|apollo|mate|hang on|hold on))*$")  # said over it: stop, and that's all
NODDING = re.compile(r"^(?:(?:yeah|yah|yeh|ya|yea|aye|kay|k|okey|yep|yes|yup|ok|okay|right|cool|nice|sure|great|good|oh|ah|wow|mm|hm|hmm|mhm|uh|um|huh|ha|haha|lol|thanks|cheers|true|fair|alright|enough) ?){1,3}$")  # going along with it isn't interrupting
NUMBER = re.compile(r"^(?:\d+\w*|zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half|quarter|past|pm|am|percent|pounds?|p|degrees)$")
NAME_ONLY = re.compile(r"^(?:please |can you )?(?:only (?:stop|listen)\b.* (?:name|apollo)|(?:don t|do not|stop) (?:let(?:ting)? me (?:interrupt|talk over)|stop(?:ping)? when (?:i|someone) (?:talk|speak|interrupt)s?)\b.*)$")
TALK_OVER = re.compile(r"^(?:please |can you |you can )?(?:let me (?:interrupt|talk over)(?: you)?|(?:start )?stop(?:ping)? when i (?:talk|speak|interrupt)(?: over)?(?: you)?)(?: again)?$")
UNFINISHED = re.compile(r"(?:\b(?:and|but|or|so|to|the|a|an|my|at|for|from|with|of|in|on|because|if|um|uh|er|erm|like|about|is|are|was|can you|i want|i need|remind me|add|then)|,|\.\.\.|…|-)\W*$", re.I)
NOISE = re.compile(r"^(?:u+[hm]+|e+r+m*|a+h+|o+h+|m+(?:\W?h?m+)*|h+m+|huh)?$")


def plain(t):
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", t.lower().replace("’", "'"))).strip()


def chime(rate):
    """Two soft notes: "go on, I'm listening"."""
    out = []
    for hz, secs in ((660, 0.09), (990, 0.16)):
        t = np.arange(int(rate * secs)) / rate
        out.append(np.sin(2 * np.pi * hz * t) * np.minimum(1, t / 0.008) * np.exp(-t / (secs * 0.45)) * 0.35)
    return (np.concatenate(out) * 32767).astype("<i2").tobytes()


class Models:
    """The three listening models: fetched once, checked, then kept on the Pi."""
    def __init__(self, tell):
        self.tell, self.dir = tell, f"{HOME}/ears"
        self.ms = None  # how long the last bit of speech took to understand

    def fetch(self):
        os.makedirs(self.dir, exist_ok=True)
        for name, (url, want) in MODELS.items():
            done = f"{self.dir}/{name}.ok"
            if os.path.exists(done) and open(done).read() == want:
                continue
            part = f"{self.dir}/{name}.part"
            h = hashlib.sha256()
            with urllib.request.urlopen(url, timeout=30) as r, open(part, "wb") as f:
                size, got = int(r.headers.get("Content-Length") or 0), 0
                while b := r.read(1 << 20):
                    f.write(b)
                    h.update(b)
                    got += len(b)
                    self.tell(f"downloading {name}: {got >> 20} of {size >> 20} MB")
            if h.hexdigest() != want:
                os.remove(part)
                raise RuntimeError(f"{name} didn't download properly")
            if url.endswith(".tar.bz2"):
                self.tell(f"unpacking {name}")
                os.makedirs(f"{self.dir}/{name}", exist_ok=True)
                with tarfile.open(part) as t:
                    for m in t:
                        base = os.path.basename(m.name)
                        if m.isfile() and base.endswith((".onnx", ".weights", ".config", "tokens.txt")) and "test_wavs" not in m.name:
                            with t.extractfile(m) as src, open(f"{self.dir}/{name}/{base}", "wb") as dst:
                                while b := src.read(1 << 20):
                                    dst.write(b)
                os.remove(part)
            else:
                os.replace(part, f"{self.dir}/{name}")
            with open(done, "w") as f:
                f.write(want)

    def load(self):
        try:
            import sherpa_onnx as so
        except ImportError:
            self.tell("installing the listening software")
            subprocess.run([sys.executable, "-m", "pip", "install", "-q", "--disable-pip-version-check", "-r", os.path.join(os.path.dirname(os.path.abspath(__file__)), "requirements-ears.txt")], check=True, timeout=900)
            importlib.invalidate_caches()
            import sherpa_onnx as so
        self.fetch()
        self.tell("getting ready")
        d = self.dir
        with open(f"{d}/hey.txt", "w") as f:
            f.write("\n".join([f"{p} :2.5 #0.06 @HEY" for p in SPELT] + [f"{p} :3.0 #0.05 @NAME" for p in NAMED]))
        with open(f"{d}/stop.txt", "w") as f:
            f.write("\n".join(f"{p} :2.5 #0.08 @STOP" for p in STOPS))
        e = "-epoch-12-avg-2-chunk-16-left-64"
        spotter = lambda words, blanks: so.KeywordSpotter(tokens=f"{d}/spotter/tokens.txt", encoder=f"{d}/spotter/encoder{e}.int8.onnx", decoder=f"{d}/spotter/decoder{e}.onnx",
                                                  joiner=f"{d}/spotter/joiner{e}.int8.onnx", keywords_file=f"{d}/{words}.txt", num_threads=1, num_trailing_blanks=blanks)
        self.spotter, self.stopper = spotter("hey", 1), spotter("stop", 0)
        self.reader = so.OfflineRecognizer.from_transducer(encoder=f"{d}/words/encoder.int8.onnx", decoder=f"{d}/words/decoder.int8.onnx", joiner=f"{d}/words/joiner.int8.onnx",
                                                           tokens=f"{d}/words/tokens.txt", model_type="nemo_transducer", num_threads=min(3, os.cpu_count() or 1))
        c = so.VadModelConfig()
        c.silero_vad.model, c.silero_vad.threshold, c.silero_vad.min_silence_duration, c.silero_vad.min_speech_duration = f"{d}/vad.onnx", 0.5, 0.1, 0.1
        c.sample_rate = SR
        self.vad = so.VoiceActivityDetector(c, buffer_size_in_seconds=60)
        self.spot, self.stops = self.spotter.create_stream(), None

    def heard_stop(self, x):
        """ "Apollo, stop", caught as it's said instead of a second later. Only run while Apollo is working the PC."""
        if self.stops is None:
            self.stops = self.stopper.create_stream()
        self.stops.accept_waveform(SR, x)
        while self.stopper.is_ready(self.stops):
            self.stopper.decode_stream(self.stops)
            if self.stopper.get_result(self.stops):
                self.stopper.reset_stream(self.stops)
                return True
        return False

    def heard_hey(self, x):
        self.spot.accept_waveform(SR, x)
        hit = None
        while self.spotter.is_ready(self.spot):
            self.spotter.decode_stream(self.spot)
            got = self.spotter.get_result(self.spot)
            if got:
                self.spotter.reset_stream(self.spot)
                hit = "hey" if "HEY" in got else hit or "name"
        return hit

    def speech(self, x):
        self.vad.accept_waveform(x)
        while not self.vad.empty():
            self.vad.pop()
        return self.vad.is_speech_detected()

    def read(self, x):
        t = time.time()
        top = float(np.abs(x).max()) if len(x) else 0
        if top < 1e-4:
            return ""
        s = self.reader.create_stream()
        gap = np.zeros(int(SR * 0.3), dtype=np.float32)  # a moment of quiet either side: without it, one-word answers ("yeah") got lost
        s.accept_waveform(SR, np.concatenate([gap, x * min(0.5 / top, 20), gap]).astype(np.float32))
        self.reader.decode_stream(s)
        self.ms = round((time.time() - t) * 1000)
        return s.result.text.strip()


class Mic:
    """The USB mic, 48 kHz in, 16 kHz out."""
    def __init__(self, card, canceller, echo):
        self.canceller, self.echo = canceller, echo
        cmd = os.environ.get("APOLLO_MIC")
        cmd = cmd.split() if cmd else ["arecord", "-q", "-t", "raw", "-f", "S16_LE", "-r", "48000", "-c", "1", "-B", "500000", "-D", f"plughw:CARD={card},DEV=0"]
        self.p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        n = np.arange(-48, 49)
        fir = np.sinc(n * 2 * 7200 / 48000) * np.hamming(97)
        self.fir, self.tail = (fir / fir.sum()).astype(np.float32), np.zeros(96, dtype=np.float32)
        self.q = queue.Queue(maxsize=600)  # up to a minute behind while it's working something out
        threading.Thread(target=self.pull, daemon=True).start()

    def pull(self):
        while True:
            b = self.p.stdout.read(STEP * 3 * 2)
            if len(b) < STEP * 3 * 2:
                break
            a = np.concatenate([self.tail, np.frombuffer(b, dtype="<i2").astype(np.float32) / 32768])
            self.tail = a[-96:]
            try:
                x = np.convolve(a, self.fir, "valid")[::3].astype(np.float32)
                echo = self.echo()  # judged now, not when it gets looked at
                y = self.canceller.clean(x, time.time() - 0.1)
                # while it's talking, "echo" also says how much of the sound was left once its own voice was taken out: little if that's all there was, most of it if someone's talking over it
                self.q.put_nowait((y, max(0.001, float(np.sqrt(np.mean(y * y)) / (np.sqrt(np.mean(x * x)) + 1e-6))) if echo else 0))
            except queue.Full:
                pass
        self.q.put((None, False))

    def close(self):
        self.p.kill()
        self.p.wait()


class Canceller:
    """Takes Apollo's own voice out of what the mic hears, so "Hey Apollo" gets through while it's talking."""
    def __init__(self, played):
        self.played, self.apm = played, None
        try:
            from livekit import rtc
            self.rtc = rtc
            self.apm = rtc.AudioProcessingModule(echo_cancellation=True, noise_suppression=False, high_pass_filter=True, auto_gain_control=False)
        except Exception as e:  # it still works, it's just harder to interrupt
            print("ears: can't take out its own voice:", repr(e), flush=True)

    def playing(self, start):
        """A tenth of a second of what the speaker was given to play, from this moment on."""
        out, n = np.zeros(STEP * 3, dtype=np.float32), STEP * 3
        for at, s in list(self.played)[::-1]:
            i = int((at - start) * 48000)
            if i + len(s) <= -48000:
                break
            a, b = max(0, i), min(n, i + len(s))
            if a < b:
                out[a:b] = s[a - i:b - i]
        return out.reshape(-1, 3).mean(1)

    def clean(self, x, when):
        if not self.apm:
            return x
        frame = lambda a: self.rtc.AudioFrame(bytearray(np.clip(a, -32768, 32767).astype("<i2").tobytes()), SR, 1, SR // 100)
        ref, mic, out = self.playing(when + 0.15), x * 32768, []  # a little early: the canceller finds the real delay, but can't look ahead
        for i in range(0, STEP, SR // 100):
            self.apm.process_reverse_stream(frame(ref[i:i + SR // 100]))
            f = frame(mic[i:i + SR // 100])
            self.apm.set_stream_delay_ms(250)
            self.apm.process_stream(f)
            out.append(np.frombuffer(f.data, dtype="<i2").astype(np.float32) / 32768)
        return np.concatenate(out)


class Early:
    """Works out the words while still listening, so a pause and the thinking about it happen at the same time."""
    def __init__(self, read, sound):
        self.out, self.size = None, len(sound)
        x = np.concatenate(sound)

        def go():
            try:
                self.out = read(x)
            except Exception as e:
                self.out = e
        self.thread = threading.Thread(target=go, daemon=True)
        self.thread.start()

    def done(self, wait=False):
        if wait:
            self.thread.join()
        if isinstance(self.out, Exception):
            raise self.out
        return self.out is not None


class Ears:
    def __init__(self, st, voice, brain, cards, levels, clip, rate=48000):
        self.st, self.voice, self.brain, self.cards, self.levels = st, voice, brain, cards, levels
        self.state, self.problem = "off", None
        self.heard = collections.deque(maxlen=20)  # what it made of things, for `apollo ears`: in memory only
        self.wakes = self.doubted = 0
        self.models = None
        self.pausing = threading.Event()  # someone else needs the mic
        self.paused = threading.Event()
        self.kick = threading.Event()
        self.answering, self.reply_until, self.quiet_since = 0, 0, 0
        self.opened = 0  # when something last asked it to listen for an answer
        self.lately = ""  # what it was saying a moment ago: the echo of that can still be on its way
        self.cuts = 0  # times he's talked over it
        self.ding = clip(chime(rate))
        voice.on_listen = self.expect_reply
        threading.Thread(target=self.run, daemon=True).start()

    # ---- switches
    def switch(self, on):
        self.st.set(ears=bool(on))
        self.problem = None
        self.kick.set()

    def busy(self):
        return self.state not in ("off", "waiting for Hey Apollo") or self.answering > 0 or time.time() < self.reply_until

    def status(self):
        out = {"state": self.state, "woken": self.wakes, "false_alarms_ignored": self.doubted, "talked_over": self.cuts}
        if self.models and self.models.ms:
            out["last_understood_in_ms"] = self.models.ms
        return {**out, **({"problem": self.problem} if self.problem else {})}

    def borrow_mic(self, use):
        """Let the mic test have the mic for a moment."""
        self.pausing.set()
        self.kick.set()
        self.paused.wait(5)
        try:
            return use()
        finally:
            self.pausing.clear()

    def reply_time(self):
        # with music on, half a minute of listening would mean half a minute of quiet music (and lyrics can sound like him)
        music = getattr(self.voice.speaker, "music", None)
        return 6 if music and music.playing and not self.voice.said.rstrip().endswith("?") else REPLY_TIME

    def expect_reply(self):
        self.opened = time.time()
        self.reply_until = time.time() + self.reply_time()

    def his(self, got):
        """Heard while it's talking: is that Reg, or its own voice coming back? Its own words, even half misheard, look like what it's saying."""
        t, mine = plain(got), plain(self.lately + " " + self.voice.said).split()[-400:]
        if not t or NOISE.match(t) or NODDING.match(t):
            return False
        words = t.split()
        if HOLD_ON.match(t):
            return f" {t} " not in f" {' '.join(mine)} "
        if len([w for w in words if not NUMBER.match(w)]) < 2:
            return False
        match, near = difflib.SequenceMatcher(autojunk=False), 0
        match.set_seq2(t)  # how close is it to anything it's been saying, word for word or half misheard?
        for n in {max(1, len(words) - 1), len(words), len(words) + 1}:
            for k in range(max(1, len(mine) - n + 1)):
                match.set_seq1(" ".join(mine[k:k + n]))
                if match.real_quick_ratio() > near and match.quick_ratio() > near:
                    near = max(near, match.ratio())
        return near < 0.66

    # ---- the listening loop
    def run(self):
        tries = 0
        while True:
            self.paused.set()
            if self.pausing.is_set():
                time.sleep(0.1)
                continue
            if not self.st.get("ears"):
                self.state = "off"
                self.kick.wait(5)
                self.kick.clear()
                continue
            self.paused.clear()
            mic = None
            try:
                if not self.models:
                    m = Models(lambda s: setattr(self, "state", s))
                    m.load()
                    self.models = m
                test = os.environ.get("APOLLO_MIC")
                card = "test" if test else next((c["id"] for c in self.cards() if c["mic"]), None)
                if not card:
                    self.state, self.problem = "no mic", "I can't see a USB mic. Is the controller plugged in?"
                    self.paused.set()
                    self.kick.wait(3)
                    self.kick.clear()
                    continue
                if not test:
                    self.levels(card, 85, capture=True)
                mic = Mic(card, Canceller(self.voice.speaker.played), self.echo)
                self.problem, tries = None, 0
                self.listen(mic)
            except Exception as e:
                tries += 1
                self.problem = f"{type(e).__name__}: {e}"[:200]
                self.state = "trying again"
                print("ears:", self.problem, flush=True)
                self.paused.set()
                time.sleep(min(60, 5 * tries))
            finally:
                if mic:
                    mic.close()

    def echo(self):
        """Is the speaker making sound (or only just stopped)? Then what the mic hears is mostly Apollo itself."""
        now = time.time()
        if self.voice.talking:
            self.quiet_since = now
        return now - self.quiet_since < (0.9 if self.st.get("output", "bluetooth") == "bluetooth" else 0.35)

    def listen(self, mic):
        m = self.models
        ring = collections.deque(maxlen=25)  # the last 2.5 seconds
        run, run_checked, still = [], False, 9  # one stretch of someone talking, and how long it's been quiet (in steps)
        kept = collections.deque(maxlen=28)  # for the same steps as `run`, while it's talking: how much of the sound wasn't its own
        ducked = False  # an alarm that went quiet because someone spoke over it
        self.state = "waiting for Hey Apollo"
        while True:
            if self.pausing.is_set() or not self.st.get("ears"):
                return
            try:
                x, echo = mic.q.get(timeout=3)
            except queue.Empty:
                raise RuntimeError("the mic stopped sending sound") from None
            if x is None:
                raise RuntimeError("the mic was unplugged")
            ring.append(x)
            hey, talk = m.heard_hey(x), m.speech(x)
            live = mic.q.qsize() < 5
            now = time.time()
            window = not self.answering and now < self.reply_until
            self.state = "thinking" if self.answering and not self.voice.talking else "talking" if self.voice.talking else "listening for a reply" if window else "waiting for Hey Apollo"

            ringing = self.brain.timers.ringing
            working = self.brain.controlling  # it's using his PC: its name alone is enough, so he can stop it quickly
            halt = working and m.heard_stop(x)
            if hey and working and not halt:  # the word after its name comes first, in case that's "stop"
                for _ in range(9):
                    y, echo = mic.q.get(timeout=3)
                    if y is None:
                        raise RuntimeError("the mic was unplugged")
                    ring.append(y)
                    m.heard_hey(y), m.speech(y)
                    halt = m.heard_stop(y)
                    if halt:
                        break
            if not working:
                m.stops = None
            if halt:
                self.wakes += 1
                self.got("stop", False)
                ring.clear()
                run, run_checked, still = [], False, 9
                continue
            tunes = getattr(self.voice.speaker, "music", None)
            if hey == "name" and not (self.voice.talking or ringing or echo or working or (tunes and tunes.playing)):
                hey = None  # just being talked about
            if hey and not (self.voice.talking and "apollo" in self.voice.said.lower()):  # it isn't itself saying the name
                recent = np.concatenate(ring)[-int(2.2 * SR):]
                got = m.read(recent)
                # said over the top of it, a short name can be too buried to read: if the sound plainly isn't its own voice, the spotter's word will do
                late = [k for k in list(kept)[-9:] if k]
                sure = self.voice.talking and echo and len(late) >= 3 and sorted(late)[len(late) // 2] >= 0.7
                if sure or (NEARLY.search(got) if hey == "name" else WAKE.search(got)):
                    self.woken(mic, list(ring)[-19:])
                    ring.clear()
                    run, run_checked, still = [], False, 9
                    continue
                self.doubted += 1

            if echo and not ducked:  # it's talking: listen only for its name (its own voice has been taken out of x)
                run = run + [x] if run else list(ring)[-6:] if talk else []  # (with the half second before: a word starts before it's sure it's speech)
                if ringing and talk and len(run) >= 9 and self.voice.talking and self.brain.timers.duck():
                    ducked = True  # "stop" said over the beeps is hard to make out: they pause, and the rest is heard in the clear
                    continue
                still = 0 if talk else still + 1
                kept.append(echo if talk else None)
                if self.voice.said and self.voice.said != self.lately:
                    self.lately = self.voice.said
                # he can just talk over it. Not with music or the PC making sound: then it's his name for it that counts
                if self.voice.talking and live and not ringing and not working and not (tunes and tunes.playing) and self.st.get("talk_over") is not False \
                        and ((len(run) >= 13 and (len(run) - 13) % 5 == 0) or (still == 3 and len(run) >= 11)):
                    over = m.read(np.concatenate(run[-28:]))
                    mine = [k for k in list(kept)[-len(run):] if k][-10:]
                    clear = bool(mine) and sorted(mine)[len(mine) // 2] >= 0.6
                    if (SURE.search(over) and "apollo" not in self.voice.said.lower()) or (clear and OVER.search(over)):  # its name, as ever
                        self.woken(mic, run[-28:])
                        ring.clear()
                        run, run_checked, still = [], False, 9
                        continue
                    if clear and self.his(over) and self.voice.talking:
                        self.cuts += 1
                        self.heard.append({"at": time.strftime("%H:%M:%S"), "heard": over, "reply": True, "over": True})  # (so `apollo ears` can show why it stopped)
                        self.voice.interrupted = time.time()
                        self.voice.stop()
                        self.reply_until = time.time() + REPLY_TIME
                        self.utterance(mic, run[-28:], still, wake=False)
                        ring.clear()
                        run, run_checked, still = [], False, 9
                        continue
                if self.voice.talking and (len(run) >= 26 or (len(run) >= 12 and still >= 4)):
                    got = m.read(np.concatenate(run[-28:])) if live else ""
                    if ringing and HUSH.search(got):  # "stop" is enough for an alarm
                        self.got(HUSH.search(got)[0], True)
                        run = []
                    elif "apollo" not in self.voice.said.lower() and OVER.search(got):
                        self.woken(mic, run)
                        ring.clear()
                        run = []
                    run, run_checked, still = run[-10:] if still < 4 else [], False, 9
                elif not self.voice.talking:
                    run, run_checked, still = [], False, 9
                continue
            if talk:
                if not run:
                    run = list(ring)[-9:]  # the start of a word comes well before it's sure it's speech
                else:
                    run.append(x)
                still = 0
            elif run:
                run.append(x)
                still += 1
            if not run:
                continue
            if window or ducked:
                ducked = False
                self.utterance(mic, run, still, wake=False)
                ring.clear()
                run, run_checked, still = [], False, 9
                continue
            # not in a conversation: only look at how it starts, for a "Hey Apollo" the spotter missed
            if not run_checked and live and (still >= 4 or len(run) >= 28):
                run_checked = True
                if len(run) >= 8 and (OVER if working else SURE).search(m.read(np.concatenate(run[:30]))):
                    self.woken(mic, run)
                    ring.clear()
                    run, run_checked, still = [], False, 9
                    continue
            if len(run) > 30 and run_checked:
                run = run[:30] if still < 5 else []
            if still >= 5:
                run, run_checked = [], False

    def woken(self, mic, sound):
        self.wakes += 1
        if self.voice.talking:
            self.voice.interrupted = time.time()
            self.voice.stop()
        self.utterance(mic, sound, 0, wake=True)

    def utterance(self, mic, sound, still, wake):
        self.voice.hearing = True
        try:
            self.take(mic, sound, still, wake)
        finally:
            self.voice.hearing = False

    def take(self, mic, sound, still, wake):
        """Listen until he's finished, then pass it on."""
        m, self.state = self.models, "listening"
        threading.Thread(target=self.brain.prepare, daemon=True).start()
        hit, rang, text, waited = len(sound), False, None, 0
        early, spoke = None, False  # the words so far, being worked out; has he said more since that started?
        while True:
            if self.pausing.is_set() or not self.st.get("ears"):
                return
            x, _ = mic.q.get(timeout=3)
            if x is None:
                raise RuntimeError("the mic was unplugged")
            sound.append(x)
            m.heard_hey(x)
            if m.speech(x):
                still, text, spoke = 0, None, True
            else:
                still += 1
            if self.brain.controlling and m.heard_stop(x):
                return self.got("stop", False)  # no waiting for the end of the sentence
            full = len(sound) > 300
            if text is None and early is None and (still >= 2 or full):
                early, spoke = Early(m.read, sound), False
            if early and early.done(wait=full):
                raw, late, early = early.out, spoke, None
                if late and not full:
                    continue  # he carried on: that was only part of it
                if wake and not rang:
                    cut = WAKE.sub("", raw, count=1)
                    if cut == raw and len(sound) > hit + 6:  # the name got lost in the noise: take what came after it
                        cut = m.read(np.concatenate(sound[max(0, hit - 2):]))
                    elif cut == raw:
                        cut = ""
                    text = cut
                else:
                    text = SURE.sub("", raw, count=1)
                if NOISE.match(plain(text)):
                    text = ""
                    wake = wake or bool(SURE.search(raw))  # just the name: he's about to say something
            if text == "":
                if not wake:
                    return  # a cough or a hum, not a reply
                if not rang:
                    if still < 5:
                        continue  # only a short breath after its name
                    rang = True
                    self.voice.speak([self.ding])
                    sound = sound[-4:]  # what he wants starts now
                waited += 1
                if len(sound) > 10 and still > 10:
                    sound = sound[-5:]
                if waited > 80:  # 8 seconds and nothing asked
                    return
                continue
            if text is None:
                continue
            # half a second is enough after a clear ending; longer if he's probably still going
            if still >= (16 if UNFINISHED.search(text) else 5 if re.search(r"[.?!]\W*$", text) else 8) or len(sound) > 300:
                return self.got(text, not wake)

    def got(self, text, reply):
        t = plain(text)
        self.heard.append({"at": time.strftime("%H:%M:%S"), "heard": text, "reply": reply})
        if MIC_OFF.match(t):
            self.reply_until = 0
            self.voice.stop()
            self.voice.speak(["Okay, my mic's off. Turn it back on from Noesis when you want me."])
            self.switch(False)
            return
        if TALK_OVER.match(t) or NAME_ONLY.match(t):
            on = not NAME_ONLY.match(t)
            self.st.set(talk_over=on)
            self.voice.speak(["Okay, talk over me whenever you like." if on else "Okay, I'll only stop if you say my name."])
            return
        if time.time() - self.voice.interrupted < 6 and HOLD_ON.match(t):  # he only wanted it to stop: quiet, and listening
            self.reply_until = time.time() + REPLY_TIME
            return
        if NIGHT.match(t) and not self.brain.controlling:
            self.reply_until = 0
            threading.Thread(target=self.brain.bedtime, args=(text,), daemon=True).start()
            return
        if BYE.search(t):
            self.reply_until = 0
            threading.Thread(target=self.brain.goodbye, args=(text,), daemon=True).start()
            return
        self.answering += 1
        before, began = self.reply_until, time.time()
        self.reply_until = 0

        def go():
            out = {}
            try:
                out = self.brain.ask(text, reply=reply)
                while self.voice.pending:
                    time.sleep(0.05)
                more = [] if out.get("ignored") or out.get("asking") or self.brain.offers.open or self.brain.bed.open or self.brain.controlling or self.voice.hearing else self.brain.wrap_up(out.get("text"))
                if more:
                    self.voice.speak(more, wait=True)
            except Exception as e:
                print("ears: couldn't pass that on:", repr(e), flush=True)
            finally:
                self.answering -= 1
                if not self.answering and self.opened < began:  # (a question that came up meanwhile has already opened its own time to answer: "say allow if you want me to press it")
                    # talk that wasn't meant for Apollo doesn't buy another 30 seconds
                    # and while it's working the PC, sound from the PC mustn't count as him: he says "Apollo" first
                    self.reply_until = before if out.get("ignored") else 0 if self.brain.controlling and not out.get("asking") else time.time() + (REPLY_TIME if out.get("asking") else self.reply_time())

        threading.Thread(target=go, daemon=True).start()
