#!/usr/bin/env python3
"""Apollo's voice on the Raspberry Pi: turns Apollo's replies into speech on the speaker in Reg's room.

Runs as its own service (see setup.sh). It takes orders on 127.0.0.1 only, with a token:
  POST /ask {text}   ask Apollo and speak the answer as it arrives   POST /say {text}   speak a line
  POST /stop {}      stop talking                                    POST /volume {set|change}
  POST /feed {id, text, done}   read out a reply typed elsewhere, as it grows (Noesis, Apollo Browser)
  POST /ears {on}   listen for "Hey Apollo" on the plugged-in mic (ears.py), or stop
  GET  /status
Azure makes the voice; if it can't (offline, limit reached) the backup voice on the Pi takes over.
"""
import collections, hashlib, hmac, itertools, json, os, queue, random, re, signal, subprocess, sys, threading, time, urllib.error, urllib.request, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from xml.sax.saxutils import escape
import numpy as np
from daily import BUILT_IN, NIGHT, Bedtime, Focus, Nudges, Offers, night
from ears import Ears
from airplay import Music

HOME = os.environ.get("APOLLO_VOICE_HOME", "/var/lib/apollo-voice")
RATE = 48000
SOFT_LIMIT = 490_000


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- settings
class Settings:
    """config.json: keys and choices made at setup. state.json: volume and timers, changed while running."""
    def __init__(self):
        self.lock = threading.RLock()
        with open(f"{HOME}/config.json") as f:
            self.cfg = json.load(f)
        try:
            with open(f"{HOME}/state.json") as f:
                self.state = json.load(f)
        except (OSError, ValueError):
            self.state = {}

    def get(self, k, default=None):
        with self.lock:
            return self.state.get(k, self.cfg.get(k, default))

    def set(self, **kw):
        with self.lock:
            self.state.update(kw)
            tmp = f"{HOME}/state.json.tmp"
            with open(tmp, "w") as f:
                json.dump(self.state, f)
            os.replace(tmp, f"{HOME}/state.json")


# ---------------------------------------------------------------- text -> things worth saying
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D]")
ABBR = re.compile(r"(?:\b(?:Mr|Mrs|Ms|Dr|St|vs|etc|approx|No|e\.g|i\.e)\.|(?<![Ww]eek )(?<![Gg]rade )(?<![Ll]evel )(?<![Oo]ption )(?<![Pp]art )(?<![Pp]lan )(?<![Ss]ection )\b[A-Z]\.)$")


# Tone tags Apollo may start a sentence with -> how Azure should say it (strength: 1 = normal, 2 = double)
TONES = {"friendly": ("friendly", None), "cheerful": ("cheerful", 0.8), "excited": ("excited", None), "hopeful": ("hopeful", None),
         "gentle": ("sad", 0.4), "whispering": ("whispering", None), "normal": (None, None)}
TAG = re.compile(rf"\[({'|'.join(TONES)})\]\s*", re.I)


def clean(t):
    """Whatever slips through as Markdown shouldn't be read out as symbols."""
    t = re.sub(r"```.*?(```|$)", " ", TAG.sub("", t), flags=re.S)
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", t)
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"https?://\S+", "a link", t)
    t = re.sub(r"^\s*(?:[-*•]|\d+\.)\s+", "", t, flags=re.M)
    t = re.sub(r"^\s*#+\s*", "", t, flags=re.M)
    t = re.sub(r"[*_`|$\\]+", "", t)
    t = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", EMOJI.sub("", t))
    return re.sub(r"\s+([.,!?;:])", r"\1", re.sub(r"\s+", " ", t)).strip()


DAYS = {"mon": "Monday", "tue": "Tuesday", "tues": "Tuesday", "wed": "Wednesday", "thu": "Thursday", "thur": "Thursday", "thurs": "Thursday", "fri": "Friday", "sat": "Saturday", "sun": "Sunday"}
MONTHS = {"jan": "January", "feb": "February", "mar": "March", "apr": "April", "may": "May", "jun": "June", "jul": "July", "aug": "August", "sep": "September", "sept": "September", "oct": "October", "nov": "November", "dec": "December"}
MON = "|".join(sorted({*MONTHS, *(m.lower() for m in MONTHS.values())}, key=len, reverse=True))
WORDS = [(re.compile(a, re.I), b) for a, b in [
    (r"\be\.g\.,?", "for example,"), (r"\bi\.e\.,?", "that is,"), (r"\betc\b(?:\.(?=\s+(?-i:[a-z\d])))?", "et cetera"),
    (r"\bvs\b(?:\.(?=\s+(?-i:[a-z\d])))?", "versus"), (r"\bapprox\b(?:\.(?=\s+(?-i:[a-z\d])))?", "approximately"), (r"\bw/(?=\s)", "with"), (r"\bbtw\b", "by the way"), (r"\btbh\b", "to be honest"),
    (r"\b(?:tmrw|tmr|tomoz)\b", "tomorrow"), (r"\bhw\b", "homework"), (r"\s&\s", " and "), (r"\s*(?:→|->)\s*", " to "),
    (r"\bch(?:ap)?\.? ?(?=\d)", "chapter "), (r"\bpp?\.? ?(?=\d+\b)(?!p\d+ ?m)", "page "), (r"\bqs? ?(?=\d)", "question "),
    (r"(?<=\d)\s*(?:mins?)\b(?:\.(?=\s+(?-i:[a-z\d])))?", " minutes"), (r"(?<=\d)\s*secs?\b(?:\.(?=\s+(?-i:[a-z\d])))?", " seconds"), (r"(?<=\d)\s*hrs?\b(?:\.(?=\s+(?-i:[a-z\d])))?", " hours"),
    (r"\b1 (minute|second|hour)s\b", r"1 \1"), (r"\b0(\d:\d\d)\b", r"\1"), (r"\bok\b", "okay"),  # last: it changes a capital the others look at
]]
# word -> (how to respell it, its exact sounds). Azure gets the sounds; voices that can't take them get the respelling.
SOUNDS = {"reg": ("Redge", "ɹɛdʒ"), "sec": ("seck", "sɛk"), "noesis": ("no-ee-sis", "noʊˈisɪs")}


def nth(n):
    n = int(n)
    return f"{n}{'th' if 10 < n % 100 < 14 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def in_words(t):
    """Shorthand written out the way it's said: "Wed 6 Jan" -> "Wednesday the 6th of January", "Ch 15" -> "chapter 15"."""
    month = lambda m: MONTHS.get(m.lower(), m.capitalize())
    t = re.sub(rf"\b({'|'.join(sorted(DAYS, key=len, reverse=True))})\b\.?(?=,? (?:the )?(?:\d|(?:{MON})\b|at \d|morning|afternoon|evening|night))", lambda m: DAYS[m[1].lower()], t, flags=re.I)
    t = re.sub(rf"(\bthe )?\b(\d{{1,2}})(?:st|nd|rd|th)?(?: of)? ({MON})\b(?:\.(?=\s+(?-i:[a-z\d])))?(?! \d{{1,2}}\b)", lambda m: f"the {nth(m[2])} of {month(m[3])}" if m[3][0].isupper() else m[0], t, flags=re.I)
    for a, b in WORDS:
        t = a.sub(b, t)
    return re.sub(r"\s+", " ", t).strip()


def split_ready(buf, final=False):
    """Complete sentences from the start of buf, and what's left over."""
    out, start = [], 0
    for m in re.finditer(r"[.!?…]+[\"')\]]*(?=\s)|\n+", buf):
        piece = buf[start:m.end()]
        if "```" in piece and piece.count("```") % 2:
            continue
        if ABBR.search(piece.strip()) or re.match(r"\s*[a-z]", buf[m.end():]):  # "Dr. Smith", "6 p.m. in the hall"
            continue
        # "1. First thing": the number belongs to the next words
        if re.fullmatch(r"\s*\d+\.", piece):
            continue
        out.append(piece)
        start = m.end()
    rest = buf[start:]
    if final and rest.strip():
        out.append(rest)
        rest = ""
    return [p for p in out if clean(p)], rest


# ---------------------------------------------------------------- making speech
class LimitReached(Exception):
    pass


class Phrases:
    """Short lines it says a lot ("Volume 40.", "Let me check."): kept on the Pi, so they're instant and cost nothing again."""
    def __init__(self, folder=None, longest=260, most=300):
        self.dir, self.longest, self.most = folder or f"{HOME}/phrases", longest, most
        os.makedirs(self.dir, exist_ok=True)

    def path(self, voice, text, tone):
        return f"{self.dir}/{hashlib.sha256(f'{voice}|{tone}|{text}'.encode()).hexdigest()[:32]}.raw"

    def get(self, voice, text, tone=None):
        if len(text) > self.longest:
            return None
        try:
            p = self.path(voice, text, tone)
            with open(p, "rb") as f:
                b = f.read()
            os.utime(p)
            return b
        except OSError:
            return None

    def keep(self, voice, text, pcm, tone=None):
        if len(text) > self.longest or not pcm:
            return
        p = self.path(voice, text, tone)
        with open(p + ".tmp", "wb") as f:
            f.write(pcm)
        os.replace(p + ".tmp", p)
        files = sorted((os.path.join(self.dir, x) for x in os.listdir(self.dir) if x.endswith(".raw")), key=os.path.getmtime)
        for old in files[:-self.most]:
            os.remove(old)


