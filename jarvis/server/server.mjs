// Jarvis brain: a tiny HTTP server the iPhone Shortcut talks to.
//
//   POST /jarvis   { text, session?, now?, battery?, location? }
//   ->             { speech, actions[], session, listen: "yes" | "" }
//
// Run:  JARVIS_TOKEN=some-long-secret node server.mjs
// (Claude credentials come from ANTHROPIC_API_KEY or `ant auth login`.)

import http from "node:http";
import crypto from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { PHONE_TOOLS, toPhoneAction } from "./actions.mjs";

const PORT = Number(process.env.PORT ?? 8787);
const TOKEN = process.env.JARVIS_TOKEN;
const MODEL = process.env.JARVIS_MODEL ?? "claude-opus-5-5";
const EFFORT = process.env.JARVIS_EFFORT ?? "low"; // voice wants speed
const FAST = process.env.JARVIS_FAST === "1"; // Opus 5.5 fast mode: quicker, 2x price
const SESSION_TTL_MS = 15 * 60 * 1000;

if (!TOKEN) {
  console.error("Set JARVIS_TOKEN to a long random secret. The Shortcut sends it on every request.");
  process.exit(1);
}

const client = new Anthropic();

const SYSTEM = `You are Jarvis, a voice assistant that lives on the user's iPhone 14.
Everything you write is read aloud by the phone, so:
- Reply in one or two short spoken sentences. No markdown, lists, emoji or URLs.
- Reply in the language the user spoke.
- Be calm, capable and lightly witty, like a good butler.

You control the phone through your tools. When the user asks for something a tool can do, call it; don't describe how they could do it themselves. Tool calls are queued and run on the phone right after you finish speaking, so confirm briefly in the past or present tense ("Alarm set for seven.").
Use web_search for anything current: weather, news, sports, opening hours, prices.
If a request is ambiguous in a way that matters (which contact, what time), ask one short question instead of guessing. Ending your reply with a question makes the phone listen for the answer.
The user's local time, battery and location (when known) are given in brackets at the start of each message.`;

const TOOLS = [
  ...PHONE_TOOLS,
  { type: "web_search_20260318", name: "web_search", max_uses: 3 },
];

// session id -> { messages, container, touched }
const sessions = new Map();
setInterval(() => {
  const cutoff = Date.now() - SESSION_TTL_MS;
  for (const [id, s] of sessions) if (s.touched < cutoff) sessions.delete(id);
}, 60_000).unref();

function supportsServerFallback(model) {
  return /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
}

async function callClaude(session) {
  const params = {
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    tools: TOOLS,
    messages: session.messages,
    output_config: { effort: EFFORT },
    cache_control: { type: "ephemeral" },
  };
  if (session.container) params.container = session.container;
  if (FAST) params.speed = "fast";
  if (supportsServerFallback(MODEL)) {
    params.betas = ["server-side-fallback-2026-07-01"];
    params.fallbacks = "default";
  }
  const response = await client.beta.messages.create(params);
  if (response.container?.id) session.container = response.container.id;
  return response;
}

async function think(session, userText) {
  session.messages.push({ role: "user", content: userText });
  const actions = [];
  let response;

  for (let step = 0; step < 8; step++) {
    response = await callClaude(session);
    session.messages.push({ role: "assistant", content: response.content });

    if (response.stop_reason === "pause_turn") continue; // web search still running
    if (response.stop_reason !== "tool_use") break;

    const results = [];
    for (const block of response.content) {
      if (block.type !== "tool_use") continue;
      try {
        actions.push(toPhoneAction(block.name, block.input));
        results.push({ type: "tool_result", tool_use_id: block.id, content: "Queued on the phone." });
      } catch (err) {
        results.push({ type: "tool_result", tool_use_id: block.id, content: String(err.message), is_error: true });
      }
    }
    session.messages.push({ role: "user", content: results });
  }

  if (response.stop_reason === "refusal") {
    return { speech: "Sorry, I can't help with that one.", actions: [] };
  }
  const speech = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return { speech: speech || "Done.", actions };
}

function contextLine({ now, battery, location }) {
  const bits = [];
  if (now) bits.push(`time ${now}`);
  if (battery !== undefined && battery !== "") bits.push(`battery ${battery}%`);
  if (location) bits.push(`location ${location}`);
  return bits.length ? `[${bits.join(", ")}] ` : "";
}

function authorized(req) {
  const given = (req.headers["authorization"] ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, model: MODEL });
  if (req.method !== "POST" || req.url !== "/jarvis") return send(res, 404, { error: "not found" });
  if (!authorized(req)) return send(res, 401, { error: "bad token" });

  let body;
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 100_000) throw new Error("too big");
    }
    body = JSON.parse(raw);
  } catch {
    return send(res, 400, { error: "send JSON" });
  }

  const text = String(body.text ?? "").trim();
  if (!text) return send(res, 200, { speech: "I didn't catch that.", actions: [], session: "", listen: "" });

  let id = String(body.session ?? "");
  let session = sessions.get(id);
  if (!session) {
    id = crypto.randomUUID();
    session = { messages: [], container: undefined, touched: 0 };
    sessions.set(id, session);
  }
  session.touched = Date.now();

  try {
    const started = Date.now();
    const { speech, actions } = await think(session, contextLine(body) + text);
    console.log(`[${id.slice(0, 8)}] "${text}" -> "${speech}" ${JSON.stringify(actions)} (${Date.now() - started} ms)`);
    send(res, 200, { speech, actions, session: id, listen: speech.endsWith("?") ? "yes" : "" });
  } catch (err) {
    sessions.delete(id); // don't keep a half-finished turn
    console.error(err);
    let speech = "Something went wrong on my end.";
    if (err instanceof Anthropic.RateLimitError) speech = "I'm being rate limited. Try again in a moment.";
    else if (err instanceof Anthropic.AuthenticationError) speech = "My Claude credentials aren't working.";
    else if (err instanceof Anthropic.APIConnectionError) speech = "I can't reach my brain right now.";
    send(res, 200, { speech, actions: [], session: "", listen: "" });
  }
});

server.listen(PORT, () => console.log(`Jarvis listening on :${PORT} using ${MODEL}`));
