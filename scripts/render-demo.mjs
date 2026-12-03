// Renders docs/demo.svg, an animated replay of a real Claude Code session with ikea-mcp, from docs/demo/session.json.
// Usage:
//   node scripts/render-demo.mjs --extract <capture.jsonl> --prompt "<text>"   rewrite docs/demo/session.json
//   node scripts/render-demo.mjs                                              render docs/demo.svg
//   node scripts/render-demo.mjs --check                                      exit 1 when docs/demo.svg is stale
//
// A capture is the stream-json output of `claude -p` (see CONTRIBUTING.md). It holds local paths and ids, so
// --extract copies only the fields below into session.json:
//   { capturedOn, client, model, server: { name, version }, durationMs, prompt, calls: [{ tool, args, result }], answer }
// The capture does not record the server version, so --extract takes it from package.json.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const SESSION = new URL("../docs/demo/session.json", import.meta.url);
const SVG = new URL("../docs/demo.svg", import.meta.url);
const SERVER = "ikea-mcp";
const TOOL_PREFIX = `mcp__${SERVER}__`;

const WIDTH = 860;
const PAD = 24;
const FONT = 12;
const CHAR = FONT * 0.6; // monospace advance, used for indents and the typing cover
const LINE = 19;
const COLS = 108; // characters per line: 108 × 0.6em + PAD stays inside the card in common monospace fonts
const CYCLE = 20; // seconds: about 12 of motion, then the full frame holds until the loop restarts
const COLORS = { bg: "#0d1117", border: "#30363d", text: "#e6edf3", dim: "#8b949e", tool: "#79c0ff", prompt: "#ffda1a" };

function extract(capturePath, prompt) {
  const events = readFileSync(capturePath, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const init = events.find((e) => e.type === "system" && e.subtype === "init");
  const result = events.find((e) => e.type === "result");
  const blocks = events.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []));
  const results = new Map(blocks.filter((b) => b.type === "tool_result").map((b) => [b.tool_use_id, b.content]));
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const session = {
    capturedOn: events.find((e) => e.timestamp).timestamp.slice(0, 10),
    client: `Claude Code ${init.claude_code_version}`,
    model: init.model,
    server: { name: SERVER, version: pkg.version },
    durationMs: result.duration_ms,
    prompt,
    calls: blocks
      .filter((b) => b.type === "tool_use" && b.name.startsWith(TOOL_PREFIX))
      .map((b) => ({ tool: b.name.slice(TOOL_PREFIX.length), args: b.input, result: parseResult(results.get(b.id)) })),
    answer: result.result,
  };
  mkdirSync(new URL(".", SESSION), { recursive: true });
  writeFileSync(SESSION, JSON.stringify(session, null, 2) + "\n");
}

