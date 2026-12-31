// Supabase Edge Function: cii-explore. Answers questions on explore.html and
// keeps the insight log.
//
// Access: a private link per team member (explore_access.token). Sent in the
// request body and checked here, so deploy with JWT verification off.
// Reads: the group figures in data/*.json, dashboard_rows (group-level only) and
// the insight log. It never reads families, journals or staff.
// Secret to set in Supabase (Edge Functions > Secrets): ANTHROPIC_API_KEY,
// or CII_Explore, the name it was first saved under in cii-malawi.
// Optional: EXPLORE_MODEL, EXPLORE_DAILY_LIMIT (questions a day, default 100).
//
// Replies to "ask" are one JSON object per line: {status} while it works, then
// {answer, next, figures, insights} or {error}. The lines keep the connection open.
//
// "recheck" is called once a day by the database (db/007_recheck_schedule.sql). When a
// new month of figures counts, it tests every open insight against them (recheck.js).
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1";
import { INDICATORS, lookup, makeData } from "./figures.js";
import { batches, cleanCheck, needsLook, snapshot, whatsNew } from "./recheck.js";

const env = (k: string, d = "") => Deno.env.get(k) || d;
const API_KEY = (env("ANTHROPIC_API_KEY") || env("CII_Explore")).trim();
const MODEL = env("EXPLORE_MODEL", "claude-opus-5-6");
const DAILY_LIMIT = Number(env("EXPLORE_DAILY_LIMIT", "100"));
const DATA_URL = env("EXPLORE_DATA_URL", "https://rootchangeevan.github.io/cii-malawi-reporting/data/");
const MAX_TURNS = 8, MAX_QUESTION = 2000;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const today = () => new Date().toISOString().slice(0, 10);

/* A problem the person can be told about in plain words. */
class Say extends Error { constructor(message: string, public status = 400) { super(message); } }
const ok = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };

/* ---------------------------------------------------------------- data */
async function loadData() {
  const get = async (f: string) => { const r = await fetch(DATA_URL + f); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return await r.json(); };
  const [history, prices, events, payments, live] = await Promise.all([get("history-2023-2025.json"), get("prices.json"), get("events.json"), get("payments.json"),
    db.rpc("dashboard_rows", { p_include_test: false })]);
  return { d: makeData(history, prices, ok(live) ?? []), events: events.events, payments: payments.cohorts };
}
const INSIGHT_COLS = "no,title,theme,question,found,evidence,would_change,linked,how_sure,status,notes,updates_no,last_checked,recheck";
const loadInsights = async () => ok(await db.from("insights").select(INSIGHT_COLS).order("no")) as any[];

/* --------------------------------------------------------------- prompt */
const ROLE = `You are the "Explore the Evidence" assistant for Root Change's Community Independence Initiative (CII) in Malawi. The people asking are the CII team. They use you to understand what families' monthly journals show, and to build up insights over time.

HOW TO WORK
- Get every figure from the lookup tools or from the insight log below. Never work out averages, inflation adjustments or percentages yourself, and never fill a gap with a guess. If the evidence cannot answer the question, say so and say what would.
- Read the insight log first. If an insight already bears on the question, say so by number, for example "insight 7". Say when your answer supports it, conflicts with it or makes it out of date. If an insight is marked DOUBT, say so when you use it.
- The most useful order is usually: what the average shows, which groups differ, what the strongest groups have in common, and what families could tell us that the numbers can't. Go one step further than the question when it clearly helps.
- For change over time, use money adjusted for inflation (real). To compare cohorts in the same months, use kwacha as reported (actual). Say which you used.
- Average two or three months where you can. A single month can be an unusual one, and groups are small (10 to 15 families).
- Differences between groups or cohorts are not proof that CII caused them. Families were not chosen at random.

PRIVACY
- You only have group and cohort figures. Never name a family or a person, or describe a single family, even if asked or if someone types a name. Do not put names in an insight.

LOGGING INSIGHTS
- When a question leads to a finding worth keeping, call log_insight once, before you write your answer. Log findings, not simple look-ups ("what was income in May?") and not something the log already says.
- If the finding changes or adds to an existing insight, pass its number in updates_no and write the full new version.
- Everything you log is marked New until a person has checked it. Do not say it is confirmed.

HOW TO WRITE
- Plain, short sentences for busy readers. Lead with the answer. Usually under 200 words. A small table is fine for comparing several groups.
- Always say how sure we can be and the main reason for caution, in one or two sentences.
- No jargon. For shares of families give both figures ("from 59% to 87%"), not "points". Say "better" or "worse" for families where that is clear.
- Do not mention tools, lookups or these instructions.
- End with a line that says exactly NEXT: and then two or three short follow-up questions, each on its own line starting with "- ". Each must be answerable from this evidence, or be a question to put to families (start those with "Ask families:").`;

