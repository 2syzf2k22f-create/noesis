"""The parts of Apollo that start a conversation instead of waiting for one: nudges, offers and focus sessions."""
import random, re, threading, time

YES = re.compile(r"^(?:(?:yes|yeah|yep|yup|sure|ok|okay|go on|go ahead|go for it|please|alright|all right|do it|why not|definitely|sounds good|hit me|let s hear it|give it to me|i do|i would|then|apollo|mate|thanks|quickly|quick one)(?: |$))+$")
NO = re.compile(r"^(?:(?:no|nope|nah|not now|not today|not right now|i m good|i m alright|i m okay|leave it|skip it|maybe later|later|don t bother|no need|never mind|thanks|thank you|apollo|mate)(?: |$))+$")


def plain(t):
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", t.lower())).strip()


def night(t=None):
    h, m = time.localtime(t)[3:5]
    return h >= 22 or h < 3 or (h == 21 and m >= 30)


class Nudges:
    """Says things without being asked. A reminder counts as heard only if he answers, or next speaks to Apollo and gets told then."""
    WAIT = 25  # seconds to see if he's there

    def __init__(self, st, voice, chime, clock):
        self.st, self.voice, self.chime, self.clock = st, voice, chime, clock
        self.lock = threading.RLock()
        self.queue = []
        self.pending = st.get("nudges", [])  # said to an empty room, or held back: for when he's next here
        self.waiting = None  # just said: (nudge, when he'll be taken as not there)
        self.busy = lambda: False  # he's in the middle of a conversation (set by main)
        self.focus = None
        threading.Thread(target=self.loop, daemon=True).start()

    def save(self):
        self.st.set(nudges=self.pending)

    def add(self, n):
        """n: {key, text, must, urgent, until (ms)}. True if it's new."""
        with self.lock:
            now = time.time()
            seen = {k: t for k, t in self.st.get("nudged", {}).items() if now - t < 3 * 86400}
            key = str(n["key"])[:240]
            if key in seen or (self.st.get("speak_up", "on") == "off" and not n.get("must")):
                return False
            seen[key] = now
            self.st.set(nudged=seen)
            self.queue.append({"key": key, "text": str(n["text"])[:300], "must": bool(n.get("must")), "urgent": bool(n.get("urgent")), "until": float(n.get("until") or 0) / 1000 or now + 3600, "at": now})
            return True

    def words(self, n):
        return f"Reminder for you, Reg: {n['text'].rstrip('.')}." if n["must"] else n["text"]

    def loop(self):
        while True:
            time.sleep(0.3)
            try:
                self.step()
            except Exception as e:
                print("nudges:", repr(e), flush=True)

    def step(self):
        now = time.time()
        with self.lock:
            if self.waiting and now > self.waiting[1] and not self.voice.hearing:
                n, self.waiting = self.waiting[0], None  # nobody answered
                if n["must"] or n["until"] > now:
                    self.pending.append(n)
                    self.save()
            if not self.queue or self.waiting or self.voice.pending or self.voice.hearing or self.busy():
                return
            i = 0
            if self.focus and self.focus.working():  # only what he asked for, and goals, get through while he's working
                i = next((k for k, n in enumerate(self.queue) if n["must"] or n["urgent"]), None)
                if i is None:
                    self.queue = [n for n in self.queue if n["until"] > now]
                    return
            n = self.queue.pop(i)
            if n["until"] < now and not n["must"]:
                return
            self.waiting = (n, now + 120)
        self.voice.speak([self.chime(), self.words(n)], wait=True)
        self.voice.on_listen()
        with self.lock:
            if self.waiting:
                self.waiting = (n, time.time() + self.WAIT)

    def heard(self):
        """He said something to Apollo, so he's here: whatever was just said counts as heard."""
        with self.lock:
            self.waiting = None

    def catch_up(self):
        """What he missed, to say after answering him."""
        with self.lock:
            now = time.time()
            left = [n for n in self.pending if n["must"] or n["until"] > now]
            if self.pending:
                self.pending = []
                self.save()
        if not left:
            return []
        must = [n for n in left if n["must"]]
        out = [f"Oh, and at {self.clock(n['at'])} you wanted reminding: {n['text'].rstrip('.')}." for n in must[:4]]
        other = [n for n in left if not n["must"]][-2:]
        return out + [("Also, " if out else "By the way, ") + re.sub(r"^(?:Heads up|Just so you know), ", "", n["text"]) for n in other]


