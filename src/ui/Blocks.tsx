"use client";

import { MathArea } from "./MathTools";
import { hasMath, RichText } from "./RichText";
import { Component, Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import type { QueryResult, Series } from "@/core/query";
import type { Block } from "./spec";
import u from "./ui.module.css";
import { useOptions } from "./useOptions";
import { Agenda, CardMemory, Countdown, InboxList, Insights, ScoreHistory, Streaks, Tile, Timetable } from "./Blocks3";
import dynamic from "next/dynamic";
const TestResult = dynamic(() => import("./TestResult").then((m) => m.TestResult), { ssr: false });
// Heavy blocks load only on the pages that use them (chess, geography, poker... are no longer in every page's download).
const PracticeGames = dynamic(() => import("./StudyTools").then((m) => m.PracticeGames), { loading: () => <div className="label">Loading…</div> });
const ExerciseLookup = dynamic(() => import("./ExerciseDemo").then((m) => m.ExerciseLookup), { loading: () => <div className="label">Loading…</div> });
const PastPaperMiner = dynamic(() => import("./StudyTools").then((m) => m.PastPaperMiner), { loading: () => <div className="label">Loading…</div> });
const HomeworkChecker = dynamic(() => import("./StudyTools").then((m) => m.HomeworkChecker), { loading: () => <div className="label">Loading…</div> });
const MasteryMap = dynamic(() => import("./StudyTools").then((m) => m.MasteryMap), { loading: () => <div className="label">Loading…</div> });
const LifeInsights = dynamic(() => import("./StudyTools").then((m) => m.LifeInsights), { loading: () => <div className="label">Loading…</div> });
const UniApps = dynamic(() => import("./StudyTools").then((m) => m.UniApps), { loading: () => <div className="label">Loading…</div> });
const OfflinePack = dynamic(() => import("./StudyTools").then((m) => m.OfflinePack), { loading: () => <div className="label">Loading…</div> });
const ShareManager = dynamic(() => import("./ShareManager").then((m) => m.ShareManager), { loading: () => <div className="label">Loading…</div> });
const ContinueBlock = dynamic(() => import("./ContinueBlock").then((m) => m.ContinueBlock), { loading: () => <div className="label">Loading…</div> });
const StudyRoom = dynamic(() => import("./StudyRoom").then((m) => m.StudyRoom), { loading: () => <div className="label">Loading…</div> });
const DailyForm = dynamic(() => import("./DailyForm").then((m) => m.DailyForm), { loading: () => <div className="label">Loading…</div> });
const ClassProgress = dynamic(() => import("./ClassProgress").then((m) => m.ClassProgress), { loading: () => <div className="label">Loading…</div> });
const SchoolworkPlan = dynamic(() => import("./SchoolworkPlan").then((m) => m.SchoolworkPlan), { loading: () => <div className="label">Loading…</div> });
const TelegramPanel = dynamic(() => import("./TelegramPanel").then((m) => m.TelegramPanel), { loading: () => <div className="label">Loading…</div> });
const RevisionTimetable = dynamic(() => import("./RevisionTimetable").then((m) => m.RevisionTimetable), { loading: () => <div className="label">Loading…</div> });
const RevisionVideos = dynamic(() => import("./RevisionVideos").then((m) => m.RevisionVideos), { loading: () => <div className="label">Loading…</div> });
const RevisionPages = dynamic(() => import("./RevisionPages").then((m) => m.RevisionPages), { loading: () => <div className="label">Loading…</div> });
const NotesHub = dynamic(() => import("./NotesHub").then((m) => m.NotesHub), { loading: () => <div className="label">Loading…</div> });
const DocumentsBlock = dynamic(() => import("./DocumentsBlock").then((m) => m.DocumentsBlock), { loading: () => <div className="label">Loading…</div> });
const BlockLoading = () => <div className="label" style={{ padding: 8 }}>Loading…</div>;
const AskBlock = dynamic(() => import("./Blocks2").then((m) => m.AskBlock), { loading: BlockLoading });
const BrainGame = dynamic(() => import("./Blocks2").then((m) => m.BrainGame), { loading: BlockLoading });
const GeoQuiz = dynamic(() => import("./Blocks2").then((m) => m.GeoQuiz), { loading: BlockLoading });
const Review = dynamic(() => import("./Blocks2").then((m) => m.Review), { loading: BlockLoading });
const ScoresBlock = dynamic(() => import("./Blocks2").then((m) => m.ScoresBlock), { loading: BlockLoading });
const SyncBlock = dynamic(() => import("./Blocks2").then((m) => m.SyncBlock), { loading: BlockLoading });
const GeoStats = dynamic(() => import("./Blocks2").then((m) => m.GeoStats), { loading: BlockLoading });
const PaperLibrary = dynamic(() => import("./PaperLibrary").then((m) => m.PaperLibrary), { loading: BlockLoading });
const QuestionBank = dynamic(() => import("./QuestionBank").then((m) => m.QuestionBank), { loading: BlockLoading });
const MicrosoftBlock = dynamic(() => import("./MicrosoftBlock").then((m) => m.MicrosoftBlock), { loading: BlockLoading });
const PcRulesBlock = dynamic(() => import("./SettingsBlocks").then((m) => m.PcRulesBlock), { loading: BlockLoading });
const PcControlBlock = dynamic(() => import("./SettingsBlocks").then((m) => m.PcControlBlock), { loading: BlockLoading });
const RecurringRemindersBlock = dynamic(() => import("./SettingsBlocks").then((m) => m.RecurringRemindersBlock), { loading: BlockLoading });
const SpotifyBlock = dynamic(() => import("./SettingsBlocks").then((m) => m.SpotifyBlock), { loading: BlockLoading });
const DeskSettings = dynamic(() => import("./SettingsBlocks").then((m) => m.DeskSettings), { loading: BlockLoading });
const UsageJobs = dynamic(() => import("./UsageJobs").then((m) => m.UsageJobs), { loading: BlockLoading });
const FilesBlock = dynamic(() => import("./FilesBlock").then((m) => m.FilesBlock), { loading: BlockLoading });
const SpecBlock = dynamic(() => import("./SpecBlock").then((m) => m.SpecBlock), { loading: BlockLoading });
const Blurt = dynamic(() => import("./SchoolPlus").then((m) => m.Blurt), { loading: BlockLoading });
const Calibration = dynamic(() => import("./SchoolPlus").then((m) => m.Calibration), { loading: BlockLoading });
const CommandWords = dynamic(() => import("./SchoolPlus").then((m) => m.CommandWords), { loading: BlockLoading });
const GradeBoundaries = dynamic(() => import("./SchoolPlus").then((m) => m.GradeBoundaries), { loading: BlockLoading });
const GradeTrend = dynamic(() => import("./SchoolPlus").then((m) => m.GradeTrend), { loading: BlockLoading });
const MistakePatterns = dynamic(() => import("./SchoolPlus").then((m) => m.MistakePatterns), { loading: BlockLoading });
const PaperGrid = dynamic(() => import("./SchoolPlus").then((m) => m.PaperGrid), { loading: BlockLoading });
const PlanVsDone = dynamic(() => import("./SchoolPlus").then((m) => m.PlanVsDone), { loading: BlockLoading });
const Readiness = dynamic(() => import("./SchoolPlus").then((m) => m.Readiness), { loading: BlockLoading });
const SpecReview = dynamic(() => import("./SchoolPlus").then((m) => m.SpecReview), { loading: BlockLoading });
const SpecTimer = dynamic(() => import("./SchoolPlus").then((m) => m.SpecTimer), { loading: BlockLoading });
const StudyActions = dynamic(() => import("./SchoolPlus").then((m) => m.StudyActions), { loading: BlockLoading });
const StudyStreak = dynamic(() => import("./SchoolPlus").then((m) => m.StudyStreak), { loading: BlockLoading });
const SubjectBalance = dynamic(() => import("./SchoolPlus").then((m) => m.SubjectBalance), { loading: BlockLoading });
const WeakSpec = dynamic(() => import("./SchoolPlus").then((m) => m.WeakSpec), { loading: BlockLoading });
const BuildBlock = dynamic(() => import("./BuildBlock").then((m) => m.BuildBlock), { loading: BlockLoading });
const WorkoutPlanner = dynamic(() => import("./WorkoutPlanner").then((m) => m.WorkoutPlanner), { loading: BlockLoading });
const SchoolAnalysisBlock = dynamic(() => import("./SchoolBlocks").then((m) => m.SchoolAnalysisBlock), { loading: BlockLoading });
const SchoolTestForm = dynamic(() => import("./SchoolBlocks").then((m) => m.SchoolTestForm), { loading: BlockLoading });
const SpecRag = dynamic(() => import("./SchoolBlocks").then((m) => m.SpecRag), { loading: BlockLoading });
const KnowledgeBlock = dynamic(() => import("./Blocks5").then((m) => m.KnowledgeBlock), { loading: BlockLoading });
const WaterBlock = dynamic(() => import("./Blocks5").then((m) => m.WaterBlock), { loading: BlockLoading });
const MonthCalendar = dynamic(() => import("./Blocks6").then((m) => m.MonthCalendar), { loading: BlockLoading });
const NextRevise = dynamic(() => import("./Blocks6").then((m) => m.NextRevise), { loading: BlockLoading });
const PlanShare = dynamic(() => import("./Blocks6").then((m) => m.PlanShare), { loading: BlockLoading });
const ShoppingList = dynamic(() => import("./Blocks6").then((m) => m.ShoppingList), { loading: BlockLoading });
const UniExplorer = dynamic(() => import("./UniBlocks").then((m) => m.UniExplorer), { loading: BlockLoading });
const LanguageConversation = dynamic(() => import("./LanguageBlocks").then((m) => m.LanguageConversation), { loading: BlockLoading });
const ChessStats = dynamic(() => import("@/chess/ChessStats").then((m) => m.ChessStats), { loading: BlockLoading });
const BookRecs = dynamic(() => import("./MealBlocks").then((m) => m.BookRecs), { loading: BlockLoading });
const MealPlanner = dynamic(() => import("./MealBlocks").then((m) => m.MealPlanner), { loading: BlockLoading });
const VoiceUsage = dynamic(() => import("./VoiceUsage").then((m) => m.VoiceUsage), { loading: BlockLoading });
const ClipboardBoard = dynamic(() => import("./Clipboard").then((m) => m.ClipboardBoard), { loading: BlockLoading });
const TodoBoard = dynamic(() => import("./Todos").then((m) => m.TodoBoard), { loading: BlockLoading });
const MealPlanView = dynamic(() => import("./MealBlocks").then((m) => m.MealPlanView), { loading: BlockLoading });
const RecipeBook = dynamic(() => import("./MealBlocks").then((m) => m.RecipeBook), { loading: BlockLoading });
const BookEta = dynamic(() => import("./Blocks4").then((m) => m.BookEta), { loading: BlockLoading });
const ChessOpenings = dynamic(() => import("./Blocks4").then((m) => m.ChessOpenings), { loading: BlockLoading });
const GradePredictor = dynamic(() => import("./Blocks4").then((m) => m.GradePredictor), { loading: BlockLoading });
const Habits = dynamic(() => import("./Blocks4").then((m) => m.Habits), { loading: BlockLoading });
const PersonalRecords = dynamic(() => import("./Blocks4").then((m) => m.PersonalRecords), { loading: BlockLoading });
const WordOfDay = dynamic(() => import("./Blocks4").then((m) => m.WordOfDay), { loading: BlockLoading });
const ScreenTimeBlock = dynamic(() => import("./ScreenTimeBlock").then((m) => m.ScreenTimeBlock), { loading: BlockLoading });
const AnalysisBoard = dynamic(() => import("@/chess/ChessBlocks").then((m) => m.AnalysisBoard), { loading: BlockLoading });
const GameReview = dynamic(() => import("@/chess/ChessBlocks").then((m) => m.GameReview), { loading: BlockLoading });
const OpeningTrainer = dynamic(() => import("@/chess/ChessBlocks").then((m) => m.OpeningTrainer), { loading: BlockLoading });
const Puzzles = dynamic(() => import("@/chess/ChessBlocks").then((m) => m.Puzzles), { loading: BlockLoading });
const DeepStats = dynamic(() => import("./DeepStats").then((m) => m.DeepStats), { loading: BlockLoading });
const Benchmark = dynamic(() => import("./Benchmark").then((m) => m.Benchmark), { loading: BlockLoading });
const PokerTable = dynamic(() => import("@/poker/PokerTable").then((m) => m.PokerTable), { loading: BlockLoading });
const RoutinesPage = dynamic(() => import("./RoutinesPage").then((m) => m.RoutinesPage), { loading: BlockLoading });
const UpcomingTests = dynamic(() => import("./UpcomingTests").then((m) => m.UpcomingTests), { loading: BlockLoading });
const SrBadge = dynamic(() => import("./SrBlocks").then((m) => m.SrBadge), { loading: BlockLoading });
const SrDue = dynamic(() => import("./SrBlocks").then((m) => m.SrDue), { loading: BlockLoading });
const SrQueue = dynamic(() => import("./SrBlocks").then((m) => m.SrQueue), { loading: BlockLoading });
const SrSettingsBlock = dynamic(() => import("./SrBlocks").then((m) => m.SrSettingsBlock), { loading: BlockLoading });
const SrGeo = dynamic(() => import("./SrBlocks").then((m) => m.SrGeo), { loading: BlockLoading });
const SrCharts = dynamic(() => import("./SrBlocks").then((m) => m.SrCharts), { loading: BlockLoading });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type P = Record<string, any>;
export type BlockCtx = { data?: QueryResult; write: (op: "create" | "update" | "delete", table: string, data?: Row, id?: string) => Promise<void>; refresh?: () => void };

const fmt = (n: number | null | undefined, unit?: string) =>
  n == null || Number.isNaN(n) ? "no data" : `${Math.abs(n) >= 10000 ? `${(n / 1000).toFixed(1)}k` : Number.isInteger(n) ? n : n.toFixed(1)}${unit ? ` ${unit}` : ""}`;
const NoData = () => <div className={u.nodata}>no data</div>;
const seriesOf = (d?: QueryResult): Series | null => d?.series ?? (d?.rows && d.rows.length ? null : null);
const valueOf = (d?: QueryResult) => d?.value ?? (d?.series ? d.series.reduce((a, s) => a + s.value, 0) : d?.rows ? d.rows.length : null);
const nice = (k: string) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const cell = (v: unknown) => {
  if (v == null || v === "") return "—";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (typeof v === "object") return JSON.stringify(v).slice(0, 40);
  return String(v);
};

/* ---------- charts ---------- */

/** Chart labels: dates read as "12 Nov", ISO weeks as "w/c 9 Nov". */
const lab = (l: string) => (/^\d{4}-\d{2}-\d{2}$/.test(l) ? new Date(l).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : l);
const tip = (l: string, v: number, unit?: string) => `${lab(l)}: ${fmt(v, unit)}`;

function path(vals: number[], w: number, h: number, pad = 4) {
  const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
  const x = (i: number) => (vals.length === 1 ? w / 2 : pad + (i * (w - pad * 2)) / (vals.length - 1));
  const y = (v: number) => h - pad - ((v - min) / (max - min || 1)) * (h - pad * 2);
  return { d: vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "), x, y };
}

export function Spark({ series, area, h = 56, markers, axes, unit }: { series: Series; area?: boolean; h?: number; markers?: boolean; axes?: boolean; unit?: string }) {
  const id = `g${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  if (!series.length) return <NoData />;
  const w = 300, vals = series.map((s) => s.value);
  const { d, x, y } = path(vals, w, h);
  const colW = w / Math.max(1, vals.length);
  const svg = (
    <svg className={u.chart} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ height: h }}>
      <defs>
        <linearGradient id={id} x1="0" x2="1"><stop offset="0" stopColor="var(--chart-1)" /><stop offset="1" stopColor="var(--chart-2)" /></linearGradient>
        <linearGradient id={`${id}f`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--chart-1)" stopOpacity=".28" /><stop offset="1" stopColor="var(--chart-1)" stopOpacity="0" /></linearGradient>
      </defs>
      {area && <path d={`${d} L${x(vals.length - 1)},${h} L${x(0)},${h} Z`} fill={`url(#${id}f)`} />}
      <path d={d} fill="none" stroke={`url(#${id})`} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      {markers && vals.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="2.5" fill="var(--chart-1)" vectorEffect="non-scaling-stroke" />)}
      {/* hover targets: one invisible column per point */}
      {series.map((p, i) => <rect key={`h${i}`} x={x(i) - colW / 2} y={0} width={colW} height={h} fill="transparent" data-tip={tip(p.label, p.value, unit)} />)}
    </svg>
  );
  if (!axes) return svg;
  const max = Math.max(...vals), min = Math.min(...vals);
  return (
    <div className={u.axesWrap}>
      <div className={u.yAxis}><span>{fmt(max, unit)}</span><span>{fmt(min, unit)}</span></div>
      <div>{svg}<div className={u.xAxis}><span>{lab(series[0].label)}</span>{series.length > 2 && <span>{lab(series[Math.floor(series.length / 2)].label)}</span>}<span>{lab(series[series.length - 1].label)}</span></div></div>
    </div>
  );
}

export function Bars({ series, h = 140, unit }: { series: Series; h?: number; unit?: string }) {
  if (!series.length) return <NoData />;
  const max = Math.max(...series.map((s) => s.value), 1);
  const few = series.length <= 14;
  return (
    <div className={u.bars} style={{ height: h }}>
      {series.map((s) => (
        <div key={s.label} className={u.barCol} data-tip={tip(s.label, s.value, unit)}>
          {few && <b className={u.barVal}>{fmt(s.value)}</b>}
          <i style={{ height: `${(s.value / max) * 100}%` }} />
          <span>{/^\d{4}-\d{2}-\d{2}$/.test(s.label) ? lab(s.label).split(" ")[0] : s.label.slice(0, few ? 12 : 6)}</span>
        </div>
      ))}
    </div>
  );
}

export function Ring({ value, goal, label, unit, plain }: { value: number | null; goal?: number; label?: string; unit?: string; plain?: boolean }) {
  if (value == null) return <NoData />;
  const pct = goal ? Math.min(1, value / goal) : Math.min(1, value / 100);
  const r = 42, c = 2 * Math.PI * r;
  return (
    <div className={u.ring}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} className={u.ringTrack} />
        <circle cx="50" cy="50" r={r} className={u.ringVal} strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 50 50)" />
      </svg>
      {plain || !goal ? (
        <div><b>{Math.round(pct * 100)}%</b>{label && <small>{label}</small>}</div>
      ) : (
        <div><b>{fmt(value, unit)}</b><small>{Math.round(pct * 100)}% of {fmt(goal, unit)}</small>{label && <small>{label}</small>}</div>
      )}
    </div>
  );
}

