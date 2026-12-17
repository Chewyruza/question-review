"use strict";
(() => {
  const app = document.getElementById("app"), toastBox = document.getElementById("toast"), cloud = window.cloud;
  const SOURCE = { app: "App question", paper: "School paper", tuition: "Tuition worksheet" };
  const STATUS = { approved: "In the app", checked: "On hold", draft: "Draft" };
  const ROLE = { diagnostic: "Before the lesson", check: "Done together", practice: "" };
  const state = { sets: [], set: null, found: null, f: { level: "", subject: "", source: "", todo: "" } };
  try { Object.assign(state.f, JSON.parse(localStorage.getItem("review-filters") ?? "{}")); } catch { /* start with no filters */ }

  // Everything is put on the page as text, never as markup.
  function el(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k in n && k !== "list") n[k] = v; else n.setAttribute(k, v);
    }
    n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return n;
  }
  const FRAC = /(?<![\d/.])(?:(\d+)[ \t]+)?(\d+)\/(\d+)(?![\d/])|(?<![\d/.])(\d+)?([½¼¾⅓⅔⅕⅛])/g;
  const ONE = { "½": [1, 2], "¼": [1, 4], "¾": [3, 4], "⅓": [1, 3], "⅔": [2, 3], "⅕": [1, 5], "⅛": [1, 8] };
  function math(text) {
    const out = []; let last = 0; text = String(text ?? "");
    for (const m of text.matchAll(FRAC)) {
      const [w, a, b] = m[5] ? [m[4], ...ONE[m[5]]] : [m[1], m[2], m[3]];
      out.push(text.slice(last, m.index), el("span", { className: "frac", role: "math", "aria-label": `${w ? w + " " : ""}${a}/${b}` }, w && el("span", { className: "w" }, w), el("b", {}, el("i", {}, String(a)), el("i", {}, String(b)))));
      last = m.index + m[0].length;
    }
    out.push(text.slice(last));
    return out.filter((x) => x !== "");
  }
  let toastTimer;
  function toast(t) { toastBox.textContent = t; toastBox.className = "on"; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastBox.className = ""; }, 2500); }
  /** Runs one save at a time per button press; on failure says so and changes nothing. */
  async function attempt(btn, work) {
    btn.disabled = true;
    try { await work(); return true; } catch (e) { toast(`That didn't save: ${e.message}`); return false; } finally { btn.disabled = false; }
  }

  function login(message) {
    document.body.classList.remove("open");
    const email = el("input", { type: "email", id: "email", autocomplete: "username", required: true }), pw = el("input", { type: "password", id: "pw", autocomplete: "current-password", required: true });
    const err = el("p", { className: "err", role: "alert" }, message ?? ""), go = el("button", { className: "primary", type: "submit" }, "Sign in");
    app.replaceChildren(el("form", { className: "login", onsubmit: async (e) => {
      e.preventDefault(); go.disabled = true; err.textContent = "";
      try { await cloud.signIn(email.value.trim(), pw.value); await start(); }
      catch (x) { err.textContent = /invalid/i.test(x.message) ? "That email or password isn't right." : x.message; go.disabled = false; }
    } }, el("h1", {}, "Question review"), el("label", { htmlFor: "email" }, "Email"), email, el("label", { htmlFor: "pw" }, "Password"), pw, err, go));
    email.focus();
  }

  const isDone = (s) => s.approved + s.to_fix >= s.total;
  const shown = () => state.sets.filter((s) => (!state.f.level || s.level === state.f.level) && (!state.f.subject || s.subject === state.f.subject) && (!state.f.source || s.source === state.f.source)
    && (!state.f.todo || (state.f.todo === "todo" ? !isDone(s) : state.f.todo === "fix" ? s.to_fix > 0 : state.f.todo === "held" ? s.status !== "approved" : isDone(s))));

  const bits = {};
  function layout() {
    const pick = (name, label, options) => el("select", { "aria-label": label, onchange: (e) => { state.f[name] = e.target.value; localStorage.setItem("review-filters", JSON.stringify(state.f)); list(); } },
      options.map(([v, t]) => el("option", { value: v, selected: state.f[name] === v }, t)));
    const search = el("input", { type: "search", className: "wide", placeholder: "Search words, a school, or a question ID", "aria-label": "Search all questions", onkeydown: (e) => { if (e.key === "Enter") find(search.value.trim()); } });
    bits.progress = el("div"); bits.list = el("nav", { className: "list", "aria-label": "Skills and sets" }); bits.detail = el("section", { className: "detail" });
    app.replaceChildren(
      el("header", {}, el("h1", {}, "Question review"), cloud.practice ? el("span", { className: "muted small" }, "Practice copy: nothing is saved") : el("button", { className: "link", onclick: async () => { await cloud.signOut(); login(); } }, "Sign out")),
      bits.progress,
      el("div", { className: "filters" },
        pick("level", "Level", [["", "All levels"], ...["P3", "P4", "P5", "P6"].map((x) => [x, x])]),
        pick("subject", "Subject", [["", "Maths and Science"], ["Maths", "Maths"], ["Science", "Science"]]),
        pick("source", "Where from", [["", "All sources"], ["app", "App questions"], ["paper", "School papers"], ["tuition", "Tuition worksheets"]]),
        pick("todo", "Progress", [["", "Everything"], ["todo", "Still to look at"], ["fix", "Needs fixing"], ["held", "Not in the app yet"], ["done", "Finished"]]),
        search),
      el("div", { className: "cols" }, bits.list, bits.detail));
  }

  function progress() {
    const s = shown(), n = (k) => s.reduce((t, x) => t + x[k], 0), total = n("total"), looked = n("approved") + n("to_fix"), bar = el("i");
    bar.style.width = `${total ? (100 * looked) / total : 0}%`;
    bits.progress.replaceChildren(el("p", { className: "muted small" }, `${looked.toLocaleString()} of ${total.toLocaleString()} questions looked at · ${n("to_fix")} need fixing`), el("div", { className: "bar" }, bar));
  }
  function list() {
    progress();
    const groups = new Map();
    for (const s of shown()) { const k = s.source === "app" ? `${s.level} ${s.subject} · ${s.topic}` : s.source === "paper" ? "School papers" : `Tuition worksheets · ${s.level} ${s.subject}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(s); }
    bits.list.replaceChildren(...[...groups].flatMap(([k, sets]) => [el("h3", {}, k), ...sets.map((s) => el("button", { className: "set", "aria-current": String(s.set_id === state.set && !state.found), onclick: () => open(s.set_id) },
      el("span", {}, math(s.set_title)), el("span", { className: `n ${s.to_fix ? "bad" : isDone(s) ? "done" : ""}` }, s.to_fix ? `${s.to_fix} to fix` : isDone(s) ? "Done" : `${s.approved + s.to_fix} / ${s.total}`)))]));
    if (!groups.size) bits.list.replaceChildren(el("p", { className: "muted" }, "Nothing matches these filters."));
  }
  const refresh = async () => { state.sets = await cloud.sets(); list(); };

  function card(q, after) {
    const b = q.body, changed = q.review && q.review.content_hash !== q.content_hash, now = () => (q.review && q.review.content_hash === q.content_hash ? q.review.decision : null);
    const note = el("textarea", { placeholder: "What needs fixing?", "aria-label": "What needs fixing", maxLength: 2000, value: q.review?.note ?? "", hidden: true });
    const saveNote = el("button", { hidden: true, onclick: async () => { if (await attempt(saveNote, () => cloud.save([{ q, decision: "fix", note: note.value.trim() }]))) { q.review = { decision: "fix", note: note.value.trim(), content_hash: q.content_hash }; paint(); toast("Saved"); after(); } } }, "Save note");
    const set = (decision) => async (e) => {
      const undo = now() === decision;
      const ok = await attempt(e.currentTarget, () => (undo ? cloud.undo(q) : cloud.save([{ q, decision, note: decision === "fix" ? note.value.trim() : "" }])));
      if (ok) { q.review = undo ? null : { decision, note: decision === "fix" ? note.value.trim() : "", content_hash: q.content_hash }; paint(); after(); if (now() === "fix") note.focus(); }
    };
    const yes = el("button", { className: "approve", onclick: set("approve") }, "Approve"), no = el("button", { className: "fix", onclick: set("fix") }, "Needs fixing");
    function paint() { yes.setAttribute("aria-pressed", String(now() === "approve")); no.setAttribute("aria-pressed", String(now() === "fix")); note.hidden = saveNote.hidden = now() !== "fix"; }
    paint();
    const figures = (b.figures ?? []).map((f) => {
      const img = el("img", { alt: f.alt ?? "Picture for this question" });
      if (f.svg) img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(f.svg)}`;
      else cloud.picture(f.image).then((u) => { img.src = u; }, () => img.replaceWith(el("p", { className: "err" }, "The picture didn't load. Please reload before deciding.")));
      return img;
    });
    const dollars = b.unit === "$", answer = `${dollars ? "$" : ""}${b.answer}${b.unit && !dollars ? ` ${b.unit}` : ""}`;
    return el("article", { className: "q" },
      el("div", { className: "meta" }, el("span", {}, q.id), el("span", {}, SOURCE[q.source]), q.source !== "tuition" && el("span", {}, STATUS[q.status] ?? q.status), b.maxMarks && el("span", {}, `${b.maxMarks} mark${b.maxMarks === 1 ? "" : "s"}`), ROLE[b.role] && el("span", {}, ROLE[b.role])),
      figures, el("p", { className: "prompt" }, math(b.prompt)),
      b.table && el("table", {}, el("tbody", {}, b.table.map((r) => el("tr", {}, r.map((c) => el("td", {}, math(c))))))),
      b.options && el("ol", {}, b.options.map((o, i) => el("li", { className: q.source !== "tuition" && o === b.answer ? "right" : "" }, `(${i + 1}) `, math(o), o === b.answer ? " ✓" : "", b.optionWhy?.[o] && el("span", { className: "why" }, " — ", math(b.optionWhy[o]))))),
      el("div", { className: "answer" }, el("strong", {}, "Answer: "), math(answer), b.form && b.form !== "any" && el("span", { className: "muted small" }, ` (must be ${b.form === "mixed" ? "a mixed number" : b.form === "simplest" ? "in simplest form" : "a decimal"})`),
        b.keywords && el("p", { className: "small" }, "Marks for: ", b.keywords.map((k) => k.join(" / ")).join("; ")), b.steps && el("p", {}, math(b.steps.map((s, i) => `${i + 1}. ${s}`).join("\n"))), b.explanation && el("p", {}, math(b.explanation))),
      b.credit && el("p", { className: "muted small" }, `From ${b.credit}`),
      el("div", { className: "decide" }, changed && el("p", { className: "changed" }, `This question has changed since you marked it "${q.review.decision === "fix" ? "Needs fixing" : "Approve"}". Please look again.`), yes, no, note, saveNote));
  }

  let ticket = 0;
  async function show(load, head, tail) {
    const mine = ++ticket;
    document.body.classList.add("open"); bits.detail.replaceChildren(el("p", { className: "muted" }, "Loading…")); list(); window.scrollTo(0, 0);
    let qs;
    try { qs = await load(); } catch (e) { if (mine === ticket) bits.detail.replaceChildren(back(), el("p", { className: "err" }, `Couldn't load the questions: ${e.message}`)); return; }
    if (mine !== ticket) return; // something else was opened meanwhile
    const after = () => refresh().catch(() => {});
    bits.detail.replaceChildren(back(), ...head(qs), ...qs.map((q) => card(q, after)), ...(tail?.(qs) ?? []));
  }
  const back = () => el("button", { className: "back", onclick: () => { document.body.classList.remove("open"); history.replaceState(null, "", "#"); } }, "← All skills");

  function open(id) {
    const s = state.sets.find((x) => x.set_id === id);
    if (!s) return;
    state.set = id; state.found = null; history.replaceState(null, "", `#${encodeURIComponent(id)}`);
    show(() => cloud.questions(id), () => [el("h2", {}, math(s.set_title)), el("p", { className: "muted small" }, `${s.level} ${s.subject} · ${s.topic} · ${s.total} questions`)], (qs) => {
      const rest = el("button", { className: "primary", onclick: async () => {
        const left = qs.filter((q) => !q.review || q.review.content_hash !== q.content_hash);
        if (!left.length) return void next();
        if (await attempt(rest, () => cloud.save(left.map((q) => ({ q, decision: "approve", note: "" }))))) { toast(`${left.length} approved`); await refresh(); next(); }
      } }, "Approve the rest and go on");
      const next = () => { const l = shown().filter((x) => !isDone(x) && x.set_id !== id), at = state.sets.indexOf(s), n = l.find((x) => state.sets.findIndex((y) => y.set_id === x.set_id) > at) ?? l[0]; if (n) open(n.set_id); else { toast("That's everything in this list."); open(id); } };
      return [el("div", { className: "decide" }, rest, el("button", { onclick: next }, "Skip to the next"))];
    });
  }
  function find(text) {
    if (text.length < 2) return;
    state.found = text;
    show(() => cloud.search(text), (qs) => [el("h2", {}, `${qs.length === 50 ? "First 50" : qs.length} found for “${text}”`), el("p", {})]);
  }

  async function start() {
    app.replaceChildren(el("p", { className: "muted pad" }, "Loading…"));
    state.sets = await cloud.sets();
    if (!state.sets.length) { app.replaceChildren(el("div", { className: "login" }, el("h1", {}, "Question review"), el("p", {}, "You're signed in, but there's nothing to show. Either the questions aren't uploaded yet or this account isn't on the reviewer list."), el("button", { onclick: async () => { await cloud.signOut(); login(); } }, "Sign out"))); return; }
    layout(); list();
    const at = decodeURIComponent(location.hash.slice(1));
    if (at && state.sets.some((s) => s.set_id === at)) open(at); else bits.detail.replaceChildren(el("p", { className: "muted" }, "Pick a skill on the left to start."));
  }
  cloud.signedIn().then((yes) => (yes ? start() : login())).catch((e) => login(e.message));
})();
