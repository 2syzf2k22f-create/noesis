// The stops in Windows apps: the same ones as in the browser (its src/drive-guard.js). Spending money, sending or posting,
// deleting, installing and signing in always need another yes from Reg; so does running commands. Judged from the real button or
// box in the window, never from what Claude says it is doing.
const w = (list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join("|")})(?![\\p{L}\\p{N}])`, "iu");
const MONEY = w(["buy", "purchase", "pay", "pre-?order", "order (?:now|and pay)", "(?:place|complete|confirm|submit)(?: \\w+){0,2} (?:order|purchase|payment|booking|bet)", "donate", "place bet", "book now", "upgrade", "(?:start|begin|get|try|claim)(?: \\w+){0,4} (?:trial|membership|subscription|plan)", "get premium", "go (?:premium|pro)", "redeem", "transfer", "withdraw", "deposit", "top ?up", "add funds", "send money"]);
const SEND = w(["send", "send now", "post(?! ?(?:code|office))", "publish", "reply(?: all)?", "forward", "share", "tweet", "comment", "go live", "start (?:a )?(?:stream|broadcast)", "invite", "call", "video call", "join (?:meeting|call|now)", "react", "add friend", "accept", "submit", "turn in", "hand in", "follow", "like", "subscribe"]);
const REMOVE = w(["delete", "remove", "erase", "discard", "don'?t save", "empty recycle bin", "empty (?:trash|bin)", "clear (?:all|history|data|everything)", "reset", "replace (?:the )?files?(?: in the destination)?", "overwrite", "unsend", "leave (?:server|group|chat|team)", "block", "archive", "format", "end task", "shut ?down", "restart", "sign out", "log off", "wipe", "uninstall"]);
const INSTALL = w(["install", "reinstall", "update now", "run anyway", "more info", "allow this app", "get", "download"]);
const SIGNIN = w(["log ?in", "sign ?in", "log ?on", "sign ?up", "register", "create(?: \\w+){0,3} account", "(?:continue|sign in|log ?in) with \\w+", "log ?out", "switch account"]);
const ACCOUNT = w(["authori[sz]e", "grant", "approve", "i (?:agree|accept)", "(?:accept|agree to)(?: \\w+){0,3} (?:terms|licen[cs]e|agreement)", "(?:change|reset|set)(?: \\w+){0,2} (?:password|pin|e-?mail)", "turn off(?: \\w+){0,3} (?:protection|security|firewall|defender)", "disable(?: \\w+){0,3} (?:protection|security|firewall|defender)"]);
const HARMLESS = /\b(filters?|search|selection|breadcrumb|from (?:queue|playlist)|highlight|formatting|zoom|layout|view)\b/i;
/** Apps where Enter in a box sends something to someone. */
const TALK = /^(discord|discordptb|whatsapp|whatsapp\.root|slack|teams|ms-teams|telegram|signal|messenger|outlook|olk|hxoutlook|hxmail|thunderbird|skype|zoom|phoneexperiencehost|imessage|snapchat|instagram|element|viber)$/i;
/** Enter here runs a command. */
const SHELL = /^(windowsterminal|wt|powershell|powershell_ise|pwsh|cmd|conhost|openconsole|bash|wsl|ubuntu|mintty|git-bash|alacritty|hyper|regedit|mmc)$/i;
/** Never opened or used: his passwords, keys and Windows' own protections. */
const OFF_LIMITS = /(1password|bitwarden|lastpass|keepass|dashlane|nordpass|protonpass|proton pass|enpass|roboform|authy|authenticator|credentialui|consent|securityhealth|windows security|credential manager|certmgr|regedit|registry editor|gpedit|secpol|ledger live|trezor|metamask|exodus)/i;
const SHOP = /^(applicationframehost|winstore\.app|steam|steamwebhelper|epicgameslauncher|ea app|battle\.net)$/i;

export type Info = { kind?: string; label?: string; help?: string; aid?: string; password?: boolean; enabled?: boolean; app?: string; class?: string };
export type Verdict = { deny: string } | { kind: string; why: string } | null;
const WHY: Record<string, string> = { money: "spends money", send: "sends or posts something", remove: "deletes something or loses work", install: "installs or downloads something", signin: "signs in or out", account: "agrees to something or changes a protection", run: "runs a command on your PC" };
const need = (kind: string): Verdict => ({ kind, why: WHY[kind] });

export const offLimits = (app: string, title = "") => OFF_LIMITS.test(app) || OFF_LIMITS.test(title);
export function judge(a: { type: string; enter?: boolean; keys?: string; text?: string }, i: Info | null, at: { app: string; title: string }): Verdict {
  if (offLimits(at.app, at.title)) return { deny: "That app holds his passwords or protections, so it's his to use." };
  if (i?.password) return { deny: "That box is for a password: Reg fills it in himself." };
  const label = String(i?.label ?? "").trim(), run = SHELL.test(at.app) || (/^(run|command prompt)$/i.test(at.title) && /explorer/i.test(at.app));
  const talk = TALK.test(at.app) && !/\bsearch\b/i.test(label);
  if (a.type === "key") {
    const k = String(a.keys ?? "").toLowerCase().replace(/\s/g, "");
    if (/(^|\+)(delete|del)$/.test(k) && /^(explorer|outlook|olk|hxoutlook|photos|onedrive)$/i.test(at.app) && !/Edit|Document/.test(i?.kind ?? "")) return need("remove");
    if (/^(ctrl\+)?enter$/.test(k)) { if (run) return need("run"); if (talk) return need("send"); if (i && i.kind && !/Edit|Document/.test(i.kind)) return judge({ type: "click" }, i, at); }
    if (/^alt\+f4$/.test(k)) return null;
    return null;
  }
  if (a.type === "type") return run && (a.enter || /[\r\n]/.test(a.text ?? "")) ? need("run") : a.enter && talk ? need("send") : null;
  if (/Edit|Document|ComboBox|Slider|TabItem|TreeItem/.test(i?.kind ?? "")) return null;
  if (!label) return talk && i?.kind === "Button" ? need("send") : null;
  const list = /ListItem|DataItem/.test(i?.kind ?? ""), words = label.split(/\s+/).length;
  if (list && words > 3) return null;                                  // a row in a list is only named after something
  if (SIGNIN.test(label) && words < 8) return need("signin");
  if (MONEY.test(label) && words < 9) return need("money");
  if (/[£$€]\s?\d/.test(label) && SHOP.test(at.app)) return need("money");
  if (REMOVE.test(label) && !HARMLESS.test(label) && words < 9) return need("remove");
  if (INSTALL.test(label) && words < 6 && (SHOP.test(at.app) || !/^(get|more info|download)\b/i.test(label) || /setup|install/i.test(at.title + at.app))) return need("install");
  if (ACCOUNT.test(label) && words < 10) return need("account");
  if (SEND.test(label) && words < 6 && (talk || !/^(accept|submit|like|call|get)$/i.test(label))) return need("send");
  return null;
}
