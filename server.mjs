// Tiny notes app: second demo target. In-memory, so restarting the process is a full reset.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const USER = { username: "qa-user", password: process.env.SEED_PASSWORD ?? "qa-user-pass" };
const BREAK = process.env.BREAK ?? "";
// Drift demo: same behavior, renamed login controls. The add-note behavior never mentions them.
const RENAMED = process.env.VARIANT === "renamed-login";
const sessions = new Set();
let notes = [];
const MAX_NOTE = 100; // AB#17: lowered from 200 after the design review

const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Notes</title></head><body><main>${body}</main></body></html>`;
const loginPage = (err = "") => page(`<h1>Sign in</h1>${err && `<p role="alert">${err}</p>`}
<form method="post" action="/login"><label>${RENAMED ? "User name" : "Username"} <input name="username"></label>
<label>Password <input name="password" type="password"></label><button>${RENAMED ? "Log in" : "Sign in"}</button></form>`);
const notesPage = () => page(`<h1>My notes</h1>
<form id="add"><label>New note <input name="text" required></label><button>Add note</button></form>
<p id="error" role="alert"></p>
<ul aria-label="Notes">${notes.map((n) => `<li>${esc(n.text)}</li>`).join("")}</ul>
<script>
document.getElementById("add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = e.target.elements.text;
  const res = await fetch("/api/notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: input.value }) });
  const error = document.getElementById("error");
  if (!res.ok) { error.textContent = (await res.json()).error; return; }
  error.textContent = "";
  input.value = "";
  const list = await (await fetch("/api/notes")).json();
  document.querySelector("ul").innerHTML = list.map((n) => "<li>" + n.text.replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";") + "</li>").join("");
});
</script>`);

const body = async (req) => { let s = ""; for await (const c of req) s += c; return s; };
const authed = (req) => sessions.has(/sid=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1]);
// Simulates real network latency (0-300ms) so racy, non-retrying assertions are genuinely flaky.
const jitter = () => new Promise((r) => setTimeout(r, Math.random() * 300));

createServer(async (req, res) => {
  const send = (code, type, data, headers = {}) => { res.writeHead(code, { "content-type": type, ...headers }); res.end(data); };
  if (req.method === "GET" && req.url === "/health") return send(200, "text/plain", "ok");
  if (req.method === "POST" && req.url === "/login") {
    const f = new URLSearchParams(await body(req));
    if (f.get("username") !== USER.username || f.get("password") !== USER.password) return send(401, "text/html", loginPage("Wrong username or password"));
    const sid = randomUUID(); sessions.add(sid);
    return send(303, "text/plain", "", { location: "/", "set-cookie": `sid=${sid}; HttpOnly; Path=/` });
  }
  if (!authed(req)) return req.url.startsWith("/api") ? send(401, "application/json", "{}") : send(200, "text/html", loginPage());
  if (req.method === "GET" && req.url === "/") return send(200, "text/html", notesPage());
  if (req.method === "GET" && req.url === "/api/notes") { await jitter(); return send(200, "application/json", JSON.stringify(notes)); }
  if (req.method === "POST" && req.url === "/api/notes") {
    const { text } = JSON.parse(await body(req) || "{}");
    if (typeof text !== "string" || !text.trim()) return send(422, "application/json", '{"error":"text required"}');
    if (text.trim().length > MAX_NOTE) return send(422, "application/json", JSON.stringify({ error: `Notes can be at most ${MAX_NOTE} characters` }));
    await jitter();
    if (BREAK !== "add-note") notes.unshift({ id: randomUUID(), text: text.trim() }); // newest first (AB#16); deliberate-break hook
    return send(201, "application/json", "{}");
  }
  send(404, "text/plain", "not found");
}).listen(Number(process.env.PORT ?? 3000));
