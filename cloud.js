"use strict";
/* Where the page gets its questions. Two versions with the same functions: Supabase, and a practice copy on this laptop. */
(() => {
  const { url, key } = window.REVIEW_CONFIG ?? {};
  const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

  function live() {
    const db = window.supabase.createClient(url, key), urls = new Map();
    const withReview = "id, source, level, subject, topic, set_id, set_title, ord, status, kind, body, content_hash, review(decision, note, content_hash)";
    const tidy = (rows) => rows.map((r) => ({ ...r, review: Array.isArray(r.review) ? r.review[0] ?? null : r.review }));
    return {
      signedIn: async () => !!(await db.auth.getSession()).data.session,
      signIn: async (email, password) => { must(await db.auth.signInWithPassword({ email, password })); },
      signOut: () => db.auth.signOut(),
      async sets() {
        const all = [];
        for (let from = 0; ; from += 1000) {
          const page = must(await db.from("question_set").select("*").order("source").order("level").order("set_id").range(from, from + 999));
          all.push(...page);
          if (page.length < 1000) return all;
        }
      },
      questions: async (id) => tidy(must(await db.from("question").select(withReview).eq("set_id", id).eq("active", true).order("ord"))),
      search: async (text) => tidy(must(await db.from("question").select(withReview).eq("active", true).ilike("search", `%${text.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`).order("id").limit(50))),
      async picture(name) {
        if (!urls.has(name)) urls.set(name, db.storage.from("pictures").createSignedUrl(name, 43200).then((r) => must(r).signedUrl).catch((e) => { urls.delete(name); throw e; }));
        return urls.get(name);
      },
      save: async (rows) => { must(await db.from("review").upsert(rows.map(({ q, decision, note }) => ({ question_id: q.id, decision, note, content_hash: q.content_hash })), { onConflict: "question_id" })); },
      undo: async (q) => { must(await db.from("review").delete().eq("question_id", q.id)); },
    };
  }

  function practice() {
    const mine = new Map(); let rows;
    const load = async () => (rows ??= await (await fetch("demo/rows.json")).json());
    const withReview = (r) => ({ ...r, review: mine.get(r.id) ?? null });
    return {
      practice: true, signedIn: async () => true, signIn: async () => {}, signOut: async () => {},
      async sets() {
        const out = new Map();
        for (const r of await load()) {
          const s = out.get(r.set_id) ?? { set_id: r.set_id, set_title: r.set_title, source: r.source, level: r.level, subject: r.subject, topic: r.topic, status: r.status, total: 0, approved: 0, to_fix: 0 };
          s.total++; const d = mine.get(r.id)?.decision; if (d === "approve") s.approved++; if (d === "fix") s.to_fix++;
          out.set(r.set_id, s);
        }
        return [...out.values()];
      },
      questions: async (id) => (await load()).filter((r) => r.set_id === id).map(withReview),
      search: async (t) => (await load()).filter((r) => r.search.includes(t.toLowerCase())).slice(0, 50).map(withReview),
      picture: async (name) => `demo/pictures/${name}`,
      save: async (list) => { for (const { q, decision, note } of list) mine.set(q.id, { decision, note, content_hash: q.content_hash }); },
      undo: async (q) => { mine.delete(q.id); },
    };
  }
  window.cloud = url && key && !(location.hostname === "localhost" && new URLSearchParams(location.search).has("practice")) ? live() : practice();
})();
