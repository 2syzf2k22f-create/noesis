/**
 * Search that understands abbreviations and same-meaning wording.
 * "XED" finds "cross elasticity of demand" (and the other way round),
 * "shm" finds "simple harmonic motion", "dy/dx" finds "differentiate", and plurals match singulars.
 *
 * Every search box on the site goes through `matcher(q)`: each word or known phrase in the
 * query must appear (in any of its forms) somewhere in the text.
 *
 * In GROUPS, a term starting with "~" only expands what you type: it is never looked for in
 * the text, because it is also an everyday word ("as", "mr") and would match nearly everything.
 */
const GROUPS: string[][] = [
  // ── Economics ──
  ["xed", "cross elasticity of demand", "cross price elasticity of demand", "cross-price elasticity", "cross elasticity"],
  ["ped", "price elasticity of demand"],
  ["yed", "income elasticity of demand", "income elasticity"],
  ["pes", "price elasticity of supply", "elasticity of supply"],
  ["ad", "aggregate demand"],
  ["~as", "aggregate supply"],
  ["sras", "short run aggregate supply", "short-run aggregate supply"],
  ["lras", "long run aggregate supply", "long-run aggregate supply"],
  ["mpc", "marginal propensity to consume"],
  ["mpc", "monetary policy committee"],
  ["mps", "marginal propensity to save"],
  ["mpt", "marginal propensity to tax"],
  ["mpm", "marginal propensity to import"],
  ["mpw", "marginal propensity to withdraw"],
  ["gdp", "gross domestic product", "national output", "real output"],
  ["gni", "gross national income"],
  ["gnp", "gross national product"],
  ["cpi", "consumer price index"],
  ["rpi", "retail price index"],
  ["boe", "bank of england", "central bank"],
  ["ecb", "european central bank"],
  ["qe", "quantitative easing"],
  ["fdi", "foreign direct investment"],
  ["wto", "world trade organisation", "world trade organization"],
  ["imf", "international monetary fund"],
  ["hdi", "human development index"],
  ["ppf", "ppc", "production possibility frontier", "production possibility curve", "production possibilities frontier"],
  ["ppp", "purchasing power parity"],
  ["bop", "balance of payments"],
  ["nmw", "national minimum wage", "minimum wage"],
  ["nlw", "national living wage", "living wage"],
  ["cma", "competition and markets authority", "competition authority"],
  ["nairu", "natural rate of unemployment", "non-accelerating inflation rate of unemployment"],
  ["mc", "marginal cost"],
  ["~mr", "marginal revenue"],
  ["~ac", "average cost", "average total cost", "atc"],
  ["avc", "average variable cost"],
  ["afc", "average fixed cost"],
  ["~ar", "average revenue"],
  ["tr", "total revenue"],
  ["tc", "total cost"],
  ["lrac", "long run average cost", "long-run average cost"],
  ["mes", "minimum efficient scale"],
  ["eos", "economies of scale"],
  ["dos", "diseconomies of scale"],
  ["fiscal deficit", "budget deficit", "government deficit", "public sector net borrowing", "psnb"],
  ["national debt", "public debt", "government debt", "public sector net debt", "psnd"],
  ["interest rate", "bank rate", "base rate"],
  ["inflation", "price level", "rising prices"],
  ["deflation", "falling prices", "falling price level"],
  ["unemployment", "jobless", "joblessness"],
  ["externality", "external cost", "external benefit", "spillover", "third party effect"],
  ["merit good", "merit goods"],
  ["demerit good", "demerit goods"],
  ["public good", "public goods", "non-rival", "non-excludable"],
  ["market failure", "misallocation of resources"],
  ["perfect competition", "perfectly competitive"],
  ["monopolistic competition", "monopolistically competitive"],
  ["oligopoly", "oligopolies", "oligopolistic", "kinked demand curve", "concentration ratio", "cartel", "collusion"],
  ["monopoly", "monopolist", "monopolies"],
  ["monopsony", "monopsonist"],
  ["contestable market", "contestability"],
  ["barriers to entry", "barrier to entry", "entry barriers"],
  ["price discrimination", "price discriminating"],
  ["supernormal profit", "abnormal profit", "economic profit"],
  ["phillips curve", "trade-off between inflation and unemployment"],
  ["current account", "trade balance", "balance of trade"],
  ["exchange rate", "currency", "value of the pound", "sterling"],
  ["tariff", "import duty", "customs duty", "tariffs"],
  ["protectionism", "trade barriers", "import controls"],
  ["comparative advantage", "relative opportunity cost"],
  ["fiscal policy", "government spending and taxation", "taxation and government spending"],
  ["monetary policy", "interest rates and money supply"],
  ["supply side policy", "supply-side policy", "supply side policies", "supply-side policies"],
  ["economic growth", "real gdp growth", "growth in real gdp"],
  ["multiplier", "multiplier effect"],
  ["accelerator", "accelerator effect"],
  ["indirect tax", "indirect taxes", "specific tax", "ad valorem tax", "vat", "value added tax"],
  ["subsidy", "subsidies", "subsidise", "subsidize"],
  ["opportunity cost", "trade-off"],
  ["income inequality", "inequality", "lorenz curve", "gini coefficient"],
  ["absolute poverty", "relative poverty", "poverty"],
  ["ldc", "less developed country", "less developed countries", "developing country", "developing countries", "ledc"],
  ["mncs", "mnc", "multinational", "multinationals", "multinational corporations", "tncs", "transnational corporations"],
  ["sme", "smes", "small and medium enterprises", "small businesses"],
  ["eu", "european union", "single market", "customs union"],
  ["ftas", "fta", "free trade agreement", "free trade area"],
  ["rpm", "retail price maintenance"],
  ["c+i+g+(x-m)", "c + i + g + (x - m)", "consumption investment government spending net exports", "components of aggregate demand"],
  ["msb", "marginal social benefit"],
  ["msc", "marginal social cost"],
  ["mpb", "marginal private benefit"],
  ["marginal private cost"],
  // ── Physics ──
  ["shm", "simple harmonic motion", "simple harmonic"],
  ["emf", "e.m.f.", "electromotive force"],
  ["pd", "p.d.", "potential difference", "voltage"],
  ["ke", "kinetic energy", "ek"],
  ["gpe", "gravitational potential energy", "ep"],
  ["epe", "elastic potential energy", "elastic strain energy", "strain energy"],
  ["uts", "ultimate tensile strength", "breaking stress"],
  ["ym", "young modulus", "young's modulus", "youngs modulus"],
  ["shc", "specific heat capacity"],
  ["slh", "specific latent heat", "latent heat"],
  ["ldr", "light dependent resistor", "light-dependent resistor"],
  ["ntc", "ntc thermistor", "thermistor"],
  ["led", "light emitting diode", "light-emitting diode"],
  ["em", "electromagnetic"],
  ["emr", "em radiation", "electromagnetic radiation", "electromagnetic waves"],
  ["uv", "ultraviolet", "ultra-violet"],
  ["ir", "infrared", "infra-red"],
  ["cro", "oscilloscope", "cathode ray oscilloscope"],
  ["suvat", "equations of motion", "constant acceleration", "uniform acceleration"],
  ["n2l", "n2", "newton's second law", "newtons second law", "f = ma", "f=ma"],
  ["n1l", "newton's first law", "newtons first law"],
  ["n3l", "newton's third law", "newtons third law"],
  ["com", "conservation of momentum", "momentum is conserved"],
  ["com", "centre of mass", "center of mass"],
  ["cog", "centre of gravity", "center of gravity"],
  ["half life", "half-life", "t½", "t1/2"],
  ["ideal gas", "pv = nrt", "pv=nrt", "gas laws"],
  ["b field", "magnetic field", "magnetic flux density"],
  ["e field", "electric field", "electric field strength"],
  ["g field", "gravitational field", "gravitational field strength"],
  ["capacitor", "capacitance", "capacitors"],
  ["photoelectric effect", "photoelectric", "work function", "photoelectron"],
  ["de broglie", "matter waves", "wave-particle duality", "de broglie wavelength"],
  ["resistivity", "ρ = ra/l"],
  ["internal resistance", "terminal pd", "terminal p.d.", "lost volts"],
  ["stationary wave", "standing wave", "stationary waves", "standing waves"],
  ["diffraction grating", "grating"],
  ["total internal reflection", "tir", "critical angle"],
  ["refractive index", "snell's law", "snells law"],
  ["circular motion", "centripetal"],
  ["thermal physics", "thermal energy", "internal energy"],
  ["mass defect", "binding energy"],
  ["radioactive decay", "radioactivity", "decay constant"],
  ["standard model", "particle physics", "quarks", "leptons", "hadrons"],
  ["si units", "si unit", "base units", "base unit"],
  ["spec", "specification"],
  // ── Maths / further maths ──
  ["differentiation", "differentiate", "derivative", "dy/dx", "d/dx", "gradient function", "diff"],
  ["integration", "integrate", "integral", "∫", "antiderivative"],
  ["integration by parts", "by parts"],
  ["integration by substitution", "by substitution", "u-substitution", "u substitution"],
  ["trigonometry", "trig", "trigonometric"],
  ["sin", "sine"],
  ["cos", "cosine"],
  ["tan", "tangent"],
  ["ln", "natural log", "natural logarithm"],
  ["log", "logarithm", "logs", "logarithms"],
  ["exp", "exponential", "e^x"],
  ["gp", "geometric series", "geometric progression", "geometric sequence"],
  ["ap", "arithmetic series", "arithmetic progression", "arithmetic sequence"],
  ["binomial expansion", "binomial theorem", "binomial series"],
  ["binomial distribution", "b(n, p)", "b(n,p)", "binomial"],
  ["normal distribution", "n(μ, σ²)", "normally distributed"],
  ["poisson", "po(λ)", "poisson distribution"],
  ["ode", "differential equation", "differential equations", "des"],
  ["sd", "standard deviation", "σ"],
  ["pmcc", "product moment correlation coefficient", "correlation coefficient", "correlation"],
  ["hypothesis test", "hypothesis testing", "significance test", "hyp test", "h0", "h₀", "null hypothesis"],
  ["ci", "confidence interval"],
  ["clt", "central limit theorem"],
  ["iqr", "interquartile range", "inter-quartile range"],
  ["lds", "large data set", "large dataset"],
  ["parametric", "parametric equations", "parametrically"],
  ["partial fractions", "partial fraction"],
  ["newton-raphson", "newton raphson", "n-r", "nr method"],
  ["sim eqs", "simultaneous equations", "simultaneous"],
  ["chain rule", "function of a function"],
  ["product rule"],
  ["quotient rule"],
  ["quadratic", "quadratics", "quadratic equation", "discriminant", "b²-4ac", "b^2-4ac"],
  ["vectors", "vector"],
  ["matrices", "matrix"],
  ["complex numbers", "complex number", "argand", "imaginary"],
  ["de moivre", "de moivre's theorem", "de moivres theorem"],
  ["proof by induction", "induction", "mathematical induction"],
  ["proof by contradiction", "contradiction"],
  ["polar coordinates", "polar", "polar curve"],
  ["hyperbolic", "sinh", "cosh", "tanh"],
  ["maclaurin", "maclaurin series", "taylor series", "power series"],
  ["sa", "surface area"],
  ["cosine rule", "cos rule"],
  ["sine rule", "sin rule"],
  ["radians", "radian", "rad"],
  ["circle theorems", "circle theorem"],
  ["moments", "moment", "torque", "turning effect"],
  ["projectiles", "projectile"],
  ["friction", "coefficient of friction"],
  ["kinematics", "suvat"],
  ["probability", "prob", "p("],
  ["roots of polynomials", "roots", "α β γ", "sum of roots"],
  ["volume of revolution", "volumes of revolution", "solid of revolution"],
  ["inequalities", "inequality"],
  ["modulus", "|x|", "absolute value"],
  ["inverse functions", "inverse function", "f⁻¹", "f^-1"],
  ["composite functions", "composite function", "fg(x)"],
  ["first principles", "differentiation from first principles"],
  ["stationary point", "stationary points", "turning point", "turning points"],
  ["numerical methods", "iteration", "change of sign", "trapezium rule"],
  ["trapezium rule", "trapezoidal rule"],
];