function Donut({ series }: { series: Series }) {
  const total = series.reduce((a, s) => a + s.value, 0);
  if (!total) return <NoData />;
  const r = 38, c = 2 * Math.PI * r;
  const lens = series.map((s) => (s.value / total) * c);
  const offs = lens.map((_, i) => lens.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <div className={u.donut}>
      <svg viewBox="0 0 100 100">
        {series.map((s, i) => {
          return <circle key={s.label} data-tip={`${s.label}: ${fmt(s.value)} (${Math.round((s.value / total) * 100)}%)`} cx="50" cy="50" r={r} fill="none" stroke={`var(--chart-${(i % 4) + 1})`} strokeWidth="12" strokeDasharray={`${Math.max(0, lens[i] - 1.5)} ${c}`} strokeDashoffset={-offs[i]} transform="rotate(-90 50 50)" />;
        })}
      </svg>
      <ul>{series.map((s, i) => <li key={s.label}><i style={{ background: `var(--chart-${(i % 4) + 1})` }} />{s.label}<b>{Math.round((s.value / total) * 100)}%</b></li>)}</ul>
    </div>
  );
}

/** NOESIS started this week: calendars don't show empty time before it. */
export const SITE_START = "2026-11-09";
function Heatmap({ series: all }: { series: Series }) {
  const series = all.filter((s) => !/^\d{4}-\d\d-\d\d/.test(s.label) || s.label.slice(0, 10) >= SITE_START);
  if (!series.length) return <NoData />;
  const max = Math.max(...series.map((s) => s.value), 1);
  return (
    <div className={u.heat} style={{ gridTemplateColumns: `repeat(${Math.min(series.length, 14)}, 1fr)` }}>
      {series.map((s) => <i key={s.label} data-tip={tip(s.label, s.value)} style={{ opacity: s.value ? 0.18 + 0.82 * (s.value / max) : 0.07 }} />)}
    </div>
  );
}