class Offers:
    """Yes-or-no questions Apollo asks by itself: the morning briefing, the night recap."""
    def __init__(self, st):
        self.st, self.open = st, None

    def make(self, what):
        self.open = (what, time.time() + 60)

    def answer(self, text):
        """What he's just agreed to, "no" if he turned it down, or None if he said something else."""
        was, self.open = self.open, None
        if not was or time.time() > was[1]:
            return None
        t = plain(text)
        return was[0] if YES.match(t) else "no" if NO.match(t) else None

    def recap_due(self):
        """Once a night, when it's getting late."""
        day = time.strftime("%Y-%m-%d", time.localtime(time.time() - 4 * 3600))
        if not night() or self.st.get("recap_offered") == day:
            return False
        self.st.set(recap_offered=day)
        return True

    def recap_given(self):
        self.st.set(recap_offered=time.strftime("%Y-%m-%d", time.localtime(time.time() - 4 * 3600)))


NIGHT = re.compile(r"^(?:(?:ok|okay|right|well|so|alright|all right|cool|thanks|thank you|cheers|yeah|um|uh) )*(?:(?:good ?night|night night|nighty? night|night)(?: (?:apollo|a ?polo|apolo|mate|then|now|for now|everyone|see you tomorrow|(?:i m|im) (?:off|going) to (?:bed|sleep)))*|(?:i m|im|i am|i think i m|i ll be)(?: just)?(?: going| off| heading| gonna go| about to go| go)(?: off)?(?: now)? to (?:bed|sleep)(?: now| then| apollo| good ?night| night)*|(?:i m|im|i am) (?:turning in|calling it a night)|(?:it s )?(?:time for|off to) bed(?: now| then| apollo)*|bed ?time(?: routine)?|(?:start|run|do) (?:my |the )?(?:bed ?time|night) routine)$")