function parseResult(content) {
  const text = Array.isArray(content) ? content.map((c) => c.text ?? "").join("") : String(content);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cut = (text, cols) => (text.length > cols ? text.slice(0, cols - 1) + "…" : text);

/** Splits a markdown line into words, each a list of { text, bold } segments, so `**` may sit inside a word. */
function parseWords(line) {
  let bold = false;
  return line
    .split(" ")
    .filter(Boolean)
    .map((raw) => {
      const segments = [];
      raw.split("**").forEach((text, i) => {
        if (i > 0) bold = !bold;
        if (text) segments.push({ text, bold });
      });
      return segments;
    });
}

function wrap(words, cols) {
  const lines = [[]];
  let length = 0;
  for (const word of words) {
    const size = word.reduce((n, s) => n + s.text.length, 0);
    if (length > 0 && length + 1 + size > cols) {
      lines.push([]);
      length = 0;
    }
    length += (length > 0 ? 1 : 0) + size;
    lines.at(-1).push(word);
  }
  return lines;
}

const wordsToSvg = (words) =>
  words.map((w) => w.map((s) => (s.bold ? `<tspan class="b">${esc(s.text)}</tspan>` : esc(s.text))).join("")).join(" ");

function render(session) {
  const { client, server, prompt, calls, answer } = session;
  if (prompt.length > COLS - 2) throw new Error(`the prompt is longer than ${COLS - 2} characters`);

  // Each row: the baseline y, the second it appears, its x and its inner SVG.
  const rows = [];
  let y = 70;
  const add = (at, html, x = PAD) => {
    rows.push({ y, at, x, html });
    y += LINE;
  };

  add(0, `<tspan class="p">›</tspan> ${esc(prompt)}`);
  const promptY = y - LINE;
  y += LINE / 2;

  const callStep = 4.5 / calls.length;
  calls.forEach((call, i) => {
    const at = 3 + i * callStep;
    const head = `● ${call.tool} `;
    add(at, `<tspan class="t">● ${esc(call.tool)}</tspan> ${esc(cut(JSON.stringify(call.args), COLS - head.length))}`);
    add(at + callStep / 2, `<tspan class="d">└ ${esc(cut(JSON.stringify(call.result), COLS - 4))}</tspan>`, PAD + 2 * CHAR);
  });
  y += LINE / 2;

  const answerRows = [];
  for (const line of answer.split("\n")) {
    if (!line.trim()) {
      answerRows.push(null);
      continue;
    }
    const bullet = line.startsWith("- ");
    const lines = wrap(parseWords(bullet ? line.slice(2) : line), bullet ? COLS - 2 : COLS);
    lines.forEach((words, i) => {
      const prefix = bullet && i === 0 ? "• " : "";
      answerRows.push({ html: prefix + wordsToSvg(words), x: bullet && i > 0 ? PAD + 2 * CHAR : PAD });
    });
  }
  const answerStart = 3 + 4.5 + 0.5;
  const answerStep = (12 - answerStart) / Math.max(1, answerRows.length - 1);
  answerRows.forEach((row, i) => {
    if (row) add(answerStart + i * answerStep, row.html, row.x);
    else y += LINE / 2;
  });

  const height = y - LINE + PAD + 4;
  const pct = (seconds) => ((seconds / CYCLE) * 100).toFixed(2);
  const times = [...new Set(rows.map((r) => r.at))];
  const keyframes = times
    .map((t, i) => (t === 0 ? "" : `.k${i}{animation:k${i} ${CYCLE}s linear infinite}@keyframes k${i}{0%,${pct(t)}%{opacity:0}${pct(t + 0.2)}%,100%{opacity:1}}`))
    .join("\n");
  const typing = { start: 0.4, end: 2.4 };
  const coverX = PAD + 1.15 * CHAR; // just right of the › marker, whatever the font's advance
  const title = `Replay of a ${client} session with ${server.name} ${server.version}: "${prompt}"`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title">
<title id="title">${esc(title)}</title>
<style>
text{font:${FONT}px ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;fill:${COLORS.text};white-space:pre}
.d{fill:${COLORS.dim}}.t{fill:${COLORS.tool}}.p{fill:${COLORS.prompt}}.b{font-weight:700}
.h{fill:${COLORS.dim};text-anchor:middle}
.type{transform:scaleX(0);transform-box:fill-box;transform-origin:100% 50%;animation:type ${CYCLE}s steps(${prompt.length}) infinite}
@keyframes type{0%,${pct(typing.start)}%{transform:scaleX(1)}${pct(typing.end)}%,100%{transform:scaleX(0)}}
${keyframes}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${height - 1}" rx="10" fill="${COLORS.bg}" stroke="${COLORS.border}"/>
<circle cx="20" cy="18" r="5.5" fill="#ff5f57"/><circle cx="38" cy="18" r="5.5" fill="#febc2e"/><circle cx="56" cy="18" r="5.5" fill="#28c840"/>
<text class="h" x="${WIDTH / 2}" y="22">${esc(`${client} · ${server.name} ${server.version}`)}</text>
<line x1="0" y1="36" x2="${WIDTH}" y2="36" stroke="${COLORS.border}"/>
${rows.map((r) => `<text class="k${times.indexOf(r.at)}" x="${r.x.toFixed(1)}" y="${r.y}">${r.html}</text>`).join("\n")}
<rect class="type" transform="scale(0 1)" x="${coverX.toFixed(1)}" y="${promptY - FONT}" width="${((prompt.length + 2) * CHAR).toFixed(1)}" height="${LINE}" fill="${COLORS.bg}"/>
</svg>
`;
}

const args = process.argv.slice(2);
if (args[0] === "--extract") {
  const promptAt = args.indexOf("--prompt");
  if (!args[1] || promptAt === -1 || !args[promptAt + 1]) {
    console.error('Usage: node scripts/render-demo.mjs --extract <capture.jsonl> --prompt "<text>"');
    process.exit(2);
  }
  extract(args[1], args[promptAt + 1]);
  console.log("Wrote docs/demo/session.json. Run node scripts/render-demo.mjs to render docs/demo.svg.");
} else {
  const svg = render(JSON.parse(readFileSync(SESSION, "utf8")));
  if (args[0] === "--check") {
    let current = "";
    try {
      current = readFileSync(SVG, "utf8").replace(/\r\n/g, "\n");
    } catch {}
    if (current !== svg) {
      console.log("docs/demo.svg is stale. Run node scripts/render-demo.mjs and commit the result.");
      process.exit(1);
    }
    console.log("docs/demo.svg matches docs/demo/session.json.");
  } else {
    writeFileSync(SVG, svg);
    console.log("Wrote docs/demo.svg.");
  }
}