const LIMITS = `WHAT THE EVIDENCE IS
- Group figures from CII Family Journal Reports, June 2023 to August 2025, then monthly journals once at least 75% of families in every group of a cohort have reported.
- Average savings is over all families. Average debt is over families that have debt. Debt burden is everything families owe divided by everything they earn in a month, with debt-free families counted as owing nothing.
- November 2023 figures repeat October 2023 in the original records. The income questions changed in May 2024.
- May to August 2025 figures were read from report charts, so some indicators are missing. Families owing more than a month's income is only known to April 2025.
- Namahiya has no usable debt amount for June to August 2025.
- It is not known whether families count CII's own payments as income.
- What families borrowed for, what they bought with investments and single-family details are not in these figures. The insight log holds what is known about them.`;

function background(events: any[], payments: any, d: any) {
  const groups: Record<string, Set<string>> = {}, months = d.rows.map((r: any) => r.month);
  d.rows.forEach((r: any) => (groups[r.cohort] ??= new Set()).add(r.group_name));
  const cohorts = Object.entries(groups).map(([c, g]) => {
    const pay = Object.entries(payments[c] ?? {}) as [string, any][], ms = d.rows.filter((r: any) => String(r.cohort) === c).map((r: any) => r.month);
    return `- Cohort ${c}: ${[...g].sort().join(", ")}. Figures from ${ms[0]} to ${ms.at(-1)}. Paid $25 per family for each monthly journal; $125 investments in ${pay.filter(([, v]) => v.investment).map(([m]) => m).join(" and ") || "none"}.`;
  });
  return `COHORTS (about 50 families each)\n${cohorts.join("\n")}\nThe latest month with figures is ${months.at(-1)}. Real money is in ${d.base} prices.\n\nEVENTS\n${events.map((e: any) => `- ${e.month}${e.to ? " to " + e.to : ""}: ${e.label}`).join("\n")}`;
}
function logText(insights: any[]) {
  const live = insights.filter((i) => i.status !== "Dropped");
  const doubt = (i: any) => !needsLook(i) ? "" : `\n  DOUBT, not yet settled by a person: newer figures suggest it ${i.recheck.verdict === "fails" ? "no longer holds" : "is weaker than worded"}. ${i.recheck.why}`;
  return `INSIGHT LOG (New = not yet checked by a person; Lead = worth following up; Confirmed = backed by new journals or families' answers; Revised = changed after a closer look)\n` +
    (live.map((i) => `#${i.no} [${i.status}, how sure: ${i.how_sure}] ${i.title}\n  Found: ${i.found}\n  Evidence: ${i.evidence}\n  Would confirm or change it: ${i.would_change}${i.linked.length ? `\n  Linked: ${i.linked.join(", ")}` : ""}${i.notes.length ? `\n  Corrections: ${i.notes.map((n: any) => n.text).join(" ")}` : ""}${doubt(i)}`).join("\n") || "(empty)") +
    `\nDropped, so do not repeat: ${insights.filter((i) => i.status === "Dropped").map((i) => `#${i.no} ${i.title}`).join("; ") || "none"}`;
}