class Azure:
    def __init__(self, st):
        self.st = st
        self.recent = collections.deque()  # request times: the free tier allows 20 a minute, one at a time
        self.lock = threading.Lock()
        self.off_until = 0
        self.ask_styles_after = 0

    def busy(self):
        """How many of the 20 requests a minute are gone."""
        now = time.time()
        return sum(1 for t in list(self.recent) if now - t < 61)

    def lang(self, voice):
        return "-".join(voice.split("-")[:2])

    def url(self, path):
        return (os.environ.get("AZ_BASE") or f"https://{self.st.get('region')}.tts.speech.microsoft.com/cognitiveservices") + path

    def styles(self, voice):
        """The speaking styles this voice really has (asked once, then remembered)."""
        known = self.st.get("styles", {})
        if voice not in known:
            if time.time() < self.ask_styles_after:
                return []
            self.ask_styles_after = time.time() + 600
            try:
                req = urllib.request.Request(self.url("/voices/list"), headers={"Ocp-Apim-Subscription-Key": self.st.get("key"), "User-Agent": "apollo-voice"})
                with urllib.request.urlopen(req, timeout=8) as r:
                    found = next((v.get("StyleList") or [] for v in json.load(r) if v["ShortName"] == voice), [])
                known = {**known, voice: found}
                self.st.set(styles=known)
            except (OSError, ValueError, KeyError) as e:
                log("couldn't read the voice's styles:", e)
                return []
        return known[voice]

    def sounded(self, text, exact=True):
        """Names and words it would get wrong. exact: give Azure the sounds themselves, not a respelling."""
        mine = {k: (v, None) for k, v in self.st.get("sounds", {}).items()}
        known = {**SOUNDS, **mine}
        find = re.compile(rf"(?<![\w'-])({'|'.join(re.escape(k) for k in sorted(known, key=len, reverse=True))})(?![\w-])", re.I)
        out, at = [], 0
        for m in find.finditer(text):
            respelt, sounds = known[m[1].lower()]
            out.append(escape(text[at:m.start()]) if exact else text[at:m.start()])
            out.append(f"<phoneme alphabet='ipa' ph='{sounds}'>{escape(m[1])}</phoneme>" if exact and sounds else escape(respelt) if exact else respelt)
            at = m.end()
        out.append(escape(text[at:]) if exact else text[at:])
        return "".join(out)

    def markup(self, text, voice, tone):
        """What goes inside <voice>. Everything in here counts towards the allowance, tags included."""
        style, degree = TONES.get(tone or "normal", (None, None))
        t = self.sounded(text) if "Dragon" not in voice else escape(self.sounded(text, False))
        if not style or style not in self.styles(voice):
            return t
        return f"<mstts:express-as style='{style}'{f' styledegree={chr(39)}{degree}{chr(39)}' if degree else ''}>{t}</mstts:express-as>"

    def stream(self, inside, stopped, voice=None):
        """Yields raw 48 kHz 16-bit mono sound as it arrives."""
        voice = voice or self.st.get("voice", "en-US-JaneNeural")
        if time.time() < self.off_until:
            raise LimitReached("resting")
        with self.lock:
            while True:
                now = time.time()
                while self.recent and now - self.recent[0] > 61:
                    self.recent.popleft()
                if len(self.recent) < 19:
                    break
                if stopped():
                    return
                time.sleep(0.2)
            self.recent.append(time.time())
            ssml = f"<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xmlns:mstts='https://www.w3.org/2001/mstts' xml:lang='{self.lang(voice)}'><voice name='{escape(voice)}'>{inside}</voice></speak>"
            req = urllib.request.Request(self.url("/v1"), ssml.encode(), {
                "Ocp-Apim-Subscription-Key": self.st.get("key"), "Content-Type": "application/ssml+xml",
                "X-Microsoft-OutputFormat": "raw-48khz-16bit-mono-pcm", "User-Agent": "apollo-voice"})
            for attempt in (0, 1):
                try:
                    r = urllib.request.urlopen(req, timeout=10)
                    break
                except urllib.error.HTTPError as e:
                    body = e.read(300).decode(errors="replace")
                    if e.code == 429 and attempt == 0 and "quota" not in body.lower():
                        time.sleep(2)
                        continue
                    if e.code in (401, 403, 429):  # wrong key or out of allowance: don't try again on every sentence
                        self.off_until = time.time() + 600
                        raise LimitReached(f"{e.code} {body}") from None
                    raise
            with r:
                while not stopped():
                    b = r.read(9600)
                    if not b:
                        return
                    yield b


class Backup:
    """Kokoro, running on the Pi itself. Loaded the first time it's needed."""
    def __init__(self, st):
        self.st, self.k, self.lock = st, None, threading.Lock()

    def make(self, text):
        with self.lock:
            if self.k is None:
                import onnxruntime
                onnxruntime.disable_telemetry_events()
                from kokoro_onnx import Kokoro
                d = f"{HOME}/models"
                self.k = Kokoro(f"{d}/kokoro-v1.0.int8.onnx", f"{d}/voices-v1.0.bin")
            voice = self.st.get("backup_voice", "bf_emma")
            a, sr = self.k.create(text, voice=voice, speed=1.0, lang="en-gb" if voice[0] == "b" else "en-us")
        n = int(len(a) * RATE / sr)
        up = np.interp(np.arange(n) * sr / RATE, np.arange(len(a)), a)
        return (np.clip(up, -1, 1) * 32767).astype("<i2").tobytes()


class Usage:
    """Counts what was said: tells Noesis, keeps it on disk while offline, and knows when the cutoff is reached."""
    def __init__(self, st, relay):
        self.st, self.relay, self.lock = st, relay, threading.RLock()
        self.path = f"{HOME}/usage.jsonl"
        self.base, self.limit, self.month = 0, SOFT_LIMIT, time.strftime("%Y-%m")
        self.unsent = []
        try:
            with open(self.path) as f:
                self.unsent = [json.loads(x) for x in f if x.strip()]
        except (OSError, ValueError):
            pass
        self.wake = threading.Event()
        threading.Thread(target=self.loop, daemon=True).start()

    def add(self, engine, voice, text, seconds, chars=None):
        item = {"id": str(uuid.uuid4()), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "engine": engine,
                "voice": voice, "chars": len(text) if chars is None else chars, "seconds": round(seconds, 1), "preview": text[:120]}
        with self.lock:
            self.unsent.append(item)
            with open(self.path, "a") as f:
                f.write(json.dumps(item) + "\n")
        self.wake.set()

    def over(self, extra=0):
        with self.lock:
            base = self.base if self.month == time.strftime("%Y-%m") else 0
            return base + sum(i["chars"] for i in self.unsent if i["engine"] != "backup") + extra > self.limit

    def loop(self):
        while True:
            try:
                with self.lock:
                    batch = self.unsent[:200]
                if batch:
                    self.relay.post("/usage", {"items": batch})
                b = self.relay.get("/budget")
                with self.lock:
                    self.unsent = self.unsent[len(batch):]
                    self.base, self.limit, self.month = b["used"], b["limit"], b["month"]
                    with open(self.path + ".tmp", "w") as f:
                        f.writelines(json.dumps(i) + "\n" for i in self.unsent)
                    os.replace(self.path + ".tmp", self.path)
            except Exception:  # offline: try again later, nothing is lost
                pass
            self.wake.wait(300 if not self.unsent else 30)
            self.wake.clear()
            time.sleep(1)


class Relay:
    """The private line to Apollo (relay/voice.mts)."""
    def __init__(self, st):
        self.base = os.environ.get("RELAY_BASE", "http://127.0.0.1:4517")
        self.head = {"Authorization": f"Bearer {st.get('token')}", "Content-Type": "application/json"}

    def _open(self, path, body=None, timeout=20):
        data = None if body is None else json.dumps(body).encode()
        return urllib.request.urlopen(urllib.request.Request(self.base + path, data, self.head), timeout=timeout)

    def get(self, path):
        with self._open(path) as r:
            return json.load(r)

    def post(self, path, body):
        with self._open(path, body) as r:
            return json.load(r)

    def ask(self, text, reply=False, leaving=False, **more):
        with self._open("/ask", {"text": text, "reply": reply, "leaving": leaving, **more}, timeout=200) as r:
            for line in r:
                yield json.loads(line)


# ---------------------------------------------------------------- the speaker
def sound_cards():
    """USB sound devices plugged into the Pi (a PS5 controller, a headset adapter): id, name, channels out, has a mic."""
    root, out = os.environ.get("APOLLO_ASOUND", "/proc/asound"), []
    try:
        lines = open(f"{root}/cards").read().splitlines()
    except OSError:
        return out
    for line in lines:
        m = re.match(r"\s*(\d+) \[(\S+)\s*\]: (\S+) - (.+)", line)
        if not m or m[3] != "USB-Audio":
            continue
        try:
            text = open(f"{root}/card{m[1]}/stream0").read()
        except OSError:
            continue
        play, _, rec = text.partition("Capture:")
        ch = [int(x) for x in re.findall(r"Channels: (\d+)", play.partition("Playback:")[2])]
        out.append({"id": m[2], "name": m[4].strip(), "out": max(ch, default=0), "mic": bool(re.search(r"Channels: \d", rec))})
    return out


def set_levels(card, percent, capture=False):
    """Turn a USB device's own volume (or its mic) up from wherever it was left."""
    try:
        names = re.findall(r"Simple mixer control '([^']+)',(\d+)", subprocess.run(["amixer", "-c", card, "scontrols"], capture_output=True, text=True, timeout=5).stdout)
        for name, i in names:
            what = subprocess.run(["amixer", "-c", card, "sget", f"{name},{i}"], capture_output=True, text=True, timeout=5).stdout
            if ("cvolume" in what or "cswitch" in what) if capture else ("pvolume" in what or "pswitch" in what):
                subprocess.run(["amixer", "-q", "-c", card, "sset", f"{name},{i}", f"{percent}%"], capture_output=True, timeout=5)
                subprocess.run(["amixer", "-q", "-c", card, "sset", f"{name},{i}", "cap" if capture else "unmute"], capture_output=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired) as e:
        log("couldn't set the level:", e)


