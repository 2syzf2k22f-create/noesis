"""Music on Apollo's speaker: the Pi shows up as an AirPlay speaker called Apollo (shairport-sync does that part), and what's sent to it is
mixed with Apollo's voice. While music's on, this holds the speaker and Apollo talks through it; the rest of the time it stays out of the way."""
import collections, os, shutil, subprocess, threading, time
import numpy as np

IN, OUT = 44100, 48000
STEP = OUT // 50            # 20 ms at a time
CUSHION = 0.45              # seconds of music kept in hand
TAPS, PHASES = 32, 512


def _table():
    t = (np.arange(TAPS) - TAPS // 2 + 1)[None, :] - (np.arange(PHASES + 1) / PHASES)[:, None]
    w = np.cos(np.pi * t / TAPS) ** 2 * (np.abs(t) < TAPS / 2)
    h = np.sinc(t * 0.95) * 0.95 * w
    return (h / h.sum(1, keepdims=True)).astype(np.float32)


class Music:
    def __init__(self, st, speaker, home, log=print):
        self.st, self.speaker, self.home, self.log = st, speaker, home, log
        self.lock = threading.Lock()
        self.buf, self.pos = np.zeros((0, 2), np.float32), 0.0
        self.came = 0                      # when music last arrived
        self.voice, self.left = collections.deque(), 0   # Apollo's own words, waiting to be mixed in
        self.running, self.until, self.proc, self.receiver = False, 0, None, None
        self.level = 1.0                   # where the dip has got to
        self.quiet = lambda: False         # should it be turned down at the moment?
        self.table = _table()
        threading.Thread(target=self.receive, daemon=True).start()
        threading.Thread(target=self.mix, daemon=True).start()

    # ---- what the rest of the program asks
    @property
    def ready(self):
        return bool(self.receiver and self.receiver.poll() is None)

    @property
    def playing(self):
        return self.running and time.time() - self.came < 2

    def volume(self, value=None):
        if value is not None:
            self.st.set(music=int(max(0, min(100, value))))
        return self.st.get("music", 60)

    def status(self):
        return {"ready": self.ready, "playing": self.playing, "volume": self.volume()}

    # ---- Apollo talking over it
    def say(self, s):
        if not self.running:
            raise OSError("the music let go of the speaker")
        with self.lock:
            self.voice.append(s.astype(np.float32))
            self.left += len(s)

    def hush(self):
        with self.lock:
            self.voice.clear()
            self.left = 0

    # ---- the AirPlay side
    def receive(self):
        while True:
            exe = os.environ.get("APOLLO_AIRPLAY") or shutil.which("shairport-sync")
            if not exe or self.st.get("airplay") == "off":
                time.sleep(20)
                continue
            conf = f"{self.home}/airplay.conf"
            try:
                with open(conf, "w") as f:   # its own ports: the copy that comes with the package may be running too
                    f.write('general = { name = "Apollo"; port = 5010; udp_port_base = 6010; udp_port_range = 30; output_backend = "stdout"; volume_range_db = 45; };\n'
                            'sessioncontrol = { allow_session_interruption = "yes"; session_timeout = 20; };\n')
                p = self.receiver = subprocess.Popen([exe, "-u", "-c", conf], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                said = collections.deque(maxlen=5)
                threading.Thread(target=lambda: said.extend(p.stderr), daemon=True).start()
                self.log("AirPlay: ready, as Apollo")
                odd = b""
                while True:
                    b = p.stdout.read1(16384)
                    if not b:
                        break
                    b, odd = odd + b, b""
                    if len(b) % 4:
                        b, odd = b[:-(len(b) % 4)], b[-(len(b) % 4):]
                    self.take(np.frombuffer(b, "<i2").reshape(-1, 2).astype(np.float32))
                p.wait(timeout=5)
                self.log("AirPlay stopped:", b" ".join(said).decode(errors="replace")[-300:])
            except (OSError, subprocess.SubprocessError) as e:
                self.log("AirPlay:", repr(e))
            time.sleep(10)

    def take(self, x):
        with self.lock:
            if not self.running and not len(self.buf) and not np.any(x):
                return                     # silence before the first note doesn't need the speaker
            self.came = time.time()
            self.buf = np.concatenate([self.buf, x])
            most = int(IN * 2.5)
            if len(self.buf) > most:       # nobody's taking it (the speaker's off): keep the newest
                self.buf, self.pos = self.buf[-int(IN * CUSHION):], 0.0

    def next(self, n):
        """n frames at the speaker's rate, or None if there isn't enough yet. Runs a hair fast or slow to stay level with the sender's clock."""
        have = (len(self.buf) - self.pos) / IN
        step = IN / OUT * (1 + max(-0.002, min(0.002, (have - CUSHION) * 0.01)))
        need = int(self.pos + n * step) + TAPS + 1
        if need > len(self.buf):
            return None
        at = self.pos + np.arange(n) * step
        i = at.astype(np.int64)
        phase = ((at - i) * PHASES + 0.5).astype(np.int64)
        out = np.einsum("nt,ntc->nc", self.table[phase], self.buf[i[:, None] + np.arange(TAPS)])
        end = self.pos + n * step
        self.buf, self.pos = self.buf[int(end):], end - int(end)
        return out

    # ---- the speaker
    def mix(self):
        while True:
            time.sleep(0.03)
            with self.lock:
                enough = len(self.buf) > IN * CUSHION
            if not enough:
                continue
            with self.speaker.turn:
                if self.speaker.using:     # Apollo's mid-sentence: it joins in as soon as that's done
                    continue
                self.running = True
            try:
                self.hold()
            except OSError as e:
                self.log("music lost the speaker:", e)
                with self.lock:
                    self.buf, self.pos = self.buf[:0], 0.0
                time.sleep(3)
            finally:
                self.running = False
                self.hush()

    def hold(self):
        cmd, wide, stereo = self.speaker.music_cmd()
        p = None
        for again in (False, True):
            p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            threading.Thread(target=self.speaker.watch, args=(p,), daemon=True).start()
            time.sleep(0.25)
            if p.poll() is None:
                break
            if again:
                raise OSError("the speaker isn't there")
            self.speaker.connect()
        self.proc, self.until, filling, idle = p, time.time(), True, 0
        lead = 0.7 if "bluealsa" in " ".join(cmd) else 0.35
        heard, heard_at = [], 0            # for its ears: what the speaker is playing, a tenth of a second at a time
        self.level = 1.0
        try:
            while True:
                wait = self.until - time.time() - lead
                if wait > 0:
                    time.sleep(min(wait, 0.05))
                    if wait > 0.05:
                        continue
                with self.lock:
                    if filling and len(self.buf) > IN * CUSHION:
                        filling = False
                        self.buf, self.pos = self.buf[-int(IN * CUSHION):], 0.0
                    x = None if filling else self.next(STEP)
                    if x is None:
                        filling = True
                        x = np.zeros((STEP, 2), np.float32)
                        idle += 1
                    else:
                        idle = 0
                    v = np.zeros(STEP, np.float32)
                    n = 0
                    while n < STEP and self.voice:
                        s = self.voice[0]
                        k = min(STEP - n, len(s))
                        v[n:n + k] = s[:k]
                        n += k
                        self.left -= k
                        if k == len(s):
                            self.voice.popleft()
                        else:
                            self.voice[0] = s[k:]
                    if idle > 150 and not self.left and not self.speaker.mixed:   # three seconds of nothing: give the speaker back
                        self.buf, self.pos = self.buf[:0], 0.0
                        with_nothing = True
                    else:
                        with_nothing = False
                if with_nothing:
                    with self.speaker.turn:
                        if not self.speaker.mixed:
                            self.running = False
                            break
                    continue
                low = 0.16 if n or self.quiet() else 1.0
                was, self.level = self.level, self.level + max(-0.14, min(0.03, low - self.level))   # down fast, back up gently
                x *= (np.linspace(was, self.level, STEP, dtype=np.float32) * (self.volume() / 100) ** 1.7)[:, None]
                mixed = np.clip(x + v[:, None], -32000, 32000)
                mono = mixed.mean(1)
                now = max(self.until, time.time())
                if not heard:
                    heard_at = now
                heard.append(mono)
                if len(heard) == 5:
                    self.speaker.played.append((heard_at, np.concatenate(heard).astype("<i2")))
                    heard = []
                out = np.zeros((STEP, wide), "<i2")
                if stereo:
                    out[:, :2] = mixed
                else:
                    out[:, :] = mono[:, None]
                p.stdin.write(out.tobytes())
                p.stdin.flush()
                self.until = now + STEP / OUT
        finally:
            self.proc = None
            try:
                p.stdin.close()
                p.wait(timeout=5)
            except (OSError, subprocess.TimeoutExpired):
                p.kill()

    def close(self):
        for p in (self.receiver, self.proc):
            if p and p.poll() is None:
                p.kill()
