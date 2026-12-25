// asides in Diri: History beside your chats, and an aside sent to one of them. The asides app does the
// freezing, pins and speech. `asides history` lists what it kept, each in a folder of its own, and a
// message reads as the app's History shows it. In mihaicristianfarcas/asides, history.rs
// (crates/asides-core) writes them and `pieces` in window.rs splits a message: change them together.
"use strict";

const { draw, ui, storage } = diri;

const HISTORY = "~/.asides/history";
const WIDE = 640; // the list and an aside fit side by side
const TOP = 52;
const BAR = 57;
const ROW = 50;
const DAY = 36;
const GAP = 14;
const BLUE = "#3b82f6";
const KINDS = { fix: "#ef4444", change: "#f59e0b", question: "#8b5cf6", approve: "#14b8a6" };
const APPS = { iterm: "iTerm", wezterm: "WezTerm", tmux: "tmux", kitty: "kitty", screen: "screen" };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** @type {{ id: string, at: Date, title: string, excerpt?: string, dir: string, deliveries: { at: number, to: string, error: string | null }[] }[] | null} */
let asides = null; // newest first, or those that say what is searched for; null: not read yet
let shown = null; // the one on screen: { id, message, pieces, images }
let reading = false; // where only one of the two fits: the aside, not the list
let search = "";
let missing = false; // the asides app isn't installed
let problem = "";
let awaited = false; // "New aside" was pressed: the next one opens

let chats = [];
let beside = null; // the chat beside this tab
let terminals = []; // sessions asides can type into
let picked = null; // where it goes, if not to the chat beside
let choosing = false;
let sending = false;
let sent = {}; // to chats, by aside: asides itself only knows of terminals

// ── Reading ──────────────────────────────────────────────────────────────────

const asidesSays = async (...args) => {
  const run = await diri.exec("asides", args);
  if (run.code !== 0) throw new Error(run.stderr.trim().replace(/^asides: /, "") || "asides didn't answer");
  return run.stdout;
};

let turn = 0;
async function refresh() {
  const mine = ++turn;
  const words = (search.match(/"[^"]+"|\S+/g) ?? []).map((w) => w.replaceAll('"', "")).filter(Boolean);
  let list;
  try {
    list = JSON.parse(await asidesSays("history", "--json", "-n", "1000", ...(words.length ? ["--", ...words] : [])));
  } catch (e) {
    if (mine !== turn) return;
    missing = e.message.endsWith("isn't installed");
    problem = missing ? "" : e.message;
    return;
  }
  if (mine !== turn) return; // more was typed since
  const began = asides !== null;
  const newest = asides?.[0]?.id;
  missing = false;
  asides = list.map((a) => ({
    ...a,
    at: new Date(a.created),
    deliveries: a.deliveries.map((d) => ({ at: d.at_ms, to: d.to, error: d.error })),
  }));
  if (!words.length) forget();

  const has = (id) => asides.some((a) => a.id === id);
  const first = asides[0]?.id;
  if (!first) {
    shown = null;
    opening = "";
  } else if (awaited && began && first !== newest && !words.length) {
    awaited = false;
    open(first, true);
  } else open(shown && has(shown.id) && shown.id !== newest ? shown.id : first, reading); // a new one takes the newest's place
}

// `see`: go to it, where only one of the list and the aside fits.
async function open(id, see) {
  opening = id;
  const folder = `${HISTORY}/${id}`;
  let message = "";
  let record = {};
  try {
    message = await diri.fs.read(`${folder}/message.md`);
    record = JSON.parse(await diri.fs.read(`${folder}/aside.json`));
  } catch { /* deleted a moment ago: the list says so next */ }
  if (opening !== id) return;
  if (shown?.id !== id || shown.message !== message) {
    const images = new Map();
    await Promise.all([...message.matchAll(IMAGE)].map(async ([, , path]) => {
      images.set(path, await diri.fs.image(`${folder}/${path}`).catch(() => null));
    }));
    if (opening !== id) return;
    if (shown?.id !== id) ui.scrollTo(0, 1);
    const scale = record.pins?.find((p) => p.spot?.scale)?.spot.scale ?? 2; // pixels a point, of the screen it was taken on
    shown = { id, message, images, scale, pieces: pieces(message, record.pins ?? []) };
  }
  if (see) reading = true;
}
let opening = ""; // the one being read, or `shown`

async function readChats() {
  [chats, beside] = await Promise.all([diri.threads.list(), diri.threads.active()]);
  chats.sort((a, b) => b.updated - a.updated);
}

// Asides are deleted after some weeks: what was kept about them goes too.
function forget() {
  for (const id of Object.keys(sent)) {
    if (asides.some((a) => a.id === id)) continue;
    delete sent[id];
    storage.del(`sent ${id}`);
  }
}

// ── A message, in pieces ─────────────────────────────────────────────────────

const IMAGE = /!\[([^\]]*)\]\(([^)]+)\)/g;