/* ---------- interactive ---------- */

type Field = { name: string; label?: string; type?: "text" | "number" | "date" | "datetime-local" | "time" | "select" | "textarea" | "checkbox"; options?: string[]; optionsFrom?: { table: string; field: string }; required?: boolean };

function SelectField({ f }: { f: Field }) {
  const opts = useOptions(f.optionsFrom, f.options ?? []);
  return <select name={f.name} required={f.required}>{opts.map((o) => <option key={o}>{o}</option>)}</select>;
}

function Form({ p, ctx }: { p: P; ctx: BlockCtx }) {
  const fields: Field[] = p.fields ?? [];
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (!p.table || !fields.length) return <NoData />;
  return (
    <form
      className={u.form}
      onSubmit={async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const data: Row = { ...(p.defaults ?? {}) };
        for (const f of fields) {
          const v = fd.get(f.name);
          if (f.type === "checkbox") data[f.name] = v === "on";
          else if (v === null || v === "") continue;
          else data[f.name] = f.type === "number" ? Number(v) : f.type === "datetime-local" ? new Date(String(v)).toISOString() : String(v);
        }
        setBusy(true);
        await ctx.write("create", p.table, data);
        setBusy(false);
        setDone(true);
        (e.target as HTMLFormElement).reset();
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {fields.map((f) => (
        <label key={f.name} data-wide={f.type === "textarea"}>
          <span className="label">{f.label ?? nice(f.name)}</span>
          {f.type === "select" ? (
            <SelectField f={f} />
          ) : f.type === "textarea" ? (
            <MathArea name={f.name} rows={3} required={f.required} />
          ) : (
            <input name={f.name} type={f.type ?? "text"} step={f.type === "number" ? "any" : undefined} required={f.required}
              defaultValue={f.type === "date" ? new Date().toISOString().slice(0, 10) : undefined} />
          )}
        </label>
      ))}
      <button className="pill" data-active="true" disabled={busy}>{done ? "Saved" : (p.submit ?? "Add")}</button>
    </form>
  );
}

function List({ p, rows, ctx, table }: { p: P; rows: Row[]; ctx: BlockCtx; table?: string }) {
  if (!rows.length) return <NoData />;
  const prim = p.primary ?? Object.keys(rows[0]).find((k) => ["title", "name", "label"].includes(k)) ?? "id";
  const act = p.action as { label: string; op: "create" | "update"; table?: string; data?: P; map?: Record<string, string> } | undefined;
  return (
    <ul className={u.list}>
      {rows.map((r) => (
        <li key={r.id}>
          <div>
            {p.link ? (
              <a href={String(p.link).replace(/\{(\w+)\}/g, (_: string, k: string) => encodeURIComponent(String(r[k] ?? "")))} target={String(p.link).startsWith("/") ? undefined : "_blank"} rel="noreferrer">{cell(r[prim])}</a>
            ) : <span>{typeof r[prim] === "string" && hasMath(r[prim]) ? <RichText text={r[prim]} inline /> : cell(r[prim])}</span>}
            {p.secondary && <small>{([] as string[]).concat(p.secondary).map((k) => cell(r[k])).filter((x) => x !== "—").join(" · ")}</small>}
          </div>
          {act && (
            <button className={u.rowBtn} onClick={() => {
              const data: Row = { ...(act.data ?? {}) };
              for (const [k, src] of Object.entries(act.map ?? {})) data[k] = src.startsWith("$") ? r[src.slice(1)] : src;
              for (const [k, v] of Object.entries(data)) if (v === "$now") data[k] = new Date().toISOString();
              return act.op === "update" ? ctx.write("update", table!, data, r.id) : ctx.write("create", act.table ?? table!, data);
            }}>{act.label}</button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Table({ p, rows }: { p: P; rows: Row[] }) {
  const [open, setOpen] = useState<Row | null>(null);
  if (!rows.length) return <NoData />;
  const cols: string[] = p.columns ?? Object.keys(rows[0]).filter((k) => !["id", "deleted_at", "updated_at"].includes(k)).slice(0, 5);
  return (
    <div className={u.tableWrap}>
      <table className={u.table}>
        <thead><tr>{cols.map((c) => <th key={c} className="label">{nice(c)}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} onClick={p.detail === "school_test" ? () => setOpen(r) : undefined} style={p.detail ? { cursor: "pointer" } : undefined} title={p.detail ? "Click for details" : undefined}>{cols.map((c) => <td key={c}>{cell(r[c])}</td>)}</tr>)}</tbody>
      </table>
      {open && <TestResult row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Kanban({ p, rows, ctx, table }: { p: P; rows: Row[]; ctx: BlockCtx; table?: string }) {
  const field = p.statusField ?? "status";
  const cols: string[] = p.columns ?? [...new Set(rows.map((r) => String(r[field] ?? "")))];
  const prim = p.primary ?? "name";
  const [open, setOpen] = useState<Row | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const sec: string[] = p.secondary ?? (table === "books" ? ["author", "pages", "rating"] : table === "projects" ? ["link", "notes"] : []);
  const move = (r: Row, c: string) => { if (String(r[field]) !== c) void ctx.write("update", table!, { [field]: c }, r.id); };
  return (
    <>
      <div className={u.kanban} style={{ gridTemplateColumns: `repeat(${cols.length || 1}, minmax(140px, 1fr))` }}>
        {cols.map((c, ci) => (
          <div key={c} onDragOver={(e) => { e.preventDefault(); setOver(c); }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); const r = rows.find((x) => x.id === e.dataTransfer.getData("text/plain")); if (r) move(r, c); }}
            style={{ minHeight: 60, borderRadius: 10, padding: 4, outline: over === c ? "2px dashed var(--accent)" : undefined }}>
            <div className="label">{c} <small>({rows.filter((r) => String(r[field]) === c).length})</small></div>
            {rows.filter((r) => String(r[field]) === c).map((r) => (
              <div key={r.id} className={u.card} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)} onClick={() => setOpen(r)} style={{ cursor: "pointer", display: "grid", gap: 4 }} title="Click to open · drag to move">
                <b style={{ fontSize: 13 }}>{cell(r[prim])}</b>
                {sec.filter((k) => r[k] != null && r[k] !== "").map((k) => <small key={k} className="label" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{k}: {String(r[k]).slice(0, 60)}</small>)}
                <span className={u.moves} onClick={(e) => e.stopPropagation()} style={{ display: "flex", gap: 4 }}>
                  {ci > 0 && <button className="pill" style={{ height: 22, padding: "0 8px" }} aria-label={`Move to ${cols[ci - 1]}`} title={`Move to ${cols[ci - 1]}`} onClick={() => move(r, cols[ci - 1])}>‹ {cols[ci - 1]}</button>}
                  {ci < cols.length - 1 && <button className="pill" style={{ height: 22, padding: "0 8px" }} aria-label={`Move to ${cols[ci + 1]}`} title={`Move to ${cols[ci + 1]}`} onClick={() => move(r, cols[ci + 1])}>{cols[ci + 1]} ›</button>}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {open && <RecordEditor row={open} table={table!} cols={cols} field={field} ctx={ctx} link={p.link ? String(p.link).replace(/\{(\w+)\}/g, (_: string, k: string) => encodeURIComponent(String(open[k] ?? ""))) : table === "projects" ? `/s/projects/chat?project=${encodeURIComponent(String(open.name ?? ""))}` : null} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Open a board card: every field editable, status, open its page, delete. */
function RecordEditor({ row, table, cols, field, ctx, link, onClose }: { row: Row; table: string; cols: string[]; field: string; ctx: BlockCtx; link: string | null; onClose: () => void }) {
  const skip = new Set(["id", "created_at", "updated_at", "deleted_at", "embedding", "versions", "external_id"]);
  const [d, setD] = useState<Row>({ ...row });
  const keys = Object.keys(row).filter((k) => !skip.has(k) && (typeof row[k] !== "object" || row[k] === null));
  const inp: React.CSSProperties = { height: 32, padding: "0 8px", borderRadius: 8, background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)", width: "100%" };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 330, background: "rgba(0,0,0,.5)", display: "grid", placeItems: "center" }}>
      <div onClick={(e) => e.stopPropagation()} className="panel" style={{ background: "var(--bg)", padding: 16, display: "grid", gap: 8, width: "min(520px, 94vw)", maxHeight: "88vh", overflowY: "auto" }}>
        <b style={{ fontSize: 17 }}>{String(row.name ?? row.title ?? "Item")}</b>
        <label className="label">{field}<select value={String(d[field] ?? "")} onChange={(e) => setD({ ...d, [field]: e.target.value })} style={inp}>{cols.map((c) => <option key={c}>{c}</option>)}</select></label>
        {keys.filter((k) => k !== field).map((k) => (
          <label key={k} className="label" style={{ display: "grid", gap: 2 }}>{k.replace(/_/g, " ")}
            {typeof row[k] === "boolean" ? <input type="checkbox" checked={!!d[k]} onChange={(e) => setD({ ...d, [k]: e.target.checked })} />
              : String(row[k] ?? "").length > 60 || /notes|description|summary/.test(k) ? <textarea value={String(d[k] ?? "")} onChange={(e) => setD({ ...d, [k]: e.target.value })} rows={3} style={{ ...inp, height: "auto", padding: 8 }} />
                : <input value={d[k] == null ? "" : String(d[k])} type={typeof row[k] === "number" ? "number" : "text"} onChange={(e) => setD({ ...d, [k]: typeof row[k] === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value })} style={inp} />}
          </label>
        ))}
        <div className={u.row} style={{ gap: 6, flexWrap: "wrap" }}>
          <button className="pill" data-active="true" onClick={async () => { const patch = Object.fromEntries(Object.entries(d).filter(([k, v]) => !skip.has(k) && v !== row[k])); if (Object.keys(patch).length) await ctx.write("update", table, patch, row.id); onClose(); }}>Save</button>
          {link && <a className="pill" href={link}>Open</a>}
          <button className="pill" onClick={async () => { if (confirm("Delete this? (it goes to the bin for 30 days)")) { await ctx.write("delete", table, undefined, row.id); onClose(); } }}>Delete</button>
          <button className="pill" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function Timer({ p, ctx }: { p: P; ctx: BlockCtx }) {
  const [mins, setMins] = useState<number>(p.minutes ?? 25);
  const [subject, setSubject] = useState<string>((p.options ?? [])[0] ?? "");
  const total = Math.round(mins * 60);
  const [left, setLeft] = useState(total);
  const [running, setRunning] = useState(false);
  const started = useRef<number | null>(null);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setLeft((l) => {
      if (l <= 1) {
        setRunning(false);
        if (p.logTo) void ctx.write("create", p.logTo, { minutes: Math.round(total / 60), label: p.label ?? null, subject: subject || null, ...(p.defaults ?? {}) });
        return 0;
      }
      return l - 1;
    }), 1000);
    return () => clearInterval(id);
  }, [running, p.logTo, p.label, p.defaults, total, ctx, subject]);
  const mm = String(Math.floor(left / 60)).padStart(2, "0"), ss = String(left % 60).padStart(2, "0");
  return (
    <div className={u.timer}>
      <Ring value={total - left} goal={total} plain />
      <div className="display">{mm}:{ss}</div>
      <div className={u.row}>
        <button className="pill" data-active={!running} onClick={() => { started.current ??= Date.now(); setRunning((r) => !r); }}>{running ? "Pause" : left === total ? "Start" : "Resume"}</button>
        <button className="pill" onClick={() => { setRunning(false); setLeft(total); }}>Reset</button>
        {p.logTo && left < total - 59 && left > 0 && (
          <button className="pill" onClick={() => {
            setRunning(false);
            void ctx.write("create", p.logTo, { minutes: Math.round((total - left) / 60), label: p.label ?? null, subject: subject || null, ...(p.defaults ?? {}) });
            setLeft(total);
          }}>Stop &amp; log {Math.round((total - left) / 60)} min</button>
        )}
      </div>
      {(p.options || p.choices) && (
        <div className={u.row}>
          {p.options && <select className={u.timerSel} value={subject} disabled={running} onChange={(e) => setSubject(e.target.value)}>{p.options.map((o: string) => <option key={o}>{o}</option>)}</select>}
          {p.choices && <select className={u.timerSel} value={mins} disabled={running} onChange={(e) => { setMins(Number(e.target.value)); setLeft(Number(e.target.value) * 60); }}>{p.choices.map((m: number) => <option key={m} value={m}>{m} min</option>)}</select>}
        </div>
      )}
    </div>
  );
}

function Flashcards({ p, rows }: { p: P; rows: Row[] }) {
  const cards: { front: string; back: string }[] = p.cards ?? rows.map((r) => ({ front: r[p.frontField ?? "front"], back: r[p.backField ?? "back"] }));
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  if (!cards.length) return <NoData />;
  const c = cards[i % cards.length];
  return (
    <div className={u.flash}>
      <button className={u.flashCard} data-flip={flip} onClick={() => setFlip((f) => !f)}>
        <span><RichText text={flip ? c.back : c.front} /></span>
        <small className="label">{flip ? "answer" : "tap to flip"} · {i % cards.length + 1}/{cards.length}</small>
      </button>
      <div className={u.row}>
        <button className="pill" onClick={() => { setFlip(false); setI((n) => (n - 1 + cards.length) % cards.length); }}>Back</button>
        <button className="pill" data-active="true" onClick={() => { setFlip(false); setI((n) => n + 1); }}>Next</button>
      </div>
    </div>
  );
}

function Quiz({ p }: { p: P }) {
  const qs: { q: string; choices: string[]; answer: number | string }[] = p.questions ?? [];
  const [picked, setPicked] = useState<Record<number, number>>({});
  if (!qs.length) return <NoData />;
  const correct = (i: number) => (typeof qs[i].answer === "number" ? qs[i].answer : qs[i].choices.indexOf(String(qs[i].answer)));
  const score = Object.entries(picked).filter(([i, c]) => correct(Number(i)) === c).length;
  return (
    <div className={u.quiz}>
      {qs.map((q, i) => (
        <div key={i}>
          <p>{i + 1}. {q.q}</p>
          <div className={u.choices}>
            {q.choices.map((c, ci) => (
              <button key={ci} disabled={picked[i] !== undefined}
                data-state={picked[i] === undefined ? undefined : ci === correct(i) ? "right" : picked[i] === ci ? "wrong" : undefined}
                onClick={() => setPicked((p0) => ({ ...p0, [i]: ci }))}>{c}</button>
            ))}
          </div>
        </div>
      ))}
      <div className="label">Score {score} / {qs.length}{Object.keys(picked).length < qs.length ? " so far" : ""}</div>
    </div>
  );
}

function Media({ p }: { p: P }) {
  const src = String(p.src ?? "");
  if (!src) return <NoData />;
  const yt = /(?:youtu\.be\/|v=)([\w-]{11})/.exec(src)?.[1];
  if (p.kind === "youtube" || yt) return <iframe className={u.media} src={`https://www.youtube-nocookie.com/embed/${yt ?? src}`} allow="encrypted-media; picture-in-picture" allowFullScreen title={p.title ?? "Video"} />;
  if (p.kind === "video") return <video className={u.media} src={src} controls />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={u.media} src={src} alt={p.alt ?? ""} />;
}

function Wave() {
  return (
    <svg className={u.wave} viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden>
      {Array.from({ length: 14 }, (_, i) => (
        <path key={i} d={`M0 40 C 60 ${40 - 30 + i * 2}, 120 ${40 + 30 - i * 2}, 200 40 S 340 ${40 - 24 + i}, 400 40`}
          fill="none" stroke={`var(--chart-${(i % 2) + 1})`} strokeOpacity={0.15 + i * 0.04} strokeWidth="1" style={{ animationDelay: `${-i * 0.35}s` }} />
      ))}
    </svg>
  );
}

/** Untrusted HTML from Apollo: sandboxed (scripts, no same-origin), no network (CSP). */
function Custom({ p, data }: { p: P; data?: QueryResult }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(Number(p.height) || 220);
  const vars = useMemo(() => {
    if (typeof window === "undefined") return "";
    const cs = getComputedStyle(document.documentElement);
    return ["--bg", "--surface", "--surface-2", "--border", "--text", "--text-dim", "--accent", "--accent-2", "--chart-1", "--chart-2", "--chart-3", "--chart-4", "--radius-sm"]
      .map((k) => `${k}:${cs.getPropertyValue(k)};`).join("");
  }, []);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<style>:root{${vars}}html,body{margin:0;background:transparent;color:var(--text);font:14px system-ui,sans-serif}</style>
<script>window.addEventListener("message",e=>{if(e.data&&e.data.type==="noesis:data"){window.noesisData=e.data;window.dispatchEvent(new CustomEvent("noesis-data",{detail:e.data}))}});
new ResizeObserver(()=>parent.postMessage({type:"noesis:height",h:document.documentElement.scrollHeight},"*")).observe(document.documentElement);</script>
</head><body>${String(p.html ?? "")}</body></html>`;
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      if (e.data?.type === "noesis:height") setH(Math.min(900, Math.max(60, Number(e.data.h) || 0)));
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);
  const send = () => ref.current?.contentWindow?.postMessage({ type: "noesis:data", rows: data?.rows ?? [], value: data?.value ?? null, series: data?.series ?? [] }, "*");
  useEffect(send, [data]);
  return <iframe ref={ref} className={u.custom} sandbox="allow-scripts" srcDoc={doc} style={{ height: h }} onLoad={send} title={p.title ?? "Custom widget"} />;
}

export function Markdown({ text }: { text: string }) {
  // Markdown + LaTeX maths (KaTeX)
  return <RichText text={text} />;
}

/* ---------- dispatcher ---------- */

/** One block failing (a blocked engine, a site the school network blocks, bad data) never takes the page down:
 *  it shows a small message with Retry instead. */
class BlockBoundary extends Component<{ name: string; children: React.ReactNode }, { err: string | null; key: number }> {
  state = { err: null as string | null, key: 0 };
  static getDerivedStateFromError(e: Error) { return { err: e?.message ?? "error" }; }
  componentDidCatch(e: Error) { console.error(`block ${this.props.name} failed:`, e); }
  render() {
    if (this.state.err) return <div className={u.nodata}>This part couldn&apos;t load here{/chunk|load|fetch|network/i.test(this.state.err) ? " (the network may be blocking it)" : ""}. <button className="pill" onClick={() => this.setState((s) => ({ err: null, key: s.key + 1 }))}>Retry</button></div>;
    return <Fragment key={this.state.key}>{this.props.children}</Fragment>;
  }
}
export function BlockView({ block, ctx }: { block: Block; ctx: BlockCtx }) {
  return <BlockBoundary name={block.type}><BlockViewInner block={block} ctx={ctx} /></BlockBoundary>;
}
function BlockViewInner({ block, ctx }: { block: Block; ctx: BlockCtx }) {
  const p: P = block.props ?? {};
  const d = ctx.data;
  if (d?.error) return <div className={u.nodata}>{d.error}</div>;
  const rows = d?.rows ?? [];
  const series = seriesOf(d) ?? [];
  const table = block.bind?.table ?? p.table;
  switch (block.type) {
    case "heading": return <h2 className={`display ${u.heading}`}>{p.text ?? block.title}</h2>;
    case "text": return <Markdown text={p.text ?? ""} />;
    case "stat": {
      const v = block.bind ? valueOf(d) : (p.value ?? null);
      return (
        <div className={u.stat}>
          <div className="display">{fmt(v, p.unit)}</div>
          {p.goal != null && v != null && <small>of {fmt(p.goal, p.unit)} goal</small>}
          {series.length > 1 && <Spark series={series} area h={40} />}
        </div>
      );
    }
    case "sparkline": return <Spark series={series} />;
    case "line": return <Spark series={series} h={150} markers axes unit={p.unit} />;
    case "area": return <Spark series={series} area h={150} axes unit={p.unit} />;
    case "bar": return <Bars series={series} unit={p.unit} />;
    case "ring": return <Ring value={valueOf(d)} goal={p.goal} label={p.label} unit={p.unit} />;
    case "donut": return <Donut series={series} />;
    case "heatmap": return <Heatmap series={series} />;
    case "table": return <Table p={p} rows={rows} />;
    case "list": return <List p={p} rows={rows} ctx={ctx} table={table} />;
    case "form": return <Form p={p} ctx={ctx} />;
    case "kanban": return <Kanban p={p} rows={rows} ctx={ctx} table={table} />;
    case "timer": return <Timer p={p} ctx={ctx} />;
    case "flashcards": return <Flashcards p={p} rows={rows} />;
    case "quiz": return <Quiz p={p} />;
    case "media": return <Media p={p} />;
    case "wave": return <Wave />;
    case "custom": return <Custom p={p} data={d} />;
    case "review": return <Review p={p} />;
    case "ask": return <AskBlock p={p} />;
    case "scores": return <ScoresBlock p={p} ctx={ctx} />;
    case "brain": return <BrainGame p={p} ctx={ctx} />;
    case "geo": return <GeoQuiz p={p} ctx={ctx} />;
    case "sync": return <SyncBlock p={p} ctx={ctx} />;
    case "timetable": return <Timetable p={p} ctx={ctx} />;
    case "agenda": return <Agenda p={p} />;
    case "tile": return <Tile p={p} ctx={ctx} />;
    case "insights": return <Insights />;
    case "history": return <ScoreHistory />;
    case "inbox": return <InboxList p={p} ctx={ctx} />;
    case "cards": return <CardMemory ctx={ctx} />;
    case "streaks": return <Streaks p={p} />;
    case "countdown": return <Countdown p={p} ctx={ctx} />;
    case "chessboard": return <AnalysisBoard ctx={ctx} p={p} />;
    case "openings": return <OpeningTrainer ctx={ctx} />;
    case "puzzles": return <Puzzles ctx={ctx} />;
    case "gamereview": return <GameReview ctx={ctx} p={p} />;
    case "questionbank": return <QuestionBank ctx={ctx} />;
    case "paperlibrary": return <PaperLibrary />;
    case "microsoft": return <MicrosoftBlock ctx={ctx} />;
    case "spotify": return <SpotifyBlock />;
    case "pc_rules": return <PcRulesBlock />;
    case "pc_control": return <PcControlBlock />;
    case "recurringreminders": return <RecurringRemindersBlock />;
    case "srqueue": return <SrQueue />;
    case "srdue": return <SrDue />;
    case "srbadge": return <SrBadge p={p} />;
    case "srsettings": return <SrSettingsBlock />;
    case "srgeo": return <SrGeo />;
    case "desksettings": return <DeskSettings />;
    case "studyroom": return <StudyRoom />;
    case "continue": return <ContinueBlock />;
    case "sharemanager": return <ShareManager p={p} />;
    case "practicegames": return <PracticeGames />;
    case "exerciselookup": return <ExerciseLookup />;
    case "pastpaperminer": return <PastPaperMiner />;
    case "homeworkchecker": return <HomeworkChecker />;
    case "masterymap": return <MasteryMap />;
    case "lifeinsights": return <LifeInsights />;
    case "uniapps": return <UniApps />;
    case "offlinepack": return <OfflinePack />;
    case "revisiontimetable": return <RevisionTimetable />;
    case "telegram": return <TelegramPanel />;
    case "schoolworkplan": return <SchoolworkPlan />;
    case "dailyform": return <DailyForm />;
    case "classprogress": return <ClassProgress />;
    case "noteshub": return <NotesHub />;
    case "revisionpages": return <RevisionPages />;
    case "revisionvideos": return <RevisionVideos />;
    case "documents": return <DocumentsBlock />;
    case "srcharts": return <SrCharts p={p} />;
    case "usagejobs": return <UsageJobs ctx={ctx} />;
    case "filemanager": return <FilesBlock />;
    case "routinespage": return <RoutinesPage />;
    case "upcomingtests": return <UpcomingTests p={p} />;
    case "spec": return <SpecBlock />;
    case "weakspec": return <WeakSpec p={p} />;
    case "specreview": return <SpecReview />;
    case "blurt": return <Blurt />;
    case "readiness": return <Readiness />;
    case "calibration": return <Calibration />;
    case "gradeboundaries": return <GradeBoundaries />;
    case "mistakepatterns": return <MistakePatterns />;
    case "gradetrend": return <GradeTrend />;
    case "papergrid": return <PaperGrid />;
    case "studyactions": return <StudyActions />;
    case "subjectbalance": return <SubjectBalance />;
    case "planvsdone": return <PlanVsDone />;
    case "studystreak": return <StudyStreak />;
    case "commandwords": return <CommandWords />;
    case "spectimer": return <SpecTimer />;
    case "build": return <BuildBlock />;
    case "gradepredictor": return <GradePredictor ctx={ctx} />;
    case "prs": return <PersonalRecords ctx={ctx} />;
    case "habits": return <Habits ctx={ctx} />;
    case "booketa": return <BookEta ctx={ctx} />;
    case "chessopenings": return <ChessOpenings ctx={ctx} />;
    case "wordofday": return <WordOfDay ctx={ctx} />;
    case "workoutplanner": return <WorkoutPlanner ctx={ctx} />;
    case "schoolanalysis": return <SchoolAnalysisBlock ctx={ctx} />;
    case "schooltest": return <SchoolTestForm ctx={ctx} />;
    case "specrag": return <SpecRag ctx={ctx} />;
    case "knowledge": return <KnowledgeBlock />;
    case "water": return <WaterBlock ctx={ctx} />;
    case "nextrevise": return <NextRevise ctx={ctx} />;
    case "monthcalendar": return <MonthCalendar />;
    case "shoppinglist": return <ShoppingList ctx={ctx} />;
    case "uniexplorer": return <UniExplorer ctx={ctx} />;
    case "mealplanner": return <MealPlanner />;
    case "mealplanview": return <MealPlanView ctx={ctx} />;
    case "todos": return <TodoBoard />;
    case "clipboard": return <ClipboardBoard />;
    case "voiceusage": return <VoiceUsage />;
    case "recipebook": return <RecipeBook ctx={ctx} />;
    case "bookrecs": return <BookRecs ctx={ctx} />;
    case "planshare": return <PlanShare ctx={ctx} />;
    case "langconversation": return <LanguageConversation />;
    case "chessstats": return <ChessStats ctx={ctx} />;
    case "geostats": return <GeoStats ctx={ctx} />;
    case "screentime": return <ScreenTimeBlock ctx={ctx} />;
    case "deepstats": return <DeepStats p={p} />;
    case "benchmark": return <Benchmark ctx={ctx} p={p} />;
    case "poker": return <PokerTable ctx={ctx} />;
  }
}