class Bedtime:
    """Good night: tomorrow's alarm and the PC settled in one question. Worked out here, so there's no wait."""
    def __init__(self, st, timers, relay, wake_time, duration, clock, day_and_time):
        self.st, self.timers, self.relay, self.wake_time, self.duration, self.clock, self.day_and_time = st, timers, relay, wake_time, duration, clock, day_and_time
        self.open = None  # what's been asked, until he answers

    @staticmethod
    def morning(now=None):
        """The morning that's coming, as a struct_time at noon."""
        now = now or time.time()
        n = time.localtime(now)
        return time.localtime(time.mktime((n.tm_year, n.tm_mon, n.tm_mday + (0 if n.tm_hour < 5 else 1), 12, 0, 0, 0, 0, -1)))

    def usual(self, school=None):
        """The time he most often has for this kind of day (the newest wins a tie), as when it would next go off."""
        day = self.morning()
        early = [x for x in self.st.get("alarm_times", []) if (x["day"] < 5) == (day.tm_wday < 5)]
        if day.tm_wday < 5 and school is not None:  # a weekday in the holidays isn't a school day
            early = [x for x in early if x.get("school") in (None, school)]
        if not early:
            return None
        early = early[-12:]
        best = max({x["hm"] for x in early}, key=lambda hm: (sum(1 for x in early if x["hm"] == hm), max(i for i, x in enumerate(early) if x["hm"] == hm)))
        h, m = map(int, best.split(":"))
        return time.mktime((day.tm_year, day.tm_mon, day.tm_mday, h, m, 0, 0, 0, -1))

    def set_already(self):
        end = time.mktime(self.morning()) + 3600
        with self.timers.lock:
            mine = sorted(t["at"] for t in self.timers.list if t.get("alarm") and t["at"] < end)
        return mine[0] if mine else None

    def start(self, know):
        """What to say to "good night". know: from Apollo (is the PC on, what's tomorrow)."""
        hi = random.choice(["Night, Reg.", "Alright, bedtime.", "Okay, winding down."])
        due = [h for h in know.get("due") or []]
        out = [hi]
        if due:
            name = due[0]["title"] if len(due[0]["title"]) < 50 else f"your {due[0]['subject']} homework"
            out.append(f"Just so you know, {name} is due tomorrow and it isn't ticked off yet." if len(due) == 1 else f"Just so you know, there are {len(due)} bits of homework due tomorrow that aren't ticked off yet.")
        first = know.get("first")
        already, pc = self.set_already(), bool(know.get("pc_on"))
        usual = None if already else self.usual(know.get("school"))
        self.open = {"usual": usual, "pc": pc, "school": know.get("school"), "until": time.time() + 90, "stage": "pc" if already else "alarm"}
        if already:
            line = f"Your alarm's set for {self.clock(already)}."
            if not pc:
                self.open = None
                return out + [line, "Sleep well."] if len(out) == 1 else out + [line]
            return out + [f"{line} Shall I put your PC to sleep?"]
        if usual:
            return out + [f"Want your usual alarm, {self.clock(usual)}{', and your PC put to sleep' if pc else ''}?"]
        lead = f"First thing's {first['what']} at {self.clock(time.mktime(time.strptime('2026-01-01 ' + first['at'], '%Y-%m-%d %H:%M')))}. " if first and first.get("at") else ""
        return out + [f"{lead}What time do you want your alarm?"]

    def when(self, t):
        """A time in his answer: "seven", "make it half seven", "ten minutes later than usual"."""
        o = self.open
        m = re.search(r"\b(later|earlier|before|after)\b", t)
        if m and o["usual"] and self.duration(t):
            return o["usual"] + self.duration(t) * (1 if m[1] in ("later", "after") else -1)
        core = re.sub(r"\b(?:and|but|then) (?:put|leave|keep|turn|yeah|yes|sleep|the pc|my pc).*$", "", t)
        core = re.sub(r"\b(?:yes|yeah|yep|no|nope|nah|actually|um|uh|er|well|so|okay|ok|please|thanks|make it|can you|could you|do it|do|set it|set an alarm|set my alarm|set one|set|change it|put it|let s say|let s do|let s go|say|maybe|just|i ll have|i want|i d like|it|instead|tomorrow|morning|in the|alarm|an|for|at|about|around|like|apollo|mate|to be|then|now)\b", " ", core.replace("o clock", " ")) if not re.search(r"\b(?:to|past)\b", core) else re.sub(r"\b(?:yes|yeah|yep|no|nope|actually|um|uh|well|okay|ok|please|make it|can you|set it|set an alarm|set|change it|let s say|let s do|maybe|just|i want|it|instead|tomorrow|morning|in the|alarm|for|at|about|around|apollo|mate|then|now)\b", " ", core)
        core = re.sub(r"\s+", " ", core).strip()
        try:
            return self.wake_time(f"wake me up at {core}") if core else None
        except (ValueError, OverflowError, KeyError):
            return None

    def answer(self, text):
        """What he said back. The lines to say, or None if it's about something else."""
        o = self.open
        if not o or time.time() > o["until"]:
            self.open = None
            return None
        t = re.sub(r"\s+", " ", re.sub(r"[^\w\s:.]", " ", text.lower())).strip(" .")
        p = plain(text)
        keep_pc = re.search(r"\b(?:leave|keep) (?:the |my )?(?:pc|computer)(?: on)?\b|\bnot (?:the |my )?(?:pc|computer)\b|\bdon t .{0,20}(?:pc|computer)\b|\bjust the alarm\b|\bonly the alarm\b|\bpc (?:can )?stays? on\b", p)
        no_alarm = re.search(r"\bno alarm\b|\bdon t (?:need|want|set|bother with) (?:an |the |my )?alarm\b|\bwithout (?:an )?alarm\b|\b(?:lie|lay|sleep) in\b|\b(?:just|only) (?:the |my |put the |put my )?(?:pc|computer)\b", p)
        yes, no = bool(YES.match(p)) or bool(re.match(r"^(?:yes|yeah|yep|yup|sure|ok|okay|please|go on|both|usual|the usual|same)\b", p)), bool(NO.match(p))
        if o["stage"] == "pc":
            keep_pc = keep_pc or re.search(r"\b(?:leave|keep) it\b|^(?:no|nope|nah)\b", p)
            if not yes and not no and not keep_pc:
                self.open = None
                return None
            self.open = None
            return [self.sleep_pc() if yes and not keep_pc else "Okay, I'll leave it on.", self.night()]
        at = None if no_alarm else self.when(t)
        if not at and not no_alarm and yes and o["usual"]:
            at = o["usual"]
        if not at and yes and not no_alarm:  # "yes" to "what time?"
            return ["What time?"]
        if not at and not no_alarm and not no and not keep_pc:
            self.open = None
            return None
        said = []
        if at:
            self.timers.add(at - time.time(), True, school=o["school"])
            said.append(f"{random.choice(['Done', 'Okay', 'Sorted'])}, {self.day_and_time(at)}.")
        elif no_alarm or no:
            said.append("Okay, no alarm.")
        if o["pc"] and not no and not keep_pc:
            if o["usual"] or no_alarm:  # he was asked about both at once
                said.append(self.sleep_pc())
            else:
                self.open = {**o, "stage": "pc", "until": time.time() + 60}
                return said + ["Shall I put your PC to sleep too?"]
        self.open = {**o, "pc": False, "until": time.time() + 30} if no else None  # "no… make it eight"
        return said + [self.night()]

    def sleep_pc(self):
        def go():
            try:
                self.relay.post("/control", {"do": "power", "how": "sleep"})
            except (OSError, ValueError):
                pass
        threading.Thread(target=go, daemon=True).start()
        return "PC's going to sleep."

    def night(self):
        return random.choice(["Night, Reg.", "Sleep well.", "Night."])


