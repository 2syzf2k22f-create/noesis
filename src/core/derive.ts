// Derived fields computed in code on write (never by the AI).
export function derive(table: string, data: Record<string, unknown>) {
  if (table === "sets") {
    const w = Number(data.weight_kg), r = Number(data.reps);
    if (Number.isFinite(w) && Number.isFinite(r)) data.volume = Math.round(w * r * 10) / 10;
  }
  if (table === "poker_sessions") {
    const b = Number(data.buy_in), c = Number(data.cash_out);
    if (Number.isFinite(b) && Number.isFinite(c)) data.profit = Math.round((c - b) * 100) / 100;
  }
  if (table === "past_papers" || table === "past_paper_topics" || table === "question_attempts" || table === "school_tests") {
    const m = Number(table === "school_tests" ? data.score : data.marks), t = Number(data.total);
    if (Number.isFinite(m) && Number.isFinite(t) && t > 0) data.pct = Math.round((m / t) * 1000) / 10;
  }
  if (table === "todos") {
    // the kind follows the dates: none = general, one day = day, a start and an end = range
    for (const k of ["date", "end_date"]) if (data[k] === "") data[k] = null;
    if (typeof data.date === "string") data.date = data.date.slice(0, 10);
    if (typeof data.end_date === "string") data.end_date = data.end_date.slice(0, 10);
    if ("date" in data || "end_date" in data) {
      if (!data.date && data.end_date) { data.date = data.end_date; data.end_date = null; }
      if (data.date && data.end_date && String(data.end_date) < String(data.date)) [data.date, data.end_date] = [data.end_date, data.date];
      if (data.date && data.end_date === data.date) data.end_date = null;
      data.kind = data.date ? (data.end_date ? "range" : "day") : "general";
    }
    if (typeof data.done === "boolean") data.done_at = data.done ? (data.done_at ?? new Date().toISOString()) : null;
    if (data.minutes === "") data.minutes = null; else if (data.minutes != null) data.minutes = Number(data.minutes) || null;
  }
  if (table === "timetable" && typeof data.day === "string") data.day = parseInt(data.day, 10) || 1;
  return data;
}