class Speaker:
    def __init__(self, st):
        self.st = st
        self.played = collections.deque(maxlen=600)  # (when, sound) of the last minute or so: lets its ears take its own voice out
        self.least = 0  # an alarm is never quieter than this
        self.wide = 1  # channels of the output in use
        self.addr = st.get("speaker")
        self.proc = None
        self.problem = None
        self.until = 0  # when the sound sent so far will have finished playing
        self.turn, self.using = threading.Lock(), False  # who has the speaker: Apollo by itself...
        self.music, self.mixed = None, False  # ...or the music, with Apollo talking over it (airplay.py)
        self.gaps = 0  # times the sound ran dry since starting: our fault if it's above 0, the Bluetooth link's if it isn't

    def cmd(self):
        out = os.environ.get("APOLLO_PLAYER")
        if out:
            return out.split()
        wire = self.st.get("output", "bluetooth")
        card = next((c for c in sound_cards() if c["id"] == wire and c["out"]), None) if wire != "bluetooth" else None
        self.wide = card["out"] if card else 1
        if card:
            return ["aplay", "-q", "-t", "raw", "-f", "S16_LE", "-r", str(RATE), "-c", str(self.wide), "-B", "500000", "-R", "200000", "-D", f"plughw:CARD={wire},DEV=0"]
        return ["aplay", "-q", "-t", "raw", "-f", "S16_LE", "-r", str(RATE), "-c", "1", "-B", "1000000", "-R", "300000", "-D", f"bluealsa:DEV={self.addr},PROFILE=a2dp"]

    def music_cmd(self):
        """The same speaker, for music: the command, its channels, and whether left and right are different."""
        cmd = self.cmd()
        if os.environ.get("APOLLO_PLAYER"):
            return cmd, 1, False
        if self.wide == 1 and self.st.get("output", "bluetooth") == "bluetooth":
            cmd[cmd.index("-c") + 1] = "2"
            return cmd, 2, True
        return cmd, self.wide, self.wide > 1

    def connect(self):
        if os.environ.get("APOLLO_PLAYER"):
            return
        try:
            subprocess.run(["bluetoothctl", "--timeout", "12", "connect", self.addr], capture_output=True, timeout=15)
            time.sleep(1.5)  # the sound channel opens a moment after the connection
        except (OSError, subprocess.TimeoutExpired):
            pass

    def open(self):
        with self.turn:
            if self.music and self.music.running:
                self.mixed, self.problem, self.until = True, None, max(time.time(), self.music.until)
                return True
            self.using = True
        for attempt in range(3):
            p = subprocess.Popen(self.cmd(), stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            threading.Thread(target=self.watch, args=(p,), daemon=True).start()
            try:
                p.stdin.write(bytes(RATE // 5 * 2 * self.wide))  # 0.2s of silence: Bluetooth swallows the very start
                p.stdin.flush()
            except OSError:
                pass
            time.sleep(0.25)
            if p.poll() is None:
                self.proc, self.problem = p, None
                self.until = time.time()
                return True
            if attempt < 2 and self.wide == 1:
                self.connect()
        self.using = False
        self.problem = "The speaker isn't connected. Is it switched on?"
        log(self.problem)
        return False

    def watch(self, p):
        for line in p.stderr:
            if b"underrun" in line:
                self.gaps += 1
                log("sound ran dry:", line.decode(errors="replace").strip())

    def gain(self):
        v = max(self.least, min(100, self.st.get("volume", 60))) / 100
        return v ** 1.7  # ears aren't linear: this makes each step feel the same size

    def play(self, pcm):
        s = np.frombuffer(pcm, dtype="<i2").astype(np.float32) * self.gain()
        if self.mixed:
            self.music.say(s)
            self.until = max(self.until, self.music.until) + len(s) / RATE
            return
        s = s.astype("<i2")
        self.played.append((max(self.until, time.time()), s))
        if self.wide > 1:  # left and right only: on a PS5 controller, channels 3 and 4 are its vibration motors
            both = np.zeros((len(s), self.wide), dtype="<i2")
            both[:, 0] = both[:, 1] = s
            s = both
        self.proc.stdin.write(s.tobytes())
        self.proc.stdin.flush()
        self.until = max(self.until, time.time()) + len(pcm) / RATE / 2

    def idle(self):
        """A pause in the talking: keep the link fed with silence, so it never runs dry and clicks."""
        if self.until - time.time() < 0.3:
            self.play(bytes(RATE // 10 * 2))

    def finish(self):
        """Let what's queued play out."""
        if self.mixed:
            while self.music.running and self.music.left > 0:
                time.sleep(0.03)
            while self.music.running and time.time() < self.until:
                time.sleep(0.03)
            self.mixed = False
            return
        p, self.proc = self.proc, None
        try:
            if p:
                p.stdin.close()
                p.wait(timeout=20)
        except (OSError, subprocess.TimeoutExpired):
            p.kill()
        finally:
            self.using = False

    def cut(self):
        if self.mixed:
            self.music.hush()
            self.until = time.time()
            return
        p = self.proc
        if p and p.poll() is None:
            p.kill()


def mic_test(voice, seconds=6):
    """Record from the plugged-in mic, say how loud it was, and play it back."""
    card = next((c for c in sound_cards() if c["mic"]), None)
    if not card:
        return {"error": "No USB mic found. Plug the controller in with a cable that carries data, not a charge-only one."}
    set_levels(card["id"], 90, capture=True)
    r = subprocess.run(["arecord", "-q", "-t", "raw", "-f", "S16_LE", "-r", str(RATE), "-c", "1", "-d", str(seconds), "-D", f"plughw:CARD={card['id']},DEV=0"], capture_output=True, timeout=seconds + 10)
    a = np.frombuffer(r.stdout[:len(r.stdout) // 2 * 2], dtype="<i2").astype(np.float32)[RATE // 4:]  # skips the click at the start
    if len(a) < RATE:
        return {"error": "The mic didn't record.", "details": r.stderr.decode(errors="replace")[-300:]}
    parts = np.array([np.sqrt(np.mean((x - x.mean()) ** 2)) for x in np.array_split(a, max(1, len(a) // 2400))]) + 1
    db = lambda x: round(float(20 * np.log10(x / 32768)), 1)
    speech, room = np.percentile(parts, 90), np.percentile(parts, 10)
    clear = db(speech) - db(room)
    verdict = "silent: is the mute button lit?" if db(speech) < -65 else "clear" if clear >= 20 else "usable" if clear >= 12 else "too faint against the background noise"
    boost = min(12000 / max(1.0, float(np.percentile(np.abs(a), 99.5))), 40)
    voice.speak([Clip(np.clip(a * boost, -32000, 32000).astype("<i2").tobytes())], wait=True)
    return {"mic": card["name"], "speech_db": db(speech), "room_db": db(room), "difference_db": round(clear, 1), "verdict": verdict}


class Clip:
    """Ready-made sound for the talking queue (a chime, the mic test)."""
    def __init__(self, pcm):
        self.pcm = pcm


WHOLE = object()  # marks the end of one piece of speech


class Voice:
    """One talker: replies queue up, and stop() silences the current one and drops the rest."""
    def __init__(self, st, relay):
        self.st, self.relay = st, relay
        self.azure, self.backup, self.usage, self.speaker = Azure(st), Backup(st), Usage(st, relay), Speaker(st)
        self.phrases = Phrases()
        self.jobs = queue.Queue()
        self.gen = 0  # goes up on every stop: anything started before it is out of date
        self.talking = False
        self.pending, self.count = 0, threading.Lock()  # pieces of speech not finished yet
        self.said = ""  # what it's saying at the moment, so its ears don't answer to it
        self.hearing = False  # its ears are in the middle of someone speaking: an alarm waits for them to finish
        self.on_listen = lambda: None  # told when a reply should be followed by listening
        self.coming = False  # speech is being fetched right now
        self.slow = 0  # times the internet fell behind while talking
        self.cut_short = 0  # times Azure's sound stopped early and had to be fetched again
        self.interrupted = 0  # when he last cut it off mid-sentence
        self.began = 0  # when the current or last reply started to be heard
        threading.Thread(target=self.loop, daemon=True).start()

    def stop(self):
        self.gen += 1
        while True:
            try:
                self.jobs.get_nowait()[2].set()
                self.finished()
            except queue.Empty:
                break
        self.speaker.cut()

    def finished(self):
        with self.count:
            self.pending -= 1

    def speak(self, pieces, wait=False):
        """pieces: any iterable of text; each is spoken as soon as it's there."""
        done = threading.Event()
        with self.count:
            self.pending += 1
        self.jobs.put((self.gen, pieces, done))
        if wait:
            done.wait()

    def loop(self):
        while True:
            gen, pieces, done = self.jobs.get()
            try:
                if gen == self.gen:
                    self.talk(gen, pieces)
            except Exception as e:
                log("talking failed:", repr(e))
            finally:
                self.talking = False
                self.finished()
                done.set()

    def talk(self, gen, pieces):
        stopped = lambda: gen != self.gen
        self.said = ""
        sound = queue.Queue()  # no limit: sound is fetched as fast as it comes, never at playing speed

        def put(x):
            if stopped():
                return False
            sound.put(x)
            return True

        def make():
            try:
                for tone, text in batches(pieces, lambda: sound.qsize() < 20, lambda: 160 if self.azure.busy() < 10 else 400):
                    while sound.qsize() > 150 and not stopped():  # 15 seconds in hand is plenty
                        time.sleep(0.2)
                    if stopped():
                        break
                    self.coming = True
                    try:
                        if isinstance(text, Clip):
                            b = text.pcm
                            for i in range(0, len(b), 9600):
                                put(b[i:i + 9600])
                            continue
                        self.said += " " + text
                        self.render(text, tone, put, stopped)
                    finally:
                        self.coming = False
                        put(WHOLE)
            except Exception as e:
                log("making speech failed:", repr(e))
            finally:
                sound.put(None)

        threading.Thread(target=make, daemon=True).start()
        opened, held, filling = False, [], True

        def release():
            nonlocal opened, held, filling
            if held:
                if not opened:
                    self.talking = True
                    if not self.speaker.open():
                        self.gen += 1  # nobody can hear it: don't use up the allowance
                        return
                    opened = True
                    if stopped():
                        return
                    self.began = time.time()
                for h in held:
                    self.speaker.play(h)
                held = []
            filling = False

        try:
            while not stopped():
                try:
                    b = sound.get(timeout=0.05)
                except queue.Empty:
                    if opened and self.speaker.until - time.time() < 0.3:
                        if self.coming and not filling:
                            self.slow += 1  # the internet fell behind mid-sentence
                            log("waiting for the internet mid-sentence")
                        filling = True  # collect a proper cushion before going on: one short pause, not a stutter
                        self.speaker.idle()
                    continue
                if b is None:
                    release()
                    break
                if b is WHOLE:
                    release()
                elif filling:
                    held.append(b)
                    if len(held) >= 10:  # a second in hand
                        release()
                else:
                    self.speaker.play(b)
        except OSError as e:
            if not stopped():
                log("the speaker dropped out:", e)
                self.gen += 1
        finally:
            if opened:
                if stopped():
                    self.speaker.cut()
                self.speaker.finish()

    def render(self, text, tone, put, stopped):
        voice, got, odd = self.st.get("voice", "en-US-JaneNeural"), 0, b""
        engine = "hd" if "Dragon" in voice else "neural"
        text = in_words(text)
        inside = self.azure.markup(text, voice, tone)
        known = self.phrases.get(voice, inside, tone) if len(text) <= 48 else None
        if known:
            for i in range(0, len(known), 9600):
                if not put(known[i:i + 9600]):
                    return
            return
        whole = []
        if not self.usage.over(len(inside)):
            try:
                for again in (False, True):
                    skip = got  # fetching it a second time: carry on from where it stopped
                    odd, failed = b"", None
                    try:
                        for b in self.azure.stream(inside, stopped):
                            b, odd = odd + b, b""
                            if len(b) % 2:
                                b, odd = b[:-1], b[-1:]
                            if skip:
                                n = min(skip, len(b))
                                skip, b = skip - n, b[n:]
                                if not b:
                                    continue
                            got += len(b)
                            whole.append(b)
                            if not put(b):
                                break
                    except LimitReached:
                        raise
                    except Exception as e:
                        failed = e
                    # nobody speaks 20 characters a second: if it seems that fast, the end is missing
                    if stopped() or (not failed and not (len(text) > 60 and got and len(text) / (got / RATE / 2) > 20)):
                        break
                    if again:
                        if not got:
                            raise failed
                        break
                    self.cut_short += 1
                    log(f"the sound stopped early ({got / RATE / 2:.1f}s of {len(text)} characters), fetching the rest:", failed)
                if got:
                    if not stopped() and not failed and len(text) <= 48:
                        self.phrases.keep(voice, inside, b"".join(whole), tone)
                    self.usage.add(engine, voice, text, got / RATE / 2, len(inside))
                    return
                if stopped():
                    return
            except Exception as e:
                log("Azure voice unavailable:", e)
                if got:  # part of it was already said: don't say it twice
                    self.usage.add(engine, voice, text, got / RATE / 2, len(inside))
                    return
        if stopped():
            return
        b = self.backup.make(self.azure.sounded(text, False))
        self.usage.add("backup", self.st.get("backup_voice", "bf_emma"), text, len(b) / RATE / 2)
        for i in range(0, len(b), 9600):
            if not put(b[i:i + 9600]):
                return


FLUSH = object()  # "nothing more is coming for the moment"


def batches(pieces, hungry=lambda: True, enough=lambda: 160):
    """Gives (tone, text). Speaks the first sentence at once; after that joins sentences up while there's still sound
    to play, so a long reply sounds smoother and doesn't use up the 20 requests a minute. A tone lasts until the next tag."""
    first, hold, tone = True, "", None
    for p in pieces:
        if p is None or p is FLUSH:
            # a lone "Right…" or "Oh, nice." waits for the sentence after it, unless nothing else is coming yet
            if hold and (p is FLUSH or (hungry() and not first)):
                yield tone, hold
                first, hold = False, ""
            continue
        if isinstance(p, Clip):
            yield None, p
            continue
        tag = TAG.match(p.lstrip())
        if tag:
            new = tag[1].lower()
            new = None if new == "normal" else new
            if hold and new != tone:
                yield tone, hold
                first, hold = False, ""
            tone = new
        p = clean(p)
        if not p:
            continue
        hold = f"{hold} {p}".strip()
        if len(hold) >= (12 if first else enough()):
            yield tone, hold
            first, hold = False, ""
    if hold:
        yield tone, hold


# ---------------------------------------------------------------- things answered on the Pi itself, instantly
NUM = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split())}
NUM.update({w: (i + 2) * 10 for i, w in enumerate("twenty thirty forty fifty sixty seventy eighty ninety".split())}, a=1, an=1, hundred=100)
NW = "|".join(sorted(NUM, key=len, reverse=True))
N = rf"(\d+|(?:{NW})(?:[ -](?:{NW}))?)"


def number(t):
    if t.isdigit():
        return int(t)
    parts = re.split(r"[ -]", t)
    return 100 if "hundred" in parts else sum(NUM.get(p, 0) for p in parts)


def duration(t):
    """'1 hour and 20 minutes', 'ten minutes', 'half an hour' -> seconds, or None."""
    t = re.sub(r"\bhalf an hour\b", "30 minutes", t)
    t = re.sub(r"\ba minute and a half\b", "90 seconds", t)
    t = re.sub(r"\ban hour and a half\b", "90 minutes", t)
    total = sum(number(n) * {"s": 1, "m": 60, "h": 3600}[u[0]] for n, u in re.findall(rf"\b{N} (second|minute|min|hour)s?\b", t))
    return total or None


def say_duration(s):
    s = int(round(s))
    bits = [(s // 3600, "hour"), (s % 3600 // 60, "minute"), (s % 60 if s < 600 else 0, "second")]
    bits = [f"{n} {w}{'' if n == 1 else 's'}" for n, w in bits if n]
    return " and ".join([", ".join(bits[:-1]), bits[-1]] if len(bits) > 1 else bits) or "no time"


ONES = "twelve one two three four five six seven eight nine ten eleven".split()


def clock(at):
    """How a time is said: 9:45 -> "nine forty-five", 7:00 -> "seven o'clock". Worked out here, never by the AI."""
    h, mi = time.localtime(at)[3:5]
    tens = {2: "twenty", 3: "thirty", 4: "forty", 5: "fifty"}
    low = {v: k for k, v in NUM.items() if v < 20 and k not in ("a", "an")}
    m = "o'clock" if not mi else f"oh {low[mi]}" if mi < 10 else low[mi] if mi < 20 else tens[mi // 10] + (f"-{low[mi % 10]}" if mi % 10 else "")
    return f"{ONES[h % 12]} {m}"


def day_and_time(at):
    """ "nine forty-five this morning", "seven o'clock tomorrow morning", "six thirty on Friday evening"."""
    n, t = time.localtime(), time.localtime(at)
    days = round((time.mktime((t.tm_year, t.tm_mon, t.tm_mday, 12, 0, 0, 0, 0, -1)) - time.mktime((n.tm_year, n.tm_mon, n.tm_mday, 12, 0, 0, 0, 0, -1))) / 86400)
    part = "morning" if t.tm_hour < 12 else "afternoon" if t.tm_hour < 17 else "evening"
    when = (f"this {part}" if t.tm_hour < 21 else "tonight") if not days else f"tomorrow {part}" if days == 1 else f"on {time.strftime('%A', t)} {part}"
    return f"{clock(at)} {when}"


HOUR = r"(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)"


def wake_time(text):
    """When a plain "set an alarm for 9.45am" or "wake me up at half seven tomorrow" means. None if there's more to it than that."""
    t = text.lower().replace("’", "'")
    t = re.sub(r"\b([ap])\.?\s?m\b\.?", r"\1m", t)
    t = re.sub(r"[,!?]|\.(?!\d)", " ", t)
    t = re.sub(r"\s+", " ", POLITE.sub(" ", t)).strip()
    m = re.fullmatch(r"(?:\w+ )?(?:(?:set|make|put|create|add)(?: me)?(?: an?| the| my)?(?: new)?(?: morning)? alarm(?: on)? (?:for|at)|alarm (?:for|at)|wake me(?: up)? (?:at|for|by)|get me up (?:at|for|by)) (.+)", t)
    if not m:
        return None
    r, waking = m[1], bool(re.match(r"wake|get me up", t)) or "morning alarm" in t
    tomorrow = bool(re.search(r"\btomorrow\b", r))
    morning, evening = bool(re.search(r"\bmorning\b", r)), bool(re.search(r"\b(?:evening|tonight|afternoon|night)\b", r))
    r = re.sub(r"\b(?:in the|this|tomorrow|today|tonight|morning|evening|afternoon|night|at|o'? ?clock)\b", " ", r)
    half = re.search(r"\b([ap]m)\b", r) or re.search(r"(?<=\d)([ap]m)\b", r)
    r = re.sub(r"\s+", " ", re.sub(r"[ap]m\b", " ", r)).strip()
    hour = lambda x: int(x) if x.isdigit() else NUM[x]
    if x := re.fullmatch(rf"half(?: past)? {HOUR}", r):
        h, mi = hour(x[1]), 30
    elif x := re.fullmatch(rf"(quarter|{N[1:-1]})(?: minutes)? (past|to) {HOUR}", r):
        mi, h = 15 if x[1] == "quarter" else number(x[1]), hour(x[x.lastindex])
        if f" to " in r:
            h, mi = h - 1, 60 - mi
    elif x := re.fullmatch(r"(\d{1,2})[:. ]?(\d\d)", r):
        h, mi = int(x[1]), int(x[2])
    elif x := re.fullmatch(rf"{HOUR}(?: {N})?", r):
        h, mi = hour(x[1]), number(x[2]) if x[2] else 0
    else:
        return None
    if not 0 <= h <= 23 or not 0 <= mi <= 59 or (half and h > 12):
        return None
    if h == 12 and not half and not morning and not evening:
        return None  # noon or midnight? worth asking
    now = time.time()
    n = time.localtime(now)
    if half:
        hours = [h % 12 + (12 if half[1] == "pm" else 0)]
    elif h > 12 or h == 0:
        hours = [h]
    elif morning or waking:
        hours = [h % 12 if h != 12 or morning else 12]
    elif evening:
        hours = [h % 12 + 12]
    else:
        hours = [h % 12, h % 12 + 12]
    # after midnight, "tomorrow" said in bed still means the morning that's coming
    skip = 1 if tomorrow and n.tm_hour >= 5 else 0
    times = [time.mktime((n.tm_year, n.tm_mon, n.tm_mday + d, x, mi, 0, 0, 0, -1)) for d in (0, 1, 2) for x in hours if d >= skip]
    return min(x for x in times if x > now + 5)


def bars(hz, secs, loud=1.0):
    """One wooden-bar note, like a marimba: a soft knock, then a round tone that dies away."""
    t = np.arange(int(RATE * secs)) / RATE
    a = np.sin(2 * np.pi * hz * t) * np.exp(-t * 5.5) + 0.32 * np.sin(2 * np.pi * hz * 3.93 * t) * np.exp(-t * 14) + 0.1 * np.sin(2 * np.pi * hz * 9.2 * t) * np.exp(-t * 38)
    return a * np.minimum(1, t / 0.002) * loud


def beep(hz, secs):
    t = np.arange(int(RATE * secs)) / RATE
    wave = sum(np.sin(2 * np.pi * hz * k * t) / k ** 1.6 for k in (1, 2, 3, 5))
    return wave * np.minimum(1, np.minimum(t, secs - t) / 0.004) * 0.6


def bell(hz, secs):
    t = np.arange(int(RATE * secs)) / RATE
    return sum(a * np.sin(2 * np.pi * hz * k * t) * np.exp(-t * d) for k, a, d in ((0.5, .4, 1.2), (1, 1, 1.8), (1.19, .5, 2.4), (2, .5, 3), (2.74, .3, 4.5), (4.1, .15, 7))) * np.minimum(1, t / 0.003) * 0.6


# our own tunes, in the spirit of a phone's morning alarm: (start in beats, note, how loud)
MORNING = [(0, 659.3, .8), (.5, 830.6, .8), (1, 987.8, 1), (1.75, 1108.7, .9), (2.5, 987.8, .8), (3, 830.6, .7), (4, 740, .8), (4.5, 880, .8), (5, 1108.7, 1), (5.75, 1318.5, 1), (6.5, 1108.7, .8), (7, 987.8, .7),
           (0, 329.6, .6), (2, 415.3, .45), (4, 370, .6), (6, 493.9, .45)]
ALARMS = ("morning", "classic", "bells")


def soft_chime():
    """Two low notes before Apollo speaks up by itself."""
    out = np.zeros(int(RATE * 0.8))
    for at, hz in ((0, 587.3), (0.16, 880)):
        a, i = bars(hz, 0.6, 0.45), int(at * RATE)
        out[i:i + len(a)] += a
    return (np.tanh(out) * 32767).astype("<i2").tobytes()


def alarm_sound(which="classic", rounds=2):
    """2 rounds is about 5 seconds (a demo); 1 is a 3 second burst, so a ringing alarm has gaps to hear "stop" in. morning: bright wooden notes. classic: the fast phone beeps. bells: soft church-like bells."""
    beat = 0.3
    if which == "classic":
        notes = [(g * 1.0 + k * 0.125, beep(hz, 0.085)) for g in range(2 * rounds + 1) for k, hz in enumerate((1046.5, 1318.5, 1046.5, 1318.5))]
        length = 2 * rounds + 1
    elif which == "bells":
        notes = [(k * 0.85, bell(hz, 3.0)) for k, hz in enumerate((523.3, 659.3, 784, 659.3, 1046.5)[:1 + 2 * rounds])]
        length = 1.7 * rounds + 1.6
    else:
        notes = [((b + 8 * g) * beat, bars(hz, 1.3, v)) for g in range(rounds) for b, hz, v in MORNING]
        length = 8 * rounds * beat + 0.8
    out = np.zeros(int(RATE * (length + 0.1)))
    for at, a in notes:
        i = int(at * RATE)
        a = a[:len(out) - i]
        out[i:i + len(a)] += a
    out[-RATE // 20:] *= np.linspace(1, 0, RATE // 20)
    out = np.tanh(out / np.abs(out).max() * 1.4) / np.tanh(1.4) * 0.8
    return (out * 32767).astype("<i2").tobytes()


class Timers:
    """Timers ("ten minutes") and alarms ("half seven"). An alarm rings until he says stop, for up to 5 minutes."""
    def __init__(self, st, voice):
        self.st, self.voice, self.lock = st, voice, threading.RLock()
        self.list = [{"id": uuid.uuid4().hex[:4], **t} for t in st.get("timers", [])]
        self.ringing, self.ducked = None, 0
        threading.Thread(target=self.loop, daemon=True).start()

    def save(self):
        self.st.set(timers=self.list)

    def add(self, seconds, alarm=False, label="", school=None):
        if alarm and not label and seconds > 1800:  # remembered, so "the usual" means something at bedtime
            at = time.localtime(time.time() + seconds)
            if 3 <= at.tm_hour < 12:
                self.st.set(alarm_times=self.st.get("alarm_times", [])[-40:] + [{"hm": time.strftime("%H:%M", at), "day": at.tm_wday, **({"school": school} if school is not None else {})}])
        with self.lock:
            t = {"id": uuid.uuid4().hex[:4], "at": time.time() + seconds, "len": seconds, **({"alarm": True} if alarm else {}), **({"label": label[:80]} if label else {})}
            self.list.append(t)
            self.save()
            return t

    def alarm(self, at, label=""):
        """at: 2026-12-29T07:30, UK time."""
        when = time.mktime(time.strptime(at.strip()[:16].replace(" ", "T"), "%Y-%m-%dT%H:%M"))
        if not 0 < when - time.time() <= 14 * 86400:
            raise ValueError("that time has already gone" if when <= time.time() else "alarms can be up to two weeks ahead")
        return self.add(when - time.time(), True, label)

    def show(self):
        with self.lock:
            return [{"id": t["id"], "what": "alarm" if t.get("alarm") else f"{say_duration(t['len'])} timer", **({"for": t["label"]} if t.get("label") else {}),
                     **({"goes_off": day_and_time(t["at"])} if t.get("alarm") else {"left": say_duration(max(1, t["at"] - time.time()))})} for t in sorted(self.list, key=lambda t: t["at"])]

    def cancel(self, which=lambda t: True):
        """Drop the matching ones, and say how many there were."""
        with self.lock:
            gone = [t for t in self.list if which(t)]
            self.list = [t for t in self.list if not which(t)]
            self.save()
        return len(gone)

    def demo(self, which=None):
        """Play the alarm sound once, right after whatever is being said."""
        which = which if which in ALARMS else self.st.get("alarm_sound", "classic")
        self.voice.speak([Clip(alarm_sound(which))])
        return which

    def hush(self):
        """Stop an alarm that's ringing. True if one was."""
        was, self.ringing = self.ringing, None
        return was

    def duck(self):
        """Someone's speaking over the alarm: this burst stops early so they can be heard. Not every burst, or a chatty room could keep it quiet."""
        # the first moments of a note can look like a voice, and so can Apollo saying the time, or the longer notes of the other tunes
        if not self.ringing or self.st.get("alarm_sound", "classic") != "classic" or self.voice.said or time.time() - self.ducked < 13 or time.time() - self.voice.began < 1:
            return False
        self.ducked = time.time()
        self.voice.stop()
        return True

    def ring(self, t):
        self.ringing = t
        line = f"It's {clock(t['at'])}." + (f" {t['label'].rstrip('.')}." if t.get("label") else "")
        sound = Clip(alarm_sound(self.st.get("alarm_sound", "classic"), 1))
        try:
            for i in range(48):
                self.voice.speaker.least = min(75, 40 + 7 * i)  # starts gently and gets louder, even if the volume was turned right down
                if self.ringing is not t:
                    return
                self.voice.speak([sound] + ([line] if i % 5 == 1 else []), wait=True)
                self.voice.on_listen()  # "stop" is enough, no need for "Hey Apollo"
                quiet, limit = time.time() + 3.8, time.time() + 12
                while time.time() < quiet or (self.voice.hearing and time.time() < limit):
                    if self.ringing is not t:
                        return
                    time.sleep(0.1)
        finally:
            self.voice.speaker.least = 0
            if self.ringing is t:
                self.ringing = None

    def loop(self):
        while True:
            time.sleep(0.25)
            with self.lock:
                now = time.time()
                due = [t for t in self.list if t["at"] <= now]
                if due:
                    self.list = [t for t in self.list if t["at"] > now]
                    self.save()
            for t in due:
                late = now - t["at"] > 60
                ago = f"{say_duration((now - t['at']) // 60 * 60)} ago, while I was off."
                if t.get("alarm"):
                    if late:
                        self.voice.speak([f"Your {clock(t['at'])} alarm was due {ago}"])
                    else:
                        threading.Thread(target=self.ring, args=(t,), daemon=True).start()
                    continue
                name = re.sub(r"(\d+ (?:hour|minute|second))s", r"\1", say_duration(t["len"]))
                self.voice.speak([f"Your {name} timer finished {ago}"] if late else [Clip(alarm_sound("bells", 1)), f"Your {name} timer is done."])


POLITE = re.compile(r"\b(?:hey |ok |okay )?apollo\b|\b(?:please|can you|could you|will you|would you|just|for me|thanks|thank you|actually|sorry|u+[hm]+|er+m*|oh|so|then|mate|now)\b")


class Filler:
    """Fills a long silence while Apollo works something out. Most answers come before it's needed."""
    LINES = {
        "look": ["Sure, I'll check.", "Yep, just looking.", "Let me see.", "Hmm, let me look.", "Good question, hang on.", "Just finding that.", "Let me pull that up.", "Checking now.", "Two ticks.", "Right, let's see."],
        "do": ["Sure thing.", "Yep, on it.", "Okay, doing that now.", "No problem.", "Will do.", "Alright, just a moment.", "Got it.", "Yep, leave it with me."],
        "chat": ["Hmm.", "Let me think.", "Hmm, good one.", "Well…", "Okay, so…"],
        "think": ["Let me think about that properly.", "That needs a bit of thought.", "Ooh, let me think.", "Give me a moment on that one."],
        "still": ["Still on it.", "Nearly there.", "This one's taking a while, sorry.", "Bear with me.", "Won't be long."],
    }
    WAIT = {"look": 2.2, "do": 2.0, "chat": 3.2}
    LOOK = re.compile(r"\?\s*$|^\W*(?:hey |ok |okay )?(?:apollo\W+)?(?:please |can you |could you |would you )?(?:(?:what|when|where|who|how)(?:'?s|'?re)?|which|why|is|are|am|do|does|did|have|has|can i|could i|should i|will|check|find|look|search|tell me|show me|read)\b", re.I)
    DO = re.compile(r"^\W*(?:hey |ok |okay )?(?:apollo\W+)?(?:please |can you |could you |would you )?(?:add|put|set|open|close|move|change|delete|remove|cancel|make|create|book|remind|send|write|play|start|save|log|mark|turn)\b|^\W*(?:yes|yeah|yep|yup|allow|go on|go ahead|do it|sure)\b", re.I)
    OWN = re.compile(r"^(?:ok(?:ay)?,? |right,? |sure,? )?(?:let me|let's (?:see|have a look)|one (?:sec|second|moment)|just a (?:sec|second|moment)|hang on|give me a|checking|looking|i'll (?:check|have a look|look))\b", re.I)

    def __init__(self):
        self.recent = collections.deque(maxlen=12)

    def kind(self, text):
        return "do" if self.DO.search(text) else "look" if self.LOOK.search(text) else "chat"

    def line(self, kind):
        fresh = [x for x in self.LINES[kind] if x not in list(self.recent)[-len(self.LINES[kind]) + 2:]]
        self.recent.append(random.choice(fresh))
        return self.recent[-1]

    def repeats(self, sentence):
        """Apollo saying "let me check" too, after the Pi already has."""
        return len(sentence) < 60 and bool(self.OWN.search(clean(sentence)))


class Brain:
    """Clear, common commands are done here at once. Anything else goes to Apollo to work out."""
    def __init__(self, st, voice, relay):
        self.st, self.voice, self.relay = st, voice, relay
        self.timers = Timers(st, voice)
        self.filler = Filler()
        self.rang = None  # the alarm he's just stopped, for "snooze"
        soft = lambda: Clip(soft_chime())
        self.nudges = Nudges(st, voice, soft, clock)
        self.focus = self.nudges.focus = Focus(st, voice, soft, say_duration, clock)
        self.offers = Offers(st)
        self.bed = Bedtime(st, self.timers, relay, wake_time, duration, clock, day_and_time)
        self.control_until = 0  # Apollo is in control of the PC until then (or until told it's over)
        self.just_said = None  # (what Apollo said without being asked, when), so his answer makes sense
        self.feed_lock, self.feed_ready = threading.Lock(), threading.Event()
        self.feed_id, self.feed_q, self.feed_old = None, None, collections.deque(maxlen=50)
        threading.Thread(target=self.warm, daemon=True).start()

    def warm(self):
        """Have the fillers ready on the Pi (about 400 characters, once per voice), so they start instantly."""
        time.sleep(5)
        if not self.st.get("warm", True):
            return
        v = self.voice
        name = self.st.get("voice", "en-US-JaneNeural")
        for text in [x for lines in Filler.LINES.values() for x in lines]:
            while v.talking:
                time.sleep(1)
            inside = v.azure.markup(in_words(text), name, None)
            if v.phrases.get(name, inside) or v.usage.over(len(inside)):
                continue
            try:
                pcm = b"".join(v.azure.stream(inside, lambda: False))
                v.phrases.keep(name, inside, pcm)
                v.usage.add("hd" if "Dragon" in name else "neural", name, text, len(pcm) / RATE / 2, len(inside))
            except Exception as e:
                log("couldn't prepare the short phrases:", e)
                return
            time.sleep(4)  # leaves most of the 20 requests a minute free

    def try_voice(self, name, text, keep):
        """Say something in another voice, and use it from now on if he picks it."""
        v = self.voice
        if not re.fullmatch(r"[\w:-]{5,80}", name):
            return {"error": "which voice?"}
        if text:
            v.stop()
            try:
                inside = escape(v.azure.sounded(in_words(text), False))
                pcm = b"".join(v.azure.stream(inside, lambda: False, name))
            except Exception as e:
                return {"error": f"Azure wouldn't make that voice: {str(e)[:120]}"}
            if not pcm:
                return {"error": "Azure sent nothing back for that voice."}
            v.usage.add("hd" if "Dragon" in name else "neural", name, text, len(pcm) / RATE / 2, len(inside))
            v.speak([Clip(pcm[:len(pcm) // 2 * 2])], wait=True)
        if keep:
            self.st.set(voice=name)
            threading.Thread(target=self.warm, daemon=True).start()
        return {"voice": self.st.get("voice")}

    DEMO = object()  # "play me the alarm"

    @property
    def controlling(self):
        return time.time() < self.control_until

    BRAKE = re.compile(r"^(?:(?:no|wait|okay|ok|apollo|hey|please|just|hang on|hold on|whoa) )*(?:stop|cancel|enough|abort|quit|halt|stand down|i ll (?:do it|take over)|let me do it|give me (?:back )?control)(?: (?:it|that|there|now|please|apollo|stop|everything|controlling|control|doing that|my pc|the pc|mate))*$")

    def brake(self, text):
        """ "Apollo, stop" while it's working his PC: everything halts there and then."""
        if not self.controlling or not self.BRAKE.match(re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", text.lower())).strip()):
            return False
        self.voice.stop()
        try:
            return bool(self.relay.post("/control", {"do": "stop"}).get("stopped"))
        except (OSError, ValueError):
            return False

    def bedtime(self, text):
        """Good night. The alarm and the PC in one question, unless he's taught Apollo something about it (then Apollo writes it)."""
        self.voice.stop()
        try:
            know = self.relay.get("/bedtime")
        except (OSError, ValueError):
            know = {}
        if know.get("taught"):
            return self.goodbye(text)
        self.voice.speak(self.bed.start(know) + self.nudges.catch_up(), wait=True)
        self.voice.on_listen()

    def focus_words(self, t):
        """Starting, checking and ending a focus session, with no wait."""
        f = self.focus
        if f.now and re.search(r"\bhow (?:long|much (?:time|longer))\b.*\bleft\b|\bhow long(?: is it)? (?:until|till) (?:my |the )?break\b", t) and "timer" not in t and len(t.split()) < 13:
            return f.left()
        names = "|".join(sorted(map(re.escape, f.modes()), key=len, reverse=True))
        if re.fullmatch(rf"(?:stop|end|cancel|finish)(?: the| my| this)? (?:(?:{names}) ?)?(?:session|mode|focus(?: session)?|block)?", t) and t.split()[-1] in "session mode focus block work light".split() + t.split()[-1:] and f.now and "timer" not in t and "alarm" not in t and len(t.split()) > 1:
            f.stop()
            return "Okay, session's over."
        m = re.fullmatch(rf"(?:start|begin|do|set|run|put on|turn on|let s do|i want)(?: me| up)?(?: an?| my| the)?(?: {N}[- ]?minutes?)?(?: of)? ({names})(?: (?:session|mode|time|block|on))?(?: for {N}(?:[- ]minutes?)?)?", t)
        if m:
            mins = number(m[1]) if m[1] else number(m[3]) if m[3] else None
            f.start(m[2], work=mins)
            n = f.now
            each = f"{n['work']} minutes" + (f", then a {n['rest']} minute break, {n['rounds']} times" if n["rounds"] > 1 and n["rest"] else "")
            return f"{random.choice(['Right,', 'Okay,'])} {n['mode']} mode. {each[0].upper()}{each[1:]}. Off you go."
        return None

    def volume(self, value):
        v = int(max(0, min(100, value)))
        self.st.set(volume=v)
        return v

    def quick(self, text):
        """The reply to an instant command ('' for a silent one), or None if it isn't one."""
        try:
            at = wake_time(text)
            if at:
                self.timers.add(at - time.time(), True)
                return f"{random.choice(['Done', 'Okay', 'Sorted'])}, {day_and_time(at)}."
        except (ValueError, OverflowError):
            pass
        low = text.lower()
        if re.search(r"\balarms?\b", low) and re.search(r"\b(?:sounds? like|demo|test|sample|preview|hear|play)\b", low) and not re.search(r"\b(?:set|cancel|delete|change|when|don't|not|no|stop)\b|\d", low) and len(low.split()) < 16:
            return self.DEMO
        if re.search(r"\d[.:]\d", text):  # "1.5 hours", "until 5:40": let Apollo work it out
            return None
        t = re.sub(r"[^\w\s%-]", " ", text.lower())
        t = re.sub(r"\s+", " ", POLITE.sub(" ", t)).strip()
        if not t and re.search(r"\bthank|\bcheers", text.lower()):
            return random.choice(["No worries.", "Anytime.", "No problem.", "You're welcome."])
        v = self.st.get("volume", 60)
        music = self.voice.speaker.music
        if music and music.playing:
            if re.fullmatch(r"(?:stop|enough|that s enough|turn it off)(?: it)?", t) and time.time() - self.voice.interrupted > 8:
                return None  # it isn't talking, so he means the music
            q = music.volume()
            m = re.fullmatch(rf"(?:(?:set|put|turn|change) )?(?:(?:the|this|my) )?(?:it|music|song|volume)(?: volume)?(?: (?:up|down))?(?: (?:to|at))? {N}(?: ?%| percent)?", t)
            if m:
                music.volume(number(m[1]))
                return ""
            m = re.fullmatch(r"(?:(?:turn|turned|put) )?(?:(?:it|(?:the |this |my )?(?:music|song|volume))(?: volume)? )?(up|down)(?: (?:the |this |my )?(?:music|song|volume))?( a lot| loads)?(?: a bit| a little)?", t)
            louder = bool(re.fullmatch(r"(?:make it |(?:a bit |a little |much )?)?louder(?: a bit)?", t)) or bool(m and m[1] == "up")
            if louder or (m and m[1] == "down") or re.fullmatch(r"(?:make it )?(?:a bit |a little |much )?quieter(?: a bit)?", t):
                far = 30 if (m and m[2]) or "much" in t else 12
                music.volume(q + far if louder else max(q - far, 5 if q > 5 else 0))
                return ""
        if re.fullmatch(r"(?:stop|shut up|be quiet|quiet|enough|stop talking|that s enough|cancel|never ?mind)(?: it| now)?", t):
            return ""
        if re.fullmatch(r"what(?: s| is)?(?: the| today s| todays)? date(?: is it)?(?: today)?|what day is it(?: today)?", t):
            n = time.localtime()
            return f"It's {time.strftime('%A', n)} the {nth(n.tm_mday)} of {time.strftime('%B', n)}."
        m = re.fullmatch(rf"(?:(?:set|put|turn|change)(?: (?:the|your))? )?volume(?: (?:to|at|up to|down to))? {N}(?: ?%| percent)?", t) \
            or re.fullmatch(rf"(?:turn|set|put) (?:it|yourself)(?: (?:up|down))? to {N}(?: ?%| percent)?", t)
        if m:
            return f"Volume {self.volume(number(m[1]))}."
        if re.fullmatch(r"(?:turn (?:it|yourself|the volume|your volume) down|turn down(?: the volume)?|volume down|quieter|(?:be )?(?:a bit |a little )?quieter)(?: a bit| a little)?", t):
            n = self.volume(v - (10 if v > 20 else 5))
            return f"Down to {n}." if n != v else "I'm as quiet as I go."
        if re.fullmatch(r"(?:turn (?:it|yourself|the volume|your volume) up|turn up(?: the volume)?|volume up|(?:be )?(?:a bit |a little )?louder|speak up)(?: a bit| a little)?", t):
            n = self.volume(v + 10)
            return f"Up to {n}." if n != v else "That's as loud as I go."
        if re.fullmatch(r"what(?: s| is)? (?:the|your) volume(?: at)?|how loud are you", t):
            return f"I'm at {v}."
        if re.fullmatch(r"what(?: s| is)?(?: the)? time(?: is it)?(?: now)?", t):
            h, mi = time.localtime()[3:5]
            return f"It's {h % 12 or 12}{f':{mi:02d}' if mi else ' o’clock'}{' in the morning' if h < 5 else ''}."
        if re.fullmatch(r"(?:set |start )?(?:a |an )?(?:timer (?:for|of) .+|.+ timer)", t) and not re.search(r"\b(?:cancel|stop|how|left|remind|called|and then)\b", t):
            s = duration(t)
            left = re.sub(rf"\b(?:set|start|timer|for|of|and|a|an|half|seconds?|minutes?|mins?|hours?|{N[1:-1]})\b|[\s-]", "", t)
            if s and not left and s <= 86400:
                self.timers.add(s)
                return f"{say_duration(s).capitalize()}, starting now."
        f = self.focus_words(t)
        if f:
            return f
        m = re.fullmatch(r"(?:cancel|stop|end|clear|delete|remove|get rid of|turn off|forget)(?: all)?(?: of)?(?: the| my| that| this| those)? (timer|alarm)(s?)", t)
        if m:
            alarm = m[1] == "alarm"
            mine = lambda x: bool(x.get("alarm")) == alarm
            n = sum(1 for x in self.timers.list if mine(x))
            if n > 1 and not m[2]:
                return f"You've got {n} {m[1]}s set. Which one, or all of them?"
            self.timers.cancel(mine)
            return random.choice(["Cancelled.", "Done, it's off.", "Okay, gone."]) if n else f"There's no {m[1]} set."
        if re.fullmatch(r"snooze(?: it)?", t) and self.rang:
            self.timers.add(540, True, self.rang.get("label", ""))
            return "Okay, nine more minutes."
        if re.fullmatch(r"how (?:long|much time)(?: is| s)?(?: left)?(?: on)?(?: the| my)?(?: timer)?(?: left)?", t):
            with self.timers.lock:
                left = sorted(x["at"] - time.time() for x in self.timers.list if not x.get("alarm"))
            return f"{say_duration(left[0]).capitalize()} left." if left else "There's no timer running."
        return None

    def events(self, source, pause=0.35):
        """Apollo's reply as it comes in, with None whenever nothing has arrived for a moment (and every moment until it does)."""
        q = queue.Queue()

        def read():
            try:
                for ev in source:
                    q.put(ev)
                q.put(StopIteration)
            except Exception as e:
                q.put(e)

        threading.Thread(target=read, daemon=True).start()
        while True:
            try:
                ev = q.get(timeout=pause)
            except queue.Empty:
                yield None
                continue
            if ev is StopIteration:
                return
            if isinstance(ev, Exception):
                raise ev
            yield ev

    def ask(self, text, on_text=None, reply=False):
        """Speak Apollo's answer as it's written. Returns the full reply. reply: heard after its last answer, without "Hey Apollo"."""
        # talking nearby doesn't silence an alarm; stop, snooze, "I'm up" or its name does
        if self.timers.ringing and (not reply or re.search(r"\b(?:stop|snooze|off|quiet|shut up|awake|up|okay|ok|enough|cancel|thanks|thank you)\b", text.lower())):
            self.rang = self.timers.hush()
            if not re.search(r"\bsnooze\b", text.lower()) and len(text.split()) < 7:
                self.voice.stop()
                if 4 <= time.localtime().tm_hour < 12 and self.rang.get("alarm"):
                    self.offers.make("briefing")
                    self.voice.speak([random.choice(["Morning, Reg. Want your briefing?", "Morning. Want the rundown for today?"])])
                else:
                    self.voice.speak(["Okay, it's off."])
                return {"text": "", "instant": True}
        elif self.timers.ringing:
            return {"text": "", "ignored": True}
        if self.brake(text):
            return {"text": "", "instant": True}
        if self.bed.open:
            lines = self.bed.answer(text)
            if lines:
                self.voice.stop()
                if not self.bed.open and self.offers.recap_due():
                    self.offers.make("recap")
                    lines = lines[:-1] + ["Want a quick recap of today before you drop off?"]
                self.voice.speak(lines)
                return {"text": " ".join(lines), "instant": True}
        if NIGHT.match(re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", text.lower())).strip()) and not self.controlling:
            self.bedtime(text)
            return {"text": "", "instant": True}
        told = self.nudges.waiting
        self.nudges.heard()
        agreed = self.offers.answer(text)
        self.voice.stop()  # a new question cuts off whatever it was saying
        if agreed == "no":
            self.voice.speak([random.choice(["Night, Reg.", "Sleep well."] if night() else ["No worries.", "Fair enough.", "All good."])])
            return {"text": "", "instant": True}
        if agreed or BRIEF.search(text) or RECAP.search(text):
            return self.routine(agreed or ("briefing" if BRIEF.search(text) else "recap"), text, on_text)
        if told and OKAY.match(re.sub(r"[^\w ]", "", text.lower()).strip()):
            return {"text": "", "instant": True}  # "okay, thanks" to a reminder needs no answer
        if told:
            self.just_said = (self.nudges.words(told[0]), time.time())
        q = self.quick(text)
        self.rang = None
        if q is self.DEMO:
            self.timers.demo()
            return {"text": "(played the alarm)", "instant": True}
        if q is not None:
            if q:
                self.voice.speak([q])
            return {"text": q, "instant": True}
        said, self.just_said = self.just_said, None
        more = {"just_said": said[0]} if said and time.time() - said[1] < 90 else {}
        return self.answer(self.relay.ask(text, reply, **more), self.filler.kind(text), on_text)

    def routine(self, which, text, on_text=None):
        """The morning briefing or the night recap."""
        if which == "recap":
            self.offers.recap_given()
        return self.answer(self.relay.ask(text, routine=which, extra={"alarms_and_timers": self.timers.show()}), "look", on_text)

    def wrap_up(self, reply):
        """After answering him: anything he missed, and an offer of the night recap when it's getting late."""
        out = self.nudges.catch_up()
        if not out and not str(reply or "").rstrip().endswith("?") and self.offers.recap_due():
            self.offers.make("recap")
            out = [random.choice(["It's getting late, by the way. Want a quick recap of today?", "Want a quick recap before you call it a night?"])]
        if out:
            self.just_said = (" ".join(out), time.time())
        return out

    def goodbye(self, text):
        """He's leaving. Said straight away, unless he's taught Apollo what to say (then Apollo writes it)."""
        self.voice.stop()
        try:
            events = iter(self.relay.ask(text, leaving=True))
            first = next(events)
        except (OSError, ValueError, StopIteration):
            first = {"plain": True}
        missed = self.nudges.catch_up()
        if missed:
            self.voice.speak(["Before you go."] + missed)
        if (first.get("plain") or first.get("error")) and self.offers.recap_due():
            self.offers.make("recap")
            self.voice.speak([random.choice(["Night, Reg. Want a quick recap first?", "Before you go, want a quick recap of today?"])], wait=True)
            return self.voice.on_listen()
        if first.get("plain") or first.get("error"):
            late = "night" in text.lower() or time.localtime().tm_hour >= 22 or time.localtime().tm_hour < 5
            return self.voice.speak([random.choice(["Night, Reg.", "Sleep well.", "Night."] if late else ["See you.", "Bye, Reg.", "Catch you later.", "Laters."])])
        self.answer(itertools.chain([first], events), None)

    def prepare(self):
        """He's started talking: have his data loaded by the time he finishes."""
        try:
            self.relay.post("/prepare", {})
        except (OSError, ValueError):
            pass

    def feed(self, key, text, done, listen=False):
        """A reply being typed on a screen somewhere: say it as it grows. A new one replaces whatever was being said."""
        with self.feed_lock:
            if key != self.feed_id:
                if key in self.feed_old:
                    return
                self.voice.stop()
                self.feed_old.append(key)
                self.feed_id, self.feed_q = key, queue.Queue()
                source = iter(lambda q=self.feed_q: q.get(timeout=180), None)
                threading.Thread(target=self.follow, args=(source, listen), daemon=True).start()
                self.feed_ready.wait(2)
                self.feed_ready.clear()
            self.feed_q.put({"text": text, "done": done})
            if done:
                self.feed_q.put(None)

    def follow(self, source, listen):
        try:
            self.answer(source, None)
        except queue.Empty:  # it never finished: whatever was said was said
            pass
        if listen:  # the end of something he asked for out loud: he can answer it
            while self.voice.pending:
                time.sleep(0.05)
            self.voice.on_listen()

    def answer(self, source, kind, on_text=None):
        """Speak a reply that's still being written. kind picks what to say while waiting (None = say nothing)."""
        pieces, final = queue.Queue(), {"text": ""}
        self.voice.speak(iter(pieces.get, StopIteration))
        gen = self.voice.gen
        self.feed_ready.set()
        seen, sent, said_any, flushed = "", 0, False, False
        t0 = time.time()
        waiting = self.st.get("waiting", "on")
        fill_at, fills = 1e12 if waiting == "off" else t0 + Filler.WAIT.get(kind, 1e9) * (2 if waiting == "fewer" else 1), 0

        def push(whole, last=False):
            nonlocal seen, sent, said_any
            if not whole.startswith(seen[:sent]) or (sent and len(whole) < sent):  # a fresh start after a look-up ("Let me check." then the answer)
                sent = 0
            seen = whole
            done, rest = split_ready(whole[sent:], last)
            for d in done:
                if fills and not said_any and self.filler.repeats(d):
                    continue
                pieces.put(d)
                said_any = True
            sent = len(whole) - len(rest)
            if done:
                pieces.put(None)

        try:
            for ev in self.events(source):
                if ev is None:  # it's gone quiet, probably looking something up: say any finished sentence now
                    if self.voice.gen != gen:
                        continue
                    if not flushed:
                        if re.search(r"[.!?]\W*$", seen):
                            push(seen, True)
                        pieces.put(FLUSH)
                        flushed = True
                    if not said_any and time.time() >= fill_at and fills < 3:
                        pieces.put(self.filler.line("still" if fills else kind))
                        pieces.put(FLUSH)
                        fills += 1
                        fill_at = time.time() + 8
                    continue
                flushed = False
                if self.voice.gen != gen and not ev.get("done"):
                    continue  # told to stop: let Apollo finish quietly, so the chat is still saved
                if ev.get("thinking"):
                    if not said_any and not fills and waiting != "off":
                        pieces.put(self.filler.line("think"))
                        pieces.put(FLUSH)
                        fills, fill_at = 1, time.time() + 8
                elif ev.get("error"):
                    push("I've hit my Claude limit for now, so I can't answer that yet." if ev["error"] == "limit" else "Sorry, something went wrong there. Try me again.", True)
                    final["error"] = ev["error"]
                elif ev.get("ignored"):  # it wasn't talking to Apollo
                    final["ignored"] = True
                elif "text" in ev:
                    push(ev["text"], bool(ev.get("done")))
                    final["text"] = ev["text"]
                    final["asking"] = bool(ev.get("asking"))  # nothing else gets said on top of a question
                    if on_text:
                        on_text(ev["text"])
        except queue.Empty:
            pass
        except (OSError, ValueError) as e:
            log("couldn't reach Apollo:", e)
            final["error"] = "unreachable"
            pieces.put("I can't get through to my brain right now. Give it a minute and try again.")
        finally:
            pieces.put(StopIteration)
        final["text"] = TAG.sub("", final["text"])
        if self.voice.began > t0:
            final["first_sound"] = round(self.voice.began - t0, 1)
        return final


# ---------------------------------------------------------------- orders from this Pi
def serve(st, voice, brain, ears):
    token = st.get("token").encode()

    class H(BaseHTTPRequestHandler):
        timeout = 30

        def log_message(self, *a):
            pass

        def reply(self, code, body):
            b = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def allowed(self):
            got = (self.headers.get("Authorization") or "").removeprefix("Bearer ").strip().encode()
            if hmac.compare_digest(got, token) and not self.headers.get("Origin"):
                return True
            self.reply(401, {"error": "unauthorised"})
            return False

        def status(self):
            return {"volume": st.get("volume", 60), "talking": voice.talking, "voice": st.get("voice"), "output": st.get("output", "bluetooth"), "timers": len(brain.timers.list), "sound_gaps": voice.speaker.gaps, "internet_waits": voice.slow, "cut_short": voice.cut_short, "music": voice.speaker.music.status() if voice.speaker.music else None,
                    "ears": ears.status(), "voice_used": voice.usage.base, "voice_limit": voice.usage.limit, **({"problem": voice.speaker.problem} if voice.speaker.problem else {})}

        def do_GET(self):
            if self.allowed():
                self.reply(200, self.status()) if self.path == "/status" else self.reply(404, {"error": "not found"})

        def do_POST(self):
            if not self.allowed():
                return
            try:
                n = int(self.headers.get("Content-Length") or 0)
                b = json.loads(self.rfile.read(min(n, 100_000)) or b"{}")
                if self.path == "/stop":
                    brain.timers.hush()
                    voice.stop()
                    return self.reply(200, {"stopped": True})
                if self.path == "/control":  # Apollo has taken control of the PC, or finished
                    brain.control_until = time.time() + 25 * 60 if b.get("on") else 0
                    return self.reply(200, {"controlling": brain.controlling})
                if self.path == "/volume":
                    v = brain.volume(float(b["set"]) if "set" in b else st.get("volume", 60) + float(b.get("change", 0)))
                    return self.reply(200, {"volume": v})
                if self.path == "/music":
                    music = voice.speaker.music
                    if "set" in b or "change" in b:
                        music.volume(float(b["set"]) if "set" in b else music.volume() + float(b.get("change", 0)))
                    return self.reply(200, music.status())
                if self.path == "/output":
                    cards = [x for x in sound_cards() if x["out"]]
                    want = str(b.get("to", "")).strip().lower()
                    if want == "bluetooth":
                        st.set(output="bluetooth")
                    elif want:
                        hit = next((x for x in cards if want in ("wire", "wired", "usb") or want in f"{x['id']} {x['name']}".lower()), None)
                        if not hit:
                            return self.reply(200, {"error": f"Nothing called '{want}' is plugged in.", "plugged_in": [x["name"] for x in cards]})
                        set_levels(hit["id"], 60)
                        st.set(output=hit["id"])
                    return self.reply(200, {"output": st.get("output", "bluetooth"), "plugged_in": [f"{x['id']}: {x['name']}{' (has a mic)' if x['mic'] else ''}" for x in cards]})
                if self.path == "/mic":
                    return self.reply(200, ears.borrow_mic(lambda: mic_test(voice)))
                if self.path == "/ears":
                    if "on" in b:
                        ears.switch(bool(b["on"]))
                        time.sleep(0.3)
                    return self.reply(200, {**ears.status(), "heard": list(ears.heard)})
                if self.path == "/waiting":
                    want = str(b.get("set", "")).lower()
                    if want not in ("on", "off", "fewer"):
                        return self.reply(400, {"error": "off, on or fewer"})
                    st.set(waiting=want)
                    return self.reply(200, {"waiting_words": want})
                if self.path == "/nudge":
                    return self.reply(200, {"new": brain.nudges.add(b)})
                if self.path == "/speak_up":
                    want = str(b.get("set", "")).lower()
                    if want not in ("on", "off"):
                        return self.reply(400, {"error": "on or off"})
                    st.set(speak_up=want)
                    return self.reply(200, {"speaks_up": want, "note": "reminders he asks for are always said"})
                if self.path == "/focus":
                    f, do = brain.focus, b.get("action")
                    if do == "start":
                        return self.reply(200, f.start(str(b.get("mode") or "focus"), b.get("work"), b.get("rest"), b.get("rounds")))
                    if do == "stop":
                        return self.reply(200, {"stopped": bool(f.stop())})
                    if do == "save_mode":
                        return self.reply(200, f.keep_mode(str(b.get("mode") or ""), float(b.get("work") or 25), float(b.get("rest") if b.get("rest") is not None else 5), float(b.get("rounds") or 4)))
                    return self.reply(200, f.status())
                if self.path == "/alarm_sound":
                    which = str(b.get("which") or "").lower()
                    if which and which not in ALARMS:
                        return self.reply(400, {"error": f"the sounds are {', '.join(ALARMS)}"})
                    if b.get("keep") and which:
                        st.set(alarm_sound=which)
                    return self.reply(200, {"playing": brain.timers.demo(which), "chosen": st.get("alarm_sound", "classic"), "choices": list(ALARMS), "note": "It plays as soon as you stop talking. Say something like 'here you go' and nothing more: it hasn't been heard yet."})
                if self.path == "/voice":
                    return self.reply(200, brain.try_voice(str(b.get("name", ""))[:80], str(b.get("text", ""))[:400], bool(b.get("keep"))))
                if self.path == "/timer" and ("list" in b or "cancel" in b or "at" in b):
                    if "at" in b:
                        t = brain.timers.alarm(str(b["at"]), str(b.get("label") or ""))
                        return self.reply(200, {"alarm_set": time.strftime("%A %H:%M", time.localtime(t["at"])), "say_it_as": day_and_time(t["at"]), "id": t["id"]})
                    if "cancel" in b:
                        n = brain.timers.cancel(lambda t: b["cancel"] in ("all", t["id"]))
                        return self.reply(200, {"cancelled": n, "still_set": brain.timers.show()})
                    return self.reply(200, {"set": brain.timers.show()})
                if self.path == "/timer":
                    s = float(b.get("seconds", 0))
                    if not 1 <= s <= 86400:
                        return self.reply(400, {"error": "a timer can be 1 second to 24 hours"})
                    brain.timers.add(s)
                    return self.reply(200, {"timer": say_duration(s)})
                if self.path == "/sounds":  # "it's pronounced Redge"
                    word, like = str(b.get("word", "")).strip().lower()[:40], str(b.get("like", "")).strip()[:60]
                    if not re.fullmatch(r"[^\W\d_][\w' -]*", word):
                        return self.reply(400, {"error": "which word?"})
                    mine = {k: v for k, v in st.get("sounds", {}).items() if k != word}
                    if like:
                        mine[word] = like
                    st.set(sounds=mine)
                    return self.reply(200, {"word": word, "now_said_like": like or "the usual way"})
                if self.path == "/feed":
                    brain.feed(str(b["id"]), str(b.get("text", ""))[:4000], bool(b.get("done")), bool(b.get("listen")))
                    return self.reply(200, {"ok": True})
                text = str(b.get("text", "")).strip()[:4000]
                if self.path in ("/say", "/ask") and not text:
                    return self.reply(400, {"error": "nothing to say"})
                if self.path == "/say":
                    voice.speak([p for p in split_ready(text, True)[0]], wait=bool(b.get("wait")))
                    return self.reply(200, {"ok": not voice.speaker.problem, **self.status()})
                if self.path == "/ask":
                    return self.reply(200, brain.ask(text))
                self.reply(404, {"error": "not found"})
            except (ValueError, KeyError, TypeError) as e:
                self.reply(400, {"error": str(e)})
            except BrokenPipeError:
                pass

    srv = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("VOICE_SPEAKER_PORT", 4518))), H)
    srv.daemon_threads = True
    return srv


def self_update(voice, ears):
    """Every 10 minutes, when quiet: if GitHub has a newer version of this folder, restart onto it."""
    here = os.path.dirname(os.path.abspath(__file__))
    git = lambda *a: subprocess.run(["git", "-C", here, *a], capture_output=True, text=True, timeout=60, check=True).stdout.strip()
    while True:
        time.sleep(600)
        try:
            git("fetch", "-q", "origin", "main")
            if voice.talking or ears.busy() or git("diff", "--name-only", "HEAD", "origin/main", "--", ".") == "":
                continue
            git("merge", "--ff-only", "-q", "origin/main")
            log("updated: restarting")
            os.kill(os.getpid(), signal.SIGTERM)
        except (OSError, subprocess.SubprocessError) as e:
            log("self-update failed:", str(e)[:120])


def main():
    st = Settings()
    if len(st.get("token") or "") < 24 or not st.get("key"):
        sys.exit("config.json is missing its token or Azure key: run voice/setup.sh again")
    if not st.get("classic_alarm"):  # the one he chose, 29 Dec
        st.set(alarm_sound="classic", classic_alarm=True)
    relay = Relay(st)
    voice = Voice(st, relay)
    brain = Brain(st, voice, relay)
    ears = Ears(st, voice, brain, sound_cards, set_levels, Clip, RATE)
    brain.nudges.busy = lambda: ears.answering > 0 or time.time() < ears.reply_until or bool(brain.timers.ringing) or brain.controlling
    music = voice.speaker.music = Music(st, voice.speaker, HOME, log)
    music.quiet = lambda: voice.talking or voice.hearing or ears.answering > 0 or time.time() < ears.reply_until or bool(brain.timers.ringing)
    srv = serve(st, voice, brain, ears)
    if os.environ.get("APOLLO_AUTO_UPDATE") == "1":
        threading.Thread(target=self_update, args=(voice, ears), daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: (voice.speaker.cut(), music.close(), os._exit(0)))
    log(f"Apollo's voice is ready: {st.get('voice')}, volume {st.get('volume', 60)}")
    srv.serve_forever()


VOICES = [("en-US-JaneNeural", "Jane, the one you chose (free)"), ("en-US-Jane:DragonHDLatestNeural", "Jane HD"), ("en-US-Ava:DragonHDLatestNeural", "Ava HD"),
          ("en-US-Emma2:DragonHDLatestNeural", "Emma HD, made for chatting"), ("en-US-Andrew2:DragonHDLatestNeural", "Andrew HD, made for chatting")]
TRYOUT = "Oh, nice one! Honestly, I didn't think you'd finish that today. So… what's next? You've still got a bit of maths, but, I mean, it can wait till tomorrow."


BRIEF = re.compile(r"\b(?:morning|daily|my) (?:brief(?:ing)?|rundown)\b|^\W*(?:hey apollo\W+)?brief me\b", re.I)
RECAP = re.compile(r"\b(?:night|nightly|evening|daily|day'?s|quick) recap\b|\brecap (?:of )?(?:my|the|today)", re.I)
OKAY = re.compile(r"^(?:(?:ok|okay|thanks|thank you|cheers|got it|will do|alright|all right|yep|yeah|yes|nice one|noted|sound|perfect|great|cool|apollo|mate|on it)(?: |$))+$")


def command(args):
    """apollo ask "..." | say "..." | stop | volume 40 | status   (used by the `apollo` command)"""
    st = Settings()
    verb, rest = (args[0] if args else "help"), " ".join(args[1:])
    if verb == "chat":
        print("Type to Apollo and it answers out loud. Press Enter on an empty line to leave.")
        while True:
            try:
                line = input("\nyou> ").strip()
            except (EOFError, KeyboardInterrupt):
                line = ""
            if not line:
                return
            command(["ask", line])
    if verb == "tones":
        have = "Same line, different tones. Listen out for which ones sound natural."
        command(["say", have])
        for t in TONES:
            print(f"[{t}]")
            command(["say", f"[{t}] Right, that's sorted. You've got nothing on tonight, so… fancy an early finish?"])
        return
    if verb == "alarm":
        verb = "alarm_sound"
    if verb in ("voices", "voice"):
        send = lambda b: json.load(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{os.environ.get('VOICE_SPEAKER_PORT', 4518)}/voice", json.dumps(b).encode(), {"Authorization": f"Bearer {st.get('token')}", "Content-Type": "application/json"}), timeout=90))
        if verb == "voice" and not (rest.isdigit() and 1 <= int(rest) <= len(VOICES)):
            return print("Pick one by its number, like:  apollo voice 2\nHear them all with:  apollo voices")
        for n, (name, what) in enumerate(VOICES, 1):
            if verb == "voice" and n != int(rest):
                continue
            print(f"{n}. {what}{'   <- using this now' if name == st.get('voice') else ''}", flush=True)
            out = send({"name": name, "text": "Okay, this is me now." if verb == "voice" else TRYOUT})
            if out.get("error"):
                print("   ", out["error"])
            elif verb == "voice":
                send({"name": name, "keep": True})
                print("Saved.")
        return
    body = {"ask": {"text": rest}, "say": {"text": rest, "wait": True}, "stop": {}, "output": {"to": rest}, "mic": {}, "alarm_sound": {"which": rest, "keep": True} if rest else {}, "ears": {"on": rest == "on"} if rest in ("on", "off") else {}}.get(verb)
    if verb == "volume":
        body = {"change" if rest[:1] in "+-" else "set": float(rest)} if rest else None
    if verb not in ("alarm_sound", "ask", "say", "stop", "volume", "status", "output", "mic", "ears") or (verb in ("ask", "say") and not rest):
        return print('apollo chat            type to Apollo, it answers out loud\napollo ask "..."      one question\napollo say "..."      speak a line\napollo stop            stop talking\napollo volume 40       set the volume (or +10, -10)\napollo output          where the sound goes (apollo output controller / bluetooth)\napollo mic             test the plugged-in mic\napollo ears on         listen for "Hey Apollo" (apollo ears off to stop, apollo ears to see what it heard)\napollo alarm           hear the alarm sound (apollo alarm classic / bells / morning to change it)\napollo voices          hear the voices to choose from (apollo voice 2 to pick one)\napollo status')
    url = f"http://127.0.0.1:{os.environ.get('VOICE_SPEAKER_PORT', 4518)}/{'status' if body is None else verb}"
    req = urllib.request.Request(url, None if body is None else json.dumps(body).encode(), {"Authorization": f"Bearer {st.get('token')}", "Content-Type": "application/json"})
    t = time.time()
    if verb == "mic":
        print("Recording for 6 seconds: talk now. Then it plays back.")
    try:
        with urllib.request.urlopen(req, timeout=240) as r:
            out = json.load(r)
    except urllib.error.URLError as e:
        return print("Apollo's voice service isn't answering:", e.reason, "\nCheck it with: sudo systemctl status apollo-voice")
    if verb == "ask":
        print(f"apollo> {out.get('text') or out.get('error') or '(done)'}   [{'instant' if out.get('instant') else (f"started talking after {out['first_sound']}s, " if 'first_sound' in out else '') + f'answer finished at {time.time() - t:.1f}s'}]")
    elif verb == "ears":
        was = ""
        while rest == "on" and re.match(r"off|installing|downloading|unpacking|getting ready", out["state"]) and not out.get("problem"):
            if out["state"] != was:  # the first time, it fetches about 500 MB
                was = out["state"]
                print(f"\r{was:<60}", end="", flush=True)
            time.sleep(1)
            with urllib.request.urlopen(urllib.request.Request(url, b"{}", req.headers), timeout=30) as r:
                out = json.load(r)
        print(("\r" if was else "") + f"{out['state'][:1].upper() + out['state'][1:]:<60}")
        if out.get("problem"):
            print("Problem:", out["problem"])
        for h in out.get("heard", []):
            print(f"  {h['at']}  {h['heard']}")
    else:
        print(json.dumps(out, indent=2))


if __name__ == "__main__":
    command(sys.argv[2:]) if sys.argv[1:2] == ["cmd"] else main()