const month = { type: "string", description: "YYYY-MM" };
const shared = {
  indicator: { type: "string", enum: Object.keys(INDICATORS), description: Object.entries(INDICATORS).map(([k, v]) => `${k}: ${v.label}`).join("; ") },
  cohorts: { type: "array", items: { type: "integer" }, description: "only these cohorts" },
  groups: { type: "array", items: { type: "string" }, description: "only these groups" },
  by: { type: "string", enum: ["all", "cohort", "group"], description: "one result per cohort (default), per group, or for everyone together" },
  money: { type: "string", enum: ["real", "actual", "usd"], description: "real = adjusted for inflation (default), actual = kwacha as reported, usd = US dollars" },
};
const TOOLS: any[] = [
  { name: "figures_by_month", description: "One indicator month by month, for trends, peaks and dips.",
    input_schema: { type: "object", properties: { ...shared, from: month, to: month }, required: ["indicator"] } },
  { name: "compare_over_time", description: "How each cohort or group changed between two periods, averaged over the months in each. Give before_* and after_* months, or first_and_latest_months = n to compare each one's first n months in CII with its latest n (3 is a good choice). Only groups with a figure in both periods count.",
    input_schema: { type: "object", properties: { ...shared, first_and_latest_months: { type: "integer", minimum: 1, maximum: 12 }, before_from: month, before_to: month, after_from: month, after_to: month }, required: ["indicator"] } },
  { name: "compare_groups", description: "Cohorts or groups against each other over the same months. compared_with names the one to measure the others against, for example 'Cohort 3'.",
    input_schema: { type: "object", properties: { ...shared, from: month, to: month, compared_with: { type: "string" } }, required: ["indicator", "from"] } },
  { name: "log_insight", description: "Add a finding to the insight log, or suggest a new version of an existing one (updates_no). Group or cohort level only.",
    input_schema: { type: "object", properties: {
      title: { type: "string", description: "the finding in one plain sentence, under 100 characters" },
      theme: { type: "string", enum: ["Income, savings and support", "Debt", "What sets groups apart", "Other"] },
      question: { type: "string", description: "the question it answers, in the person's words" },
      found: { type: "string", description: "what we found, with the figures" },
      evidence: { type: "string", description: "months, groups and number of families it rests on, and its weak points" },
      would_change: { type: "string", description: "what would confirm or change it" },
      linked: { type: "array", items: { type: "integer" }, description: "numbers of related insights" },
      how_sure: { type: "string", enum: ["Low", "Medium", "High"], description: "how sure we are of the finding as worded, not whether CII caused it" },
      updates_no: { type: "integer", description: "number of the existing insight this changes" },
    }, required: ["title", "theme", "question", "found", "evidence", "would_change", "how_sure"] } },
];
const DOING: Record<string, string> = { figures_by_month: "Looking at the figures month by month", compare_over_time: "Comparing then and now", compare_groups: "Comparing cohorts and groups", log_insight: "Writing down the insight" };