const plain = (s) => s.replaceAll("**", "").replaceAll("`", "");

// "**Label:** value"
const field = (line) => {
  const m = line.match(/^\*\*(.+?)\*\*\s*(.*)$/);
  return m && { label: m[1].replace(/:$/, ""), value: plain(m[2]) };
};

const isPin = (line) => /^(### )?\d+\. /.test(line) && (line.startsWith("### ") || /^\d+\. \*\*/.test(line));

// `Safari ("Settings", http://localhost:3000)`
function place(text) {
  const [, app, rest = ""] = text.match(/^(.*?)(?: \((.*)\))?$/);
  const [, win, after] = rest.match(/^"(.*?)"(?:, )?(.*)$/) ?? [null, "", rest];
  const page = after.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return [["App", app], ["Window", win], ["Page", page]].filter(([, v]) => v).map(([label, value]) => ({ label, value }));
}

function pieces(message, kept) {
  const out = [];
  const last = () => out[out.length - 1];
  const add = (kind, item) => (last()?.kind === kind ? last().items.push(item) : out.push({ kind, items: [item] }));
  message.split(/(!\[[^\]]*\]\([^)]+\))/).forEach((part, i) => {
    if (i % 2) return out.push({ kind: "image", path: part.match(/\(([^)]+)\)$/)[1] });
    for (const block of part.split(/\n\s*\n/)) {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      if (isPin(lines[0])) {
        const [, number, title] = lines[0].match(/(\d+)\. (.*)/);
        const fields = lines.slice(1).map(field).filter(Boolean);
        const kind = fields.find((f) => f.label === "Intent")?.value;
        const color = kept.find((p) => String(p.number) === number)?.color;
        add("pins", { number, title: plain(title), fields, color: /^#[0-9a-f]{6}$/i.test(color) ? color : KINDS[kind] ?? BLUE });
      } else if (lines.every((l) => l.startsWith("- "))) {
        for (const l of lines) add("facts", { value: plain(l.slice(2)) });
      } else if (lines.every(field)) {
        for (const l of lines) {
          const f = field(l);
          if (f.label === "In") out.push({ kind: "facts", items: place(f.value) });
          else add("facts", f);
        }
      } else {
        out.push({ kind: "said", text: plain(lines.join(" ")) });
      }
    }
  });
  return out;
}

// ── Sending ──────────────────────────────────────────────────────────────────

const target = () => picked ?? (beside && { id: beside.id, name: beside.title });

// The message as it goes to a chat: each screenshot where it was taken, as one of the message's pictures.
function forChat(aside) {
  const images = [];
  const text = shown.message.replace(IMAGE, (_, label, path) => {
    const image = shown.images.get(path);
    if (image && !images.includes(image) && images.length < 12) images.push(image);
    const n = images.indexOf(image) + 1;
    return n ? `[Image ${n}]` : `![${label}](${aside.dir}/${path})`;
  });
  return { text, images };
}

async function send(to) {
  const aside = asides.find((a) => a.id === shown.id);
  if (!aside) return;
  sending = true;
  problem = "";
  try {
    if (to.app) {
      await asidesSays("send", aside.id, "--to", to.id);
    } else {
      const { text, images } = forChat(aside);
      await diri.threads.send(to.id, text, { images });
      sent[aside.id] = [...(sent[aside.id] ?? []), { at: Date.now(), to: to.name, error: null }];
      await storage.set(`sent ${aside.id}`, sent[aside.id]);
    }
  } catch (e) {
    problem = e.message;
  }
  sending = false;
}