/** Lowercase, straighten quotes, turn dashes/underscores into spaces, squash whitespace. */
export function norm(s: string): string {
  return s.toLowerCase().replace(/[‘’`]/g, "'").replace(/[–—−]/g, "-").replace(/(\w)-(\w)/g, "$1 $2").replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

type Term = { text: string; weak: boolean };
let INDEX: Map<string, Set<number>> | null = null;
let TERMS: Term[][] | null = null;
let MAXW = 1;
function build() {
  if (INDEX) return;
  INDEX = new Map();
  TERMS = GROUPS.map((g) => g.map((t) => ({ text: norm(t.replace(/^~/, "")), weak: t.startsWith("~") })));
  TERMS.forEach((g, gi) => g.forEach((t) => {
    if (!INDEX!.has(t.text)) INDEX!.set(t.text, new Set());
    INDEX!.get(t.text)!.add(gi);
    MAXW = Math.max(MAXW, t.text.split(" ").length);
  }));
}

/** Rough stem so plurals and -y/-ies forms match each other: "externalities" ≈ "externality". */
function stem(w: string): string {
  if (/(ss|us|is)$/.test(w)) return w;
  const s = w.replace(/(ies|y|es|s)$/, "");
  return s.length >= 4 && /^[a-z]+$/.test(w) ? s : w;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Short alphabetic terms ("ad", "xed", "pd") must match whole words, so "ad" doesn't hit "made". */
const needsBoundary = (t: string) => /^[a-z0-9]{1,4}$/.test(t);

/** One unit of a query: any of `alts` appearing in the text satisfies it. */
export type Unit = { alts: string[] };

const cache = new Map<string, Unit[]>();
/** Break a query into units (known phrases first, longest match wins), each expanded to its equivalents. */
export function expand(q: string): Unit[] {
  const key = norm(q);
  const hit = cache.get(key);
  if (hit) return hit;
  build();
  const words = key.split(" ").filter(Boolean);
  const units: Unit[] = [];
  for (let i = 0; i < words.length;) {
    let took = 0;
    for (let n = Math.min(MAXW, words.length - i); n >= 1; n--) {
      const phrase = words.slice(i, i + n).join(" ");
      const groups = INDEX!.get(phrase);
      if (!groups) continue;
      const alts = new Set<string>([phrase]);
      for (const gi of groups) for (const t of TERMS![gi]) if (!t.weak) alts.add(t.text);
      // Each form also matches its stemmed version ("merit goods" ⇄ "merit good", "externalities" ⇄ "externality").
      for (const a of [...alts]) alts.add(a.split(" ").map(stem).join(" "));
      units.push({ alts: [...alts] });
      took = n;
      break;
    }
    if (!took) { const w = words[i]; units.push({ alts: [...new Set([w, stem(w)])] }); took = 1; }
    i += took;
  }
  if (cache.size > 200) cache.clear();
  cache.set(key, units);
  return units;
}

const reCache = new Map<string, RegExp>();
function altRe(a: string): RegExp {
  let re = reCache.get(a);
  if (!re) {
    re = needsBoundary(a) ? new RegExp(`(?:^|[^a-z0-9])${esc(a)}(?![a-z0-9])`) : new RegExp(esc(a));
    reCache.set(a, re);
  }
  return re;
}
const has = (hay: string, a: string) => (needsBoundary(a) ? altRe(a).test(hay) : hay.includes(a));

/** Build a test for a query: true when every unit (in any of its forms) appears in the text. Empty query matches everything. */
export function matcher(q: string): (text: string) => boolean {
  const units = expand(q);
  if (!units.length) return () => true;
  return (text) => {
    const hay = norm(text);
    return units.every((u) => u.alts.some((a) => has(hay, a)));
  };
}

/** One-off check. */
export const matches = (text: string, q: string) => matcher(q)(text);

/** Regex for highlighting every form of every unit in displayed text. Null for an empty query. */
export function highlightRe(q: string): RegExp | null {
  const alts = expand(q).flatMap((u) => u.alts).filter((a) => a.length > 1).sort((a, b) => b.length - a.length);
  if (!alts.length) return null;
  // Spaces in a phrase also match hyphens in the original text ("cross price" ⇄ "cross-price").
  const parts = alts.map((a) => esc(a).replace(/ /g, "[\\s\\-–—]+")).map((p, i) => (needsBoundary(alts[i]) ? `\\b${p}\\b` : p));
  return new RegExp(`(${parts.join("|")})`, "gi");
}

/** Where the first form of the query appears in `text` (for snippets), or null. */
export function firstHit(text: string, q: string): { i: number; len: number } | null {
  const re = highlightRe(q);
  if (!re) return null;
  re.lastIndex = 0;
  const m = re.exec(text);
  return m ? { i: m.index, len: m[0].length } : null;
}

/** Fraction (0–1) of the query's units found in `text`, in any form: for ranking partial matches. 1 for an empty query. */
export function coverage(text: string, q: string): number {
  const units = expand(q);
  if (!units.length) return 1;
  const hay = norm(text);
  return units.filter((u) => u.alts.some((a) => has(hay, a))).length / units.length;
}