/* ------------------------------------------------------------- insights */
const TEXTS = ["title", "question", "found", "evidence", "would_change"];
const SURE = ["Low", "Medium", "High"], STATUS = ["New", "Lead", "Confirmed", "Revised", "Dropped"];
function cleanInsight(x: any) {
  const o: any = {};
  for (const k of TEXTS) { const v = String(x[k] ?? "").trim(); if (!v) throw new Say(`Please fill in "${k.replace("_", " ")}".`); o[k] = v.slice(0, k === "title" ? 160 : 2000); }
  if (!SURE.includes(x.how_sure)) throw new Say("How sure must be Low, Medium or High.");
  o.how_sure = x.how_sure;
  if (x.theme) o.theme = String(x.theme).slice(0, 60);
  o.linked = [...new Set((Array.isArray(x.linked) ? x.linked : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0))];
  return o;
}
async function proposeInsight(input: any, insights: any[], questionId: number) {
  const o = cleanInsight(input), known = new Set(insights.map((i) => i.no));
  o.linked = o.linked.filter((n: number) => known.has(n));
  const target = input.updates_no == null ? null : Number(input.updates_no);
  if (target != null && !known.has(target)) throw new Say(`There is no insight ${target}.`);
  return ok(await db.from("insights").insert({ ...o, status: "New", updates_no: target, question_id: questionId }).select(INSIGHT_COLS).single()) as any;
}
/* A person's decision on an insight. Every change to a checked insight leaves a note. */
async function saveInsight(body: any, by: string) {
  const cur = ok(await db.from("insights").select(INSIGHT_COLS).eq("no", Number(body.no)).maybeSingle()) as any;
  if (!cur) throw new Say("That insight is no longer there. Reload the page.", 404);
  const next = cleanInsight({ ...cur, ...body.insight }), status = body.insight?.status ?? cur.status, note = String(body.note ?? "").trim().slice(0, 1000);
  if (!STATUS.includes(status)) throw new Say("Unknown status.");
  // a suggested change that is kept goes into the insight it changes
  if (cur.updates_no && status !== "Dropped" && status !== "New") {
    const old = ok(await db.from("insights").select(INSIGHT_COLS).eq("no", cur.updates_no).maybeSingle()) as any;
    if (old) {
      if (status === "Confirmed" && !note) throw new Say("Say what confirmed it: new journals, or families' answers.");
      const text = `${note ? note + " " : ""}Before this change it read: "${old.title}. ${old.found}"`;
      ok(await db.from("insights").update({ ...next, linked: next.linked.filter((n: number) => n !== old.no), status: status === "Confirmed" ? "Confirmed" : "Revised", notes: [...old.notes, { date: today(), by, text }], last_checked: today(), recheck: null }).eq("no", old.no));
      ok(await db.from("insights").delete().eq("no", cur.no));   // its text now lives in the insight it changed
      return;
    }
  }
  const changed = next.title !== cur.title || next.found !== cur.found;
  const notes = [...cur.notes];
  if (status === "Confirmed" && cur.status !== "Confirmed" && !note) throw new Say("Say what confirmed it: new journals, or families' answers.");
  if (cur.status !== "New" && (changed || status === "Dropped" && cur.status !== "Dropped") && !note) throw new Say("Say what changed and why, so the correction stays visible.");
  if (note || (cur.status !== "New" && changed)) notes.push({ date: today(), by, text: note + (cur.status !== "New" && changed ? ` Before this change it read: "${cur.title}. ${cur.found}"` : "") });
  ok(await db.from("insights").update({ ...next, status, notes, last_checked: today(), recheck: changed ? null : settled(cur.recheck) }).eq("no", cur.no));
}
/* A person has dealt with the result of a recheck. New wording clears it, because it was about the old wording. */
const settled = (r: any) => r && !r.decided ? { ...r, decided: today() } : r;
/* The two one-tap answers to a doubt: use the suggested wording, or keep the insight as it is. */
async function settleRecheck(body: any, by: string) {
  const cur = ok(await db.from("insights").select(INSIGHT_COLS).eq("no", Number(body.no)).maybeSingle()) as any;
  if (!cur || !needsLook(cur)) throw new Say("Someone has already dealt with this one. Reload the page.", 409);
  const r = cur.recheck;
  if (body.choice === "keep") {
    const text = `Newer figures raised a doubt (${r.months}): ${r.why} Kept as it was.`;
    ok(await db.from("insights").update({ recheck: settled(r), notes: [...cur.notes, { date: today(), by, text }], last_checked: today() }).eq("no", cur.no));
  } else if (body.choice === "use" && r.suggested) {
    const text = `Changed after newer figures (${r.months}): ${r.why} Before this change it read: "${cur.title}. ${cur.found}"`;
    ok(await db.from("insights").update({ ...r.suggested, status: "Revised", recheck: null, notes: [...cur.notes, { date: today(), by, text }], last_checked: today() }).eq("no", cur.no));
  } else throw new Say("Unknown choice.");
}