async function choose() {
  choosing = true;
  readChats();
  const found = JSON.parse(await asidesSays("sessions", "--json").catch(() => "[]"));
  terminals = found.filter((s) => s.host.app !== "other" && s.host.may_type !== false).map((s) => ({
    id: s.host.distro ? `${s.host.distro}:${s.pid}` : String(s.pid),
    name: s.name || s.dir.split(/[\\/]/).pop(),
    app: s.host.name ?? APPS[s.host.app] ?? s.host.app[0].toUpperCase() + s.host.app.slice(1),
  }));
}

const run = (...args) => {
  problem = "";
  asidesSays(...args).catch((e) => { problem = e.message; });
};

// ── Words and times ──────────────────────────────────────────────────────────

const clock = (at) => `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;

function dayOf(at) {
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const ago = Math.round((midnight(new Date()) - midnight(at)) / 86400000);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

const deliveries = (a) => [...a.deliveries, ...(sent[a.id] ?? [])].sort((x, y) => x.at - y.at);
const went = (d) => (d ? `${d.error ? "Not sent" : "Sent"} to ${d.to}` : "Not sent");

// Lines no wider than `width`. A word that is longer than a line, such as an address, is cut.
function wrap(text, width, size, style) {
  const space = draw.textMeasure(" ", size, style);
  const lines = [];
  let line = "";
  let used = 0;
  const end = () => { if (line) lines.push(line); line = ""; used = 0; };
  for (const word of text.split(/\s+/)) {
    let w = draw.textMeasure(word, size, style);
    let rest = word;
    if (w > width) {
      end();
      const letters = [...word];
      const each = w / letters.length;
      const fit = Math.max(1, Math.floor((width / each) * 0.94));
      while (letters.length > fit) lines.push(letters.splice(0, fit).join(""));
      rest = letters.join("");
      w = letters.length * each;
    }
    if (line && used + space + w > width) end();
    used += (line ? space : 0) + w;
    line = line ? `${line} ${rest}` : rest;
  }
  end();
  return lines;
}

// A drawable stretch of text: how high it is, and how to draw it.
function paragraph(text, width, size, high, color, style) {
  const lines = wrap(text, width, size, style);
  return {
    h: lines.length * high,
    draw: (x, y) => lines.forEach((l, i) => draw.text(l, x, y + i * high, width + 8, size, color, style)),
  };
}

// ── An aside ─────────────────────────────────────────────────────────────────

// What was said, with the pins' numbers in their colours.
function said(text, width, colors) {
  const lines = wrap(text, width, 14);
  return {
    h: lines.length * 22,
    draw(x, y) {
      lines.forEach((line, i) => {
        let at = x;
        for (const bit of line.split(/(\[\d+\])/)) {
          const color = colors.get(bit.slice(1, -1));
          const pin = color && bit[0] === "[";
          if (bit) draw.text(bit, at, y + i * 22, 0, 14, pin ? color : "text", pin ? "semibold" : "regular");
          at += draw.textMeasure(bit, 14, pin ? "semibold" : "regular");
        }
      });
    },
  };
}

function picture(image, scale, width) {
  if (!image) return paragraph("This screenshot is gone", width, 12, 17, "muted");
  const w = Math.min(image.w / scale, width);
  const h = (w * image.h) / image.w;
  return {
    h,
    draw(x, y) {
      draw.image(image, x, y, w, h, 8);
      draw.rect(x, y, w, h, "#00000000", 8, "border", 1);
    },
  };
}

// How far the values stand from the left: past the longest label.
const labelRoom = (facts) => Math.min(92, Math.max(0, ...facts.map((f) => (f.label ? draw.textMeasure(f.label, 12) + 16 : 0))));

function fact({ label, value }, width, left) {
  const text = paragraph(value, width - left, 12, 17, "secondary");
  return {
    h: text.h,
    draw(x, y) {
      if (label) draw.text(label, x, y, left - 8, 12, "muted");
      text.draw(x + left, y);
    },
  };
}

const NOT_FACTS = ["Intent", "Severity", "Feedback", "Said"];
const facts = (pin) => pin.fields.filter((f) => !NOT_FACTS.includes(f.label));

function pin(item, width, left) {
  const { number, title, fields, color } = item;
  const kinds = fields.filter((f) => f.label === "Intent" || f.label === "Severity").map((f) => f.value);
  const notes = fields.filter((f) => f.label === "Feedback" || f.label === "Said");
  const details = facts(item);
  details.sort((a, b) => (b.label === "Move to") - (a.label === "Move to")); // where it goes is what is asked
  const kind = kinds.map((k) => k[0].toUpperCase() + k.slice(1)).join(", ");
  const kindW = kind ? draw.textMeasure(kind, 12) + 12 : 0;
  const rows = [
    paragraph(title, width - 30 - (kindW ? kindW + 12 : 0), 13, 20, "text", "medium"),
    ...notes.map((f) => paragraph(f.value, width - 30, 13, 19, "text")),
    ...details.map((f) => fact(f, width - 30, left)),
  ];
  const gap = (i) => (i === 0 ? 0 : i <= notes.length ? 4 : i === notes.length + 1 ? 6 : 2);
  return {
    h: rows.reduce((sum, r, i) => sum + gap(i) + r.h, 0),
    draw(x, y) {
      draw.rect(x, y, 20, 20, color, 10);
      draw.text(number, x, y + 1.5, 20, 12, "#ffffff", "semibold", "center");
      if (kind) {
        draw.rect(x + width - kindW, y + 7, 7, 7, KINDS[kinds[0]] ?? color, 3.5);
        draw.text(kind, x + width - kindW + 12, y + 1.5, 0, 12, "secondary");
      }
      rows.forEach((r, i) => {
        y += gap(i);
        r.draw(x + 30, y);
        y += r.h;
      });
    },
  };
}

// A panel with a line between its rows.
function panel(rows, width, pad, lines) {
  const between = lines ? pad * 2 : 3;
  return {
    h: rows.reduce((sum, r) => sum + r.h, 0) + between * (rows.length - 1) + pad * 2,
    draw(x, y) {
      ui.surface(x, y, width, this.h, 1, 10);
      y += pad;
      rows.forEach((r, i) => {
        if (i && lines) ui.divider(x + 12, y - pad, width - 24);
        r.draw(x + 12, y);
        y += r.h + between;
      });
    },
  };
}

function blocks(width) {
  const colors = new Map(shown.pieces.flatMap((p) => (p.kind === "pins" ? p.items.map((i) => [i.number, i.color]) : [])));
  return shown.pieces.map((p) => {
    if (p.kind === "said") return said(p.text, width, colors);
    if (p.kind === "image") return picture(shown.images.get(p.path), shown.scale, width);
    const left = labelRoom(p.kind === "pins" ? p.items.flatMap(facts) : p.items);
    if (p.kind === "pins") return panel(p.items.map((i) => pin(i, width - 24, left)), width, 12, true);
    return panel(p.items.map((i) => fact(i, width - 24, left)), width, 10, false);
  });
}

function drawAside(aside, x, w, h, back) {
  let left = x + 24;
  if (back) {
    if (ui.hit("back", x + 10, 10, 32, 32)) reading = false;
    if (ui.hovered("back")) draw.rect(x + 10, 10, 32, 32, "hover", 8);
    draw.icon(x + 18, 18, 16, "chevron-left", "secondary");
    left = x + 50;
  }
  const openW = draw.textMeasure("Open asides", 13) + 24;
  const room = x + w - left - openW - 28;
  const when = `${dayOf(aside.at)}, ${clock(aside.at)}`;
  const short = `${aside.at.getDate()} ${MONTHS[aside.at.getMonth()].slice(0, 3)}, ${clock(aside.at)}`;
  draw.text(draw.textMeasure(when, 14, "semibold") <= room ? when : short, left, 16, room, 14, "text", "semibold");
  if (ui.button("window", "Open asides", x + w - openW - 16, 11, openW, 30, "ghost")) run();

  const width = Math.min(680, w - 48);
  const log = deliveries(aside);
  const history = (log.length ? log : [null]).map((d) =>
    paragraph(d ? `${went(d)}, ${dayOf(new Date(d.at)) === dayOf(aside.at) ? "" : `${dayOf(new Date(d.at)).replace(/^[TY](?=oday|esterday)/, (c) => c.toLowerCase())}, `}${clock(new Date(d.at))}${d.error ? `. ${d.error}` : ""}` : went(d), width, 12, 18, d?.error ? "bad" : "muted"));
  const all = blocks(width);
  const high = history.reduce((sum, l) => sum + l.h, 0) + all.reduce((sum, b) => sum + GAP + b.h, 0) + 24;
  const bottom = h - BAR;
  page = bottom - TOP;
  if (back) ui.scroll(-100, TOP, 1, h - TOP, listHigh); // the list, out of view, keeps its place
  offset = ui.scroll(x, TOP, w, page, high);
  draw.clipPush(x, TOP, w, page);
  let y = TOP - offset;
  for (const l of history) {
    l.draw(x + 24, y);
    y += l.h;
  }
  for (const b of all) {
    y += GAP;
    if (y < bottom && y + b.h > TOP) b.draw(x + 24, y);
    y += b.h;
  }
  draw.clipPop();
  drawBar(x, w, h);
}
let page = 0;
let offset = 0;

// Where it goes, and Send.
function drawBar(x, w, h) {
  const y = h - BAR;
  const to = target();
  ui.divider(x, y, w);
  const sendW = draw.textMeasure("Send", 13, "medium") + 32;
  const room = w - 48 - sendW - 12;
  const name = problem || to?.name || "Choose a chat";
  const nameW = Math.min(draw.textMeasure(name, 13), room - 60);
  const wide = nameW + 56;
  if (ui.hit("to", x + 16, y + 12, wide, 33)) {
    problem = "";
    if (choosing) choosing = false;
    else choose();
  }
  if (choosing || ui.hovered("to")) draw.rect(x + 16, y + 12, wide, 33, choosing ? "active" : "hover", 8);
  draw.icon(x + 24, y + 21, 15, problem ? "alert-circle" : to?.app ? "terminal-square" : "message-chat-circle", problem ? "bad" : "muted");
  draw.text(name, x + 46, y + 19, nameW + 2, 13, problem ? "bad" : to ? "text" : "muted");
  draw.icon(x + 16 + wide - 21, y + 22, 13, "chevron-down", "muted");
  if (ui.button("send", "Send", x + w - 24 - sendW, y + 12, sendW, 33, "primary", !to || sending) && to && !sending) send(to);
}

function drawChoices(x, w, h) {
  const list = [...chats.map((c) => ({ id: c.id, name: c.title })), ...terminals];
  if (ui.hit("away", 0, 0, 1e4, h - BAR)) choosing = false;
  const width = Math.min(360, w - 32);
  const high = Math.min(Math.max(1, list.length) * 32, h - BAR - 40, 32 * 9.5);
  const top = h - BAR - high - 16 + 4;
  ui.surface(x + 16, top, width, high + 12, 3, 12);
  const by = ui.scroll(x + 16, top + 6, width, high, list.length * 32);
  draw.clipPush(x + 16, top + 6, width, high);
  if (!list.length) draw.text("No chats", x + 32, top + 13, width - 32, 13, "muted");
  const to = target();
  list.forEach((c, i) => {
    const y = top + 6 + i * 32 - by;
    if (y + 32 < top || y > top + high) return;
    if (ui.row(`to ${c.id}`, x + 22, y, width - 12, 32, c.id === to?.id) & 1) {
      picked = c;
      choosing = false;
    }
    draw.icon(x + 32, y + 8.5, 15, c.app ? "terminal-square" : "message-chat-circle", "muted");
    const appW = c.app ? draw.textMeasure(c.app, 12) + 12 : 0;
    draw.text(c.name, x + 54, y + 6.5, width - 60 - appW, 13);
    if (c.app) draw.text(c.app, x + 16 + width - 16 - appW, y + 7.5, appW, 12, "muted", "regular", "right");
  });
  draw.clipPop();
}

// ── The list ─────────────────────────────────────────────────────────────────

function drawList(w, h, wide) {
  const newW = draw.textMeasure("New aside", 13) + 24;
  const find = ui.input("search", "Search", 16, 10, w - 32 - newW - 8, 32);
  if (find.changed) {
    search = find.value;
    refresh();
  }
  if (ui.button("new", "New aside", w - 16 - newW, 10, newW, 32, "secondary")) {
    awaited = true;
    run("open");
  }
  if (problem && !asides?.length) {
    paragraph(problem, w - 48, 13, 19, "bad").draw(24, TOP + 10);
    return;
  }
  if (!asides) return;
  if (!asides.length) {
    draw.text(search.trim() ? "Nothing found" : "No asides yet", 24, TOP + 10, w - 48, 13, "muted");
    return;
  }

  const rows = [];
  let y = TOP;
  let day = "";
  for (const a of asides) {
    const its = dayOf(a.at);
    if (its !== day) {
      rows.push({ y, day: (day = its) });
      y += DAY;
    }
    rows.push({ y, a });
    y += ROW;
  }
  const height = h - TOP;
  listHigh = y - TOP + 12;
  const by = ui.scroll(0, TOP, w, height, listHigh);
  if (follow) {
    const row = rows.find((r) => r.a?.id === follow);
    if (row && row.y - by < TOP + DAY) ui.scrollTo(row.y - TOP - DAY, 0);
    else if (row && row.y - by + ROW > h) ui.scrollTo(row.y + ROW - h + 12, 0);
    follow = "";
  }
  draw.clipPush(0, TOP, w, height);
  for (const r of rows) {
    const at = r.y - by;
    if (at > h || at + ROW < TOP) continue;
    if (r.day) {
      draw.text(r.day, 24, at + 13, w - 48, 12, "secondary", "medium");
      continue;
    }
    const { a } = r;
    if (ui.row(a.id, 12, at, w - 24, ROW, wide && a.id === (opening || shown?.id)) & 1) open(a.id, true);
    const last = deliveries(a).pop();
    draw.text(a.title || "Untitled", 24, at + 7, w - 48, 13);
    draw.text(a.excerpt || `${clock(a.at)}, ${went(last).replace(/^[SN]/, (c) => c.toLowerCase())}`, 24, at + 26, w - 48, 12, last?.error && !a.excerpt ? "bad" : "muted");
  }
  draw.clipPop();
}
let follow = ""; // the row the arrow keys went to
let listHigh = 0;

// ── The tab ──────────────────────────────────────────────────────────────────

let last = { wide: true };

globalThis.plugin = {
  async init() {
    diri.on("files", refresh);
    diri.on("shown", refresh);
    diri.on("threads", readChats);
    diri.on("project", readChats);
    readChats();
    for (const { key, value } of await storage.list("sent ")) sent[key.slice(5)] = value;
    await refresh();
  },

  key({ key }) {
    if (choosing) {
      if (key === "Escape") choosing = false;
      return;
    }
    const step = { ArrowUp: -1, ArrowDown: 1 }[key];
    const alone = !last.wide && reading;
    if (step && asides?.length && !alone) {
      const next = asides[asides.findIndex((a) => a.id === (opening || shown?.id)) + step];
      if (next) open((follow = next.id), false);
    } else if (key === "Escape" || (alone && key === "ArrowLeft")) reading = false;
    else if (!last.wide && !alone && (key === "Enter" || key === "ArrowRight")) reading = !!shown;
    else if (key === "PageDown" || key === "PageUp" || (alone && step)) {
      ui.scrollTo(offset + (step ? step * 40 : key === "PageDown" ? page * 0.9 : page * -0.9), 1);
    }
  },

  // What the agent beside it is told.
  paneContext() {
    const a = asides?.find((it) => it.id === shown?.id);
    if (!a || (!last.wide && !reading)) return "";
    return `On screen: the aside "${a.title.slice(0, 300)}" from ${a.created.slice(0, 16).replace("T", " ")}. The get_aside tool of the asides MCP server reads it with its screenshots; its id is ${a.id}.`;
  },

  render({ w, h }) {
    if (missing) {
      const y = Math.round(h * 0.42);
      const say = "The asides app isn't installed";
      const x = Math.round((w - draw.textMeasure(say, 14)) / 2);
      draw.text(say, x, y, 0, 14);
      if (ui.button("get", "Get asides", x, y + 36, draw.textMeasure("Get asides", 13, "medium") + 32, 32, "secondary")) diri.nav.openUrl("https://asides.mihaicristian.dev");
      return;
    }
    const wide = w >= WIDE;
    last = { wide };
    const aside = asides?.find((a) => a.id === shown?.id);
    const listW = wide ? Math.round(Math.min(320, w * 0.36)) : w;
    if (wide || !reading || !aside) drawList(listW, h, wide);
    if (aside && (wide || reading)) {
      const x = wide ? listW : 0;
      if (wide) draw.rect(x, 0, 1, h, "border");
      drawAside(aside, x + (wide ? 1 : 0), w - x - (wide ? 1 : 0), h, !wide);
      if (choosing) drawChoices(x, w - x, h);
    }
  },
};