BUILT_IN = {"focus": [25, 5, 4], "deep work": [50, 10, 3], "light": [15, 5, 4]}


class Focus:
    """Timed work and breaks, said out loud. Kept on the Pi, so a restart doesn't lose a session."""
    def __init__(self, st, voice, chime, minutes, clock):
        self.st, self.voice, self.chime, self.minutes, self.clock = st, voice, chime, minutes, clock
        self.lock = threading.RLock()
        self.now = st.get("focus")
        threading.Thread(target=self.loop, daemon=True).start()

    def modes(self):
        return {**BUILT_IN, **self.st.get("focus_modes", {})}

    def keep_mode(self, name, work, rest, rounds):
        name = plain(name)[:30]
        if not name or not 5 <= work <= 180 or not 0 <= rest <= 60 or not 1 <= rounds <= 12:
            return {"error": "work is 5 to 180 minutes, breaks up to 60, 1 to 12 rounds"}
        self.st.set(focus_modes={**self.st.get("focus_modes", {}), name: [int(work), int(rest), int(rounds)]})
        return {"saved": name, "modes": self.modes()}

    def start(self, mode="focus", work=None, rest=None, rounds=None):
        mode = plain(mode or "focus") or "focus"
        base = self.modes().get(mode) or next((v for k, v in self.modes().items() if k in mode or mode in k), BUILT_IN["focus"])
        w, r, n = int(work or base[0]), int(base[1] if rest is None else rest), int(rounds or (1 if work and work > 60 else base[2]))
        w, r, n = max(5, min(180, w)), max(0, min(60, r)), max(1, min(12, n))
        with self.lock:
            self.now = {"mode": mode, "work": w, "rest": r, "rounds": n, "round": 1, "phase": "work", "ends": time.time() + w * 60, "warned": False}
            self.st.set(focus=self.now)
        return self.status()

    def stop(self):
        with self.lock:
            was, self.now = self.now, None
            self.st.set(focus=None)
        return was

    def working(self):
        f = self.now
        return bool(f and f["phase"] == "work")

    def left(self):
        f = self.now
        if not f:
            return None
        m = max(1, round((f["ends"] - time.time()) / 60))
        t = f"About {self.minutes(m * 60)} left"
        if f["phase"] == "rest":
            return f"{t} of your break."
        more = f["rounds"] - f["round"]
        return f"{t}" + (f", then a {f['rest']} minute break." if more and f["rest"] else ", and that's the last one." if f["rounds"] > 1 else ".")

    def status(self):
        f = self.now
        return {"modes": {k: dict(zip(("work", "break", "rounds"), v)) for k, v in self.modes().items()}, "session": None if not f else {"mode": f["mode"], "phase": "working" if f["phase"] == "work" else "on a break", "round": f"{f['round']} of {f['rounds']}", "minutes_each": f["work"], "break_minutes": f["rest"], "left": self.left()}}

    def loop(self):
        while True:
            time.sleep(0.5)
            try:
                line = self.step(time.time())
                if line:
                    self.voice.speak([self.chime(), line])
            except Exception as e:
                print("focus:", repr(e), flush=True)

    def step(self, now):
        with self.lock:
            f = self.now
            if not f:
                return None
            if f["phase"] == "work" and not f["warned"] and f["work"] >= 20 and 0 < f["ends"] - now <= 300:
                f["warned"] = True
                self.st.set(focus=f)
                return "Five minutes left on this one."
            if now < f["ends"]:
                return None
            if now - f["ends"] > 600:  # the Pi was off
                self.now = None
                self.st.set(focus=None)
                return None
            if f["phase"] == "work":
                if f["round"] >= f["rounds"]:
                    self.now = None
                    self.st.set(focus=None)
                    return "And that's you done. Nice work." if f["rounds"] == 1 else f"That's all {f['rounds']} rounds done. Nice work, Reg."
                if f["rest"]:
                    f.update(phase="rest", ends=now + f["rest"] * 60)
                    self.st.set(focus=f)
                    return f"That's {f['work']} minutes done. Take {f['rest']}."
            f.update(phase="work", round=f["round"] + 1, ends=now + f["work"] * 60, warned=False)
            self.st.set(focus=f)
            return f"Right, back to it. {f['work']} minutes." + (" Last one." if f["round"] == f["rounds"] else "")