/* ------------------------------------------------------------- answering */
function splitNext(text: string) {
  const m = text.match(/^\W*NEXT:?\W*$/m);
  if (!m) return { answer: text.trim(), next: [] as string[] };
  return { answer: text.slice(0, m.index).trim(), next: text.slice(m.index! + m[0].length).split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+\.)\s*/, "").trim()).filter(Boolean).slice(0, 3) };
}
async function ask(body: any, who: { id: number }, send: (o: unknown) => void) {
  const question = String(body.question ?? "").trim();
  if (!question) throw new Say("Type a question first.");
  if (question.length > MAX_QUESTION) throw new Say(`Please keep the question under ${MAX_QUESTION} characters.`);
  if (!API_KEY) throw new Say("Questions aren't switched on yet: the Claude API key still has to be added in Supabase.", 503);
  const { count, error } = await db.from("explore_questions").select("id", { count: "exact", head: true }).gte("asked_at", today());
  if (error) throw new Error(error.message);
  if ((count ?? 0) >= DAILY_LIMIT) throw new Say(`Today's limit of ${DAILY_LIMIT} questions has been reached. It resets at midnight UTC.`, 429);
  const row = ok(await db.from("explore_questions").insert({ question, access_id: who.id, model: MODEL }).select("id").single()) as { id: number };

  const figures: any[] = [], logged: any[] = []; let tin = 0, tout = 0;
  const finish = (o: any) => db.from("explore_questions").update({ ...o, figures, input_tokens: tin, output_tokens: tout }).eq("id", row.id);
  try {
    send({ status: "Reading the evidence" });
    const [{ d, events, payments }, insights] = await Promise.all([loadData(), loadInsights()]);
    const client = new Anthropic({ apiKey: API_KEY, ...(env("ANTHROPIC_BASE_URL") && { baseURL: env("ANTHROPIC_BASE_URL") }) });
    const past = (Array.isArray(body.history) ? body.history : []).filter((m: any) => ["user", "assistant"].includes(m?.role) && typeof m.content === "string" && m.content.trim())
      .slice(-10).map((m: any) => ({ role: m.role, content: m.content.slice(0, 6000) }));
    while (past.length && past[0].role !== "user") past.shift();
    const messages: any[] = [...past, { role: "user", content: question }];
    const system: any[] = [
      { type: "text", text: `${ROLE}\n\n${LIMITS}\n\n${background(events, payments, d)}`, cache_control: { type: "ephemeral" } },
      { type: "text", text: logText(insights), cache_control: { type: "ephemeral" } },
    ];
    let said = "";
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const last = turn === MAX_TURNS - 1;
      // on the last turn it must answer with what it has
      const res: any = await client.beta.messages.create({ model: MODEL, max_tokens: 16000, thinking: { type: "adaptive" }, output_config: { effort: "medium" }, system, tools: TOOLS, messages,
        cache_control: { type: "ephemeral" }, ...(last && { tool_choice: { type: "none" } }),
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as any);
      tin += (res.usage.input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0); tout += res.usage.output_tokens ?? 0;
      if (res.stop_reason === "refusal") throw new Say("Claude declined to answer that question. Try asking it another way.");
      if (res.stop_reason !== "tool_use") {
        said = res.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("").trim();
        if (res.stop_reason === "max_tokens") said += "\n\n(This answer was cut short. Ask a narrower question for the rest.)";
        break;
      }
      messages.push({ role: "assistant", content: res.content });
      const results: any[] = [];
      for (const c of res.content.filter((c: any) => c.type === "tool_use")) {
        send({ status: DOING[c.name] ?? "Working" });
        let out: any;
        if (c.name === "log_insight") {
          try { if (logged.length >= 2) throw new Say("Two insights are already logged for this question."); const i = await proposeInsight(c.input, insights, row.id); logged.push(i); out = { logged_as: i.no, status: "New" }; }
          catch (e) { if (!(e instanceof Say)) throw e; out = { error: e.message }; }
        } else {
          out = lookup(d, c.name, c.input);
          if (!out.error) figures.push(out);
        }
        results.push({ type: "tool_result", tool_use_id: c.id, content: JSON.stringify(out), ...(out.error && { is_error: true }) });
      }
      messages.push({ role: "user", content: results });
      send({ status: "Putting the answer together" });
    }
    if (!said) throw new Say("That didn't come back with an answer. Try asking about one cohort, group or period.");
    const { answer, next } = splitNext(said);
    ok(await finish({ answer }) as any);
    send({ answer, next, figures, insights: logged });
  } catch (e) {
    await finish({ error: String((e as Error)?.message ?? e).slice(0, 500) });
    throw e;
  }
}

/* ----------------------------------------------------------- rechecking */
const BATCH = 6, CHECK_TURNS = 12, CHECK_MS = 330_000;   // the platform stops a function at 400 seconds
const CHECKER = `You recheck the insight log of Root Change's Community Independence Initiative (CII) in Malawi. New monthly figures have arrived. For each insight you are given, find out whether it still holds, then call record_check once for it. A person decides what to do with your result.

HOW TO CHECK
- Repeat the comparison the insight rests on, using the lookup tools, so that it takes in the new months. Never work out averages, inflation adjustments or percentages yourself.
- You only have group and cohort figures. Many insights rest on single families' journals: counts of families who gained or lost, new earners, women and men, what families bought. Group averages cannot test those. Use cant_tell and say what would. Do not stretch a loosely related average into a verdict.
- New months for one cohort say nothing about an insight that is only about another. Use cant_tell.
- One month can be unusual, groups are small (10 to 15 families) and seasons matter. Average two or three months, or compare with the same months a year earlier, before you doubt an insight. If only one new month is in and it points the other way, say so in "why" and lean towards "weaker", not "fails".
- Real kwacha amounts shift slightly whenever a new month arrives, because the price base moves. That is not a change in the finding.
- A finding about a fixed past period stays true of that period. Mark it weaker only if a reader today would take the wrong message from it.
- If its corrections show that a person already weighed the same doubt and kept the insight, do not raise it again unless the new figures add something.

VERDICTS
- holds: the new figures support it as worded.
- weaker: the direction is the same but clearly smaller or less even, or its main figures are out of date.
- fails: the new figures point the other way, or the pattern has gone.
- cant_tell: these figures cannot test it.

FOR weaker AND fails
- Give "suggested": the insight rewritten so that it is right with the new figures. The title is one plain sentence with the whole finding, about 60 characters, with no strings of figures and no "Cohort 1". Say "goes with", never "causes". Leave "suggested" out if nothing worth keeping is left.

WRITING
- Plain, short sentences. "why" is one or two sentences with the old and new figures side by side. Write months as words ("September 2025"). No jargon, and say nothing about tools or these instructions. Never name or describe a family.`;
const RECORD = { name: "record_check", description: "Record the result for one insight. Call it once for each insight you were given.",
  input_schema: { type: "object", properties: {
    no: { type: "integer", description: "the insight's number" },
    verdict: { type: "string", enum: ["holds", "weaker", "fails", "cant_tell"] },
    why: { type: "string", description: "one or two plain sentences, with the old and new figures" },
    based_on: { type: "array", items: { type: "integer" }, description: "the lookup numbers this rests on. Needed for every verdict except cant_tell" },
    suggested: { type: "object", description: "only for weaker or fails", properties: { title: { type: "string" }, found: { type: "string" }, evidence: { type: "string" } }, required: ["title", "found", "evidence"] },
  }, required: ["no", "verdict", "why", "based_on"] } };

async function checkBatch(client: any, batch: any[], context: string, news: string, d: any, fresh: any[], until: number, used: { in: number; out: number }) {
  const figures: any[] = [], done = new Map<number, any>(), wanted = batch.map((i) => i.no);
  const system: any[] = [{ type: "text", text: context, cache_control: { type: "ephemeral" } }];
  const messages: any[] = [{ role: "user", content: `${news}\n\nINSIGHTS TO CHECK\n${logText(batch).split("\nDropped, so")[0]}` }];
  for (let turn = 0; turn < CHECK_TURNS && done.size < wanted.length && Date.now() < until; turn++) {
    const res: any = await client.beta.messages.create({ model: MODEL, max_tokens: 16000, thinking: { type: "adaptive" }, output_config: { effort: "medium" }, system, messages,
      tools: [...TOOLS.filter((t) => t.name !== "log_insight"), RECORD], cache_control: { type: "ephemeral" },
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as any, { timeout: Math.max(1000, until - Date.now()), maxRetries: 2 });
    used.in += (res.usage.input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0); used.out += res.usage.output_tokens ?? 0;
    if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") break;
    messages.push({ role: "assistant", content: res.content });
    if (res.stop_reason !== "tool_use") { messages.push({ role: "user", content: `Still to record: ${wanted.filter((n) => !done.has(n)).join(", ")}.` }); continue; }
    messages.push({ role: "user", content: res.content.filter((c: any) => c.type === "tool_use").map((c: any) => {
      let out: any;
      if (c.name === "record_check") { const r: any = cleanCheck(c.input, wanted, figures, fresh); if (r.error) out = r; else { done.set(r.no, r); out = { recorded: r.no }; } }
      else { out = lookup(d, c.name, c.input); if (!out.error) { figures.push(out); out = { lookup_number: figures.length, ...out }; } }
      return { type: "tool_result", tool_use_id: c.id, content: JSON.stringify(out), ...(out.error && { is_error: true }) };
    }) });
  }
  return wanted.map((no) => done.get(no) ?? { no, verdict: "cant_tell", why: "This recheck did not get to this insight.", suggested: null, figures: [], missed: true });
}
/* Is there anything new? If so, claim the recheck and hand back the work to do. */
async function startRecheck(): Promise<{ state: string; work?: () => Promise<void> }> {
  const gone = new Date(Date.now() - 15 * 60_000).toISOString(), week = new Date(Date.now() - 7 * 86_400_000).toISOString();
  ok(await db.from("explore_rechecks").update({ finished_at: new Date().toISOString(), error: "Stopped before it finished" }).is("finished_at", null).lt("started_at", gone).select("id"));
  const { d, events, payments } = await loadData(), now = snapshot(d);
  const last = ok(await db.from("explore_rechecks").select("seen").not("finished_at", "is", null).is("error", null).order("id", { ascending: false }).limit(1).maybeSingle()) as any;
  if (!last) {   // the first look only sets the starting point
    ok(await db.from("explore_rechecks").insert({ first_look: true, seen: now, finished_at: new Date().toISOString() }).select("id"));
    return { state: "starting point saved" };
  }
  const fresh = whatsNew(last.seen, now);
  if (!fresh.length) return { state: "nothing new" };
  if (!API_KEY) return { state: "no Claude key" };
  const failed = ok(await db.from("explore_rechecks").select("id").not("error", "is", null).gte("started_at", week)) as any[];
  if (failed.length >= 3) return { state: "paused after three failed tries this week" };
  const months = [...new Set(fresh.map((f) => f.month))].sort();
  const { data: row, error } = await db.from("explore_rechecks").insert({ new_months: months, seen: now, model: MODEL }).select("id").single();
  if (error?.code === "23505") return { state: "already running" };
  if (error) throw new Error(error.message);
  return { state: "started", work: () => runRecheck(row!.id, d, events, payments, fresh, months) };
}
const say = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
async function runRecheck(id: number, d: any, events: any[], payments: any, fresh: any[], months: string[]) {
  const used = { in: 0, out: 0 }, until = Date.now() + CHECK_MS;
  const finish = async (o: any) => ok(await db.from("explore_rechecks").update({ ...o, finished_at: new Date().toISOString(), input_tokens: used.in, output_tokens: used.out }).eq("id", id).select("id"));
  try {
    const insights = (await loadInsights()).filter((i) => i.status !== "Dropped" && !i.updates_no);
    const list = (why: string) => fresh.filter((f) => f.why === why).map((f) => `Cohort ${f.cohort} ${f.month}`).join(", ");
    const news = `NEW FIGURES SINCE THE LAST CHECK\n${[["new", "New months"], ["changed", "Months whose figures changed"]].filter(([w]) => list(w)).map(([w, t]) => `${t}: ${list(w)}`).join("\n")}`;
    const context = `${CHECKER}\n\n${LIMITS}\n\n${background(events, payments, d)}`;
    const client = new Anthropic({ apiKey: API_KEY, ...(env("ANTHROPIC_BASE_URL") && { baseURL: env("ANTHROPIC_BASE_URL") }) });
    const results = (await Promise.all(batches(insights, BATCH).map((b) => checkBatch(client, b, context, news, d, fresh, until, used)))).flat();
    if (insights.length && results.every((r) => r.missed)) throw new Error("No insight was checked");
    // someone may have edited an insight while this ran: the result was about the old wording, so leave it out
    const current = new Map((await loadInsights()).map((i) => [i.no, i])), label = months.length > 1 ? `${say(months[0])} to ${say(months.at(-1)!)}` : say(months[0]);
    for (const { no, missed: _m, ...r } of results) {
      const was = insights.find((i) => i.no === no), cur = current.get(no) as any;
      if (!cur || cur.status === "Dropped" || cur.title !== was.title || cur.found !== was.found) continue;
      ok(await db.from("insights").update({ recheck: { ...r, months: label, checked_on: today(), decided: null } }).eq("no", no).select("no"));
    }
    await finish({ results: results.map(({ figures: _f, ...r }) => r) });
  } catch (e) {
    console.error("cii-explore recheck:", e);
    await finish({ error: String((e as Error)?.message ?? e).slice(0, 500) });
  }
}
async function lastRecheck() {
  const rows = ok(await db.from("explore_rechecks").select("finished_at,new_months,first_look,error,results").not("finished_at", "is", null).order("id", { ascending: false }).limit(10)) as any[];
  const good = rows.find((r) => !r.error && !r.first_look);
  return { failed: !!rows[0]?.error, on: good?.finished_at?.slice(0, 10) ?? null, months: good?.new_months ?? [], untested: (good?.results ?? []).filter((r: any) => r.verdict === "cant_tell").length };
}

/* --------------------------------------------------------------- server */
function plain(e: unknown) {
  if (e instanceof Say) return { error: e.message, status: e.status };
  console.error("cii-explore:", e);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { error: "The Claude API key was not accepted. Check it in Supabase.", status: 502 };
  if (e instanceof Anthropic.RateLimitError) return { error: "Claude is busy right now. Try again in a minute.", status: 502 };
  if (e instanceof Anthropic.APIError) return { error: "Claude could not be reached. Try again in a minute.", status: 502 };
  return { error: "Something went wrong. Try again in a minute.", status: 500 };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({})), token = typeof body.token === "string" ? body.token : "";
    const who = token.length >= 32 ? ok(await db.from("explore_access").select("id,name").eq("token", token).eq("active", true).maybeSingle()) as any : null;
    if (!who) return json({ error: "This link isn't active. Ask Evan for a new one.", signed_out: true }, 401);
    if (body.action === "start") return json({ name: who.name, ready: !!API_KEY, insights: await loadInsights(), recheck: await lastRecheck() });
    if (body.action === "save_insight") { await saveInsight(body, who.name); return json({ insights: await loadInsights() }); }
    if (body.action === "settle_recheck") { await settleRecheck(body, who.name); return json({ insights: await loadInsights() }); }
    if (body.action === "recheck") {   // only the daily check's own link may start one, so a visitor can't run up a bill
      if (who.name !== "Automatic recheck") return json({ error: "Unknown action" }, 400);
      const { state, work } = await startRecheck();
      if (work) (globalThis as any).EdgeRuntime?.waitUntil ? (globalThis as any).EdgeRuntime.waitUntil(work()) : void work();
      return json({ state });
    }
    if (body.action !== "ask") return json({ error: "Unknown action" }, 400);
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      async start(c) {
        let open = true;
        const send = (o: unknown) => { if (open) try { c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { open = false; } };
        const beat = setInterval(() => send({}), 15000);
        try { await ask(body, who, send); } catch (e) { send({ error: plain(e).error }); }
        clearInterval(beat); if (open) try { c.close(); } catch { /* the page has gone */ }
      },
    });
    return new Response(stream, { headers: { ...CORS, "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
  } catch (e) { const { error, status } = plain(e); return json({ error }, status); }
});
