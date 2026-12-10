// Display filter for the write-up list, hidden flags, copy buttons, and the
// "on this page" highlight. No dependencies.
(() => {
  "use strict";

  // ---------------------------------------------------------- filter
  const FIELDS = ["title", "topic", "platform", "tag", "track", "difficulty", "year", "text"];
  const OPS = { "==": "eq", "!=": "ne", "~": "has", contains: "has" };
  const HINT = "Filter by any word, or by field: title, topic, track, tag, year, platform. Combine with && and ||.";

  function tokenize(src) {
    const re = /\s*(&&|\|\||==|!=|~|!|"[^"]*"?|'[^']*'?|[^\s&|=!~"']+)\s*/y;
    const out = [];
    let m;
    while (re.lastIndex < src.length && (m = re.exec(src))) {
      const raw = m[1];
      if (/^["']/.test(raw)) {
        if (raw.length < 2 || raw[raw.length - 1] !== raw[0]) throw new Error("A quoted value is missing its closing quote.");
        out.push({ kind: "value", text: raw.slice(1, -1) });
      } else if (raw === "&&" || /^and$/i.test(raw)) out.push({ kind: "and" });
      else if (raw === "||" || /^or$/i.test(raw)) out.push({ kind: "or" });
      else if (raw === "!" || /^not$/i.test(raw)) out.push({ kind: "not" });
      else if (raw in OPS || /^contains$/i.test(raw)) out.push({ kind: "op", op: OPS[raw.toLowerCase()] });
      else out.push({ kind: "value", text: raw });
    }
    if (re.lastIndex < src.trim().length) throw new Error("This filter has a character it can't read.");
    return out;
  }

  function compile(src) {
    const toks = tokenize(src);
    let i = 0;
    const peek = () => toks[i];

    function clause() {
      let neg = false;
      while (peek() && peek().kind === "not") { neg = !neg; i++; }
      const t = toks[i++];
      if (!t || t.kind !== "value") throw new Error("Expected a word or a field name here.");
      let test;
      if (peek() && peek().kind === "op") {
        const field = t.text.toLowerCase() === "tags" ? "tag" : t.text.toLowerCase();
        if (!FIELDS.includes(field)) throw new Error(`"${t.text}" isn't a field. Use title, topic, track, tag, year, platform or difficulty.`);
        const op = toks[i++].op;
        const v = toks[i++];
        if (!v || v.kind !== "value") throw new Error(`Add a value after the operator, e.g. ${field} == "smb".`);
        const want = v.text.toLowerCase();
        test = (row) => {
          const have = [].concat(row[field] ?? "");
          const eq = have.some((h) => h === want);
          if (op === "eq") return eq;
          if (op === "ne") return !eq;
          return have.some((h) => h.includes(want));
        };
      } else {
        const want = t.text.toLowerCase();
        test = (row) => row.text.includes(want);
      }
      return neg ? (row) => !test(row) : test;
    }

    function andGroup() {
      const parts = [clause()];
      while (peek() && peek().kind !== "or") {
        if (peek().kind === "and") i++;
        parts.push(clause());
      }
      return (row) => parts.every((p) => p(row));
    }

    const groups = [andGroup()];
    while (peek() && peek().kind === "or") { i++; groups.push(andGroup()); }
    return (row) => groups.some((g) => g(row));
  }

  const form = document.querySelector(".filter");
  if (form) {
    const input = form.querySelector("input");
    const rows = [...document.querySelectorAll(".packets .row")];
    const data = rows.map((r) => JSON.parse(r.dataset.post));
    const shown = document.querySelector(".shown");
    const empty = document.querySelector(".empty");
    const msg = document.getElementById("status-msg");
    const clears = document.querySelectorAll(".clear");

    function apply(push = true) {
      const src = input.value.trim();
      let match = () => true;
      let state = "empty";
      msg.textContent = HINT;
      msg.classList.remove("is-error");
      if (src) {
        try { match = compile(src); state = "valid"; }
        catch (err) { state = "invalid"; msg.textContent = err.message; msg.classList.add("is-error"); }
      }
      form.dataset.state = state;
      let n = 0;
      rows.forEach((r, k) => {
        const ok = state === "invalid" || match(data[k]);
        r.hidden = !ok;
        if (ok) n++;
      });
      shown.textContent = n;
      empty.hidden = n > 0 || rows.length === 0;
      form.querySelector(".clear").hidden = !src;
      if (push) {
        const url = new URL(location.href);
        if (src) url.searchParams.set("filter", src); else url.searchParams.delete("filter");
        history.replaceState(null, "", url);
      }
    }

    function set(value) { input.value = value; apply(); }

    input.addEventListener("input", () => apply());
    input.addEventListener("keydown", (ev) => { if (ev.key === "Escape") set(""); });
    clears.forEach((b) => b.addEventListener("click", () => { set(""); input.focus(); }));
    document.querySelectorAll("[data-filter]").forEach((b) =>
      b.addEventListener("click", (ev) => {
        ev.preventDefault();
        set(b.dataset.filter);
        form.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }));
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "/" && !/^(input|textarea|select)$/i.test(document.activeElement.tagName)) {
        ev.preventDefault();
        input.focus();
      }
    });
    const initial = new URL(location.href).searchParams.get("filter");
    if (initial) { input.value = initial; apply(false); }
  }

  // ----------------------------------------------------- hidden flags
  document.querySelectorAll(".flag").forEach((b) => {
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => {
      const open = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(open));
      b.setAttribute("aria-label", open ? "Flag shown. Press to hide." : "Hidden flag. Press to reveal.");
    });
  });

  // ----------------------------------------------------- copy buttons
  if (navigator.clipboard) {
    document.querySelectorAll(".prose .hl, .prose > pre").forEach((block) => {
      const pre = block.matches("pre") ? block : block.querySelector("pre");
      if (!pre) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "copy";
      btn.textContent = "Copy";
      btn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(pre.innerText.replace(/\n$/, ""));
          btn.textContent = "Copied";
          btn.dataset.done = "";
        } catch { btn.textContent = "Copy failed"; }
        setTimeout(() => { btn.textContent = "Copy"; delete btn.dataset.done; }, 1600);
      });
      block.appendChild(btn);
    });
  }

  // --------------------------------------------- current TOC section
  const tocLinks = [...document.querySelectorAll(".toc a")];
  if (tocLinks.length && "IntersectionObserver" in window) {
    const byId = new Map(tocLinks.map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
    const heads = [...byId.keys()].map((id) => document.getElementById(id)).filter(Boolean);
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((x) => x.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (!top) return;
      tocLinks.forEach((a) => a.classList.remove("is-current"));
      byId.get(top.target.id)?.classList.add("is-current");
    }, { rootMargin: "0px 0px -70% 0px" });
    heads.forEach((h) => io.observe(h));
  }

  // ------------------------------------------- course: continue + progress
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };

  const lesson = document.querySelector("article.is-lesson[data-course]");
  if (lesson) {
    const d = lesson.dataset;
    store.set(`last:${d.course}`, { href: location.pathname, title: d.title, label: d.label, sec: d.sec });

    const wrap = document.querySelector(".cn-wrap");
    if (wrap) {
      const narrow = matchMedia("(max-width: 960px)");
      const sync = () => { wrap.open = !narrow.matches; };
      narrow.addEventListener("change", sync);
      sync();
      const nav = wrap.querySelector(".course-nav");
      const cur = nav && nav.querySelector(".is-current");
      if (cur && nav.scrollHeight > nav.clientHeight) {
        nav.scrollTop += cur.getBoundingClientRect().top - nav.getBoundingClientRect().top - nav.clientHeight / 3;
      }
    }

    const bar = document.querySelector(".read-progress span");
    const prose = lesson.querySelector(".prose");
    if (bar && prose) {
      let queued = false;
      const draw = () => {
        queued = false;
        const r = prose.getBoundingClientRect();
        const span = r.height - innerHeight;
        const p = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 1;
        bar.style.width = `${(p * 100).toFixed(1)}%`;
      };
      addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(draw); } }, { passive: true });
      draw();
    }
  }

  const cont = document.querySelector("[data-continue]");
  if (cont) {
    const last = store.get(`last:${cont.dataset.continue}`);
    if (last && last.href) {
      cont.querySelector(".cc-kicker").textContent = "Continue where you stopped";
      const a = cont.querySelector(".cc-title");
      a.href = last.href;
      a.textContent = last.title;
      cont.querySelector(".cc-meta").textContent = last.label;
      const sec = last.sec && document.querySelector(`.sec[data-sec="${CSS.escape(last.sec)}"]`);
      if (sec && !location.hash) sec.open = true;
    }
  }

  // ------------------------------------------- practice questions: one card at a time
  // Without JavaScript the page is a plain list with folded answers; this turns it into a deck.
  const quiz = document.querySelector("[data-quiz]");
  if (quiz) {
    const key = `quiz:${quiz.dataset.quiz}`;
    const known = store.get(key) || {};
    const all = [...quiz.querySelectorAll(".quiz-item")];
    const $ = (s) => quiz.querySelector(s);
    const secSel = $(".quiz-sec"), hide = $(".quiz-hide"), nav = $(".quiz-nav");
    let deck = [], at = 0;

    all.forEach((li) => {
      const grade = document.createElement("div");
      grade.className = "quiz-grade";
      grade.hidden = true;
      grade.innerHTML = '<button type="button" data-g="1">I knew it</button><button type="button" data-g="0">Review again</button>';
      li.append(grade);
      li.querySelector("details").addEventListener("toggle", (ev) => { grade.hidden = !ev.target.open; });
      grade.addEventListener("click", (ev) => {
        const g = ev.target.closest("[data-g]");
        if (!g) return;
        if (g.dataset.g === "1") known[li.dataset.id] = 1; else delete known[li.dataset.id];
        store.set(key, known);
        mark(li);
        progress();
        if (at < deck.length - 1) { at++; show(); }
      });
      mark(li);
    });

    function mark(li) { li.classList.toggle("is-known", !!known[li.dataset.id]); }
    function progress() {
      const pool = all.filter((li) => !secSel.value || li.dataset.sec === secSel.value);
      const k = pool.filter((li) => known[li.dataset.id]).length;
      $(".quiz-progress").textContent = `You know ${k} of ${pool.length} questions${secSel.value ? " in this section" : ""}.`;
    }
    function rebuild(shuffle) {
      deck = all.filter((li) => (!secSel.value || li.dataset.sec === secSel.value) && !(hide.checked && known[li.dataset.id]));
      if (shuffle) {
        for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      }
      at = 0;
      progress();
      show();
    }
    function show() {
      all.forEach((li) => { li.hidden = true; });
      const li = deck[at];
      $(".quiz-pos").textContent = deck.length ? `Question ${at + 1} of ${deck.length}` : "";
      $(".quiz-prev").disabled = at === 0;
      $(".quiz-next").disabled = at >= deck.length - 1;
      if (!li) {
        $(".quiz-progress").textContent = "No questions left here: you know them all. Untick “Skip questions I know” to go through them again.";
        return;
      }
      li.hidden = false;
      li.querySelector("details").open = false;
    }

    quiz.classList.add("is-deck");
    nav.hidden = false;
    secSel.addEventListener("change", () => rebuild(false));
    hide.addEventListener("change", () => rebuild(false));
    $(".quiz-shuffle").addEventListener("click", () => rebuild(true));
    $(".quiz-reset").addEventListener("click", () => {
      if (!confirm("Clear every “I knew it” mark on this page?")) return;
      Object.keys(known).forEach((k) => delete known[k]);
      store.set(key, known);
      all.forEach(mark);
      rebuild(false);
    });
    $(".quiz-prev").addEventListener("click", () => { if (at > 0) { at--; show(); } });
    $(".quiz-next").addEventListener("click", () => { if (at < deck.length - 1) { at++; show(); } });
    addEventListener("keydown", (ev) => {
      if (ev.target.closest("input, select, textarea")) return;
      if (ev.key === "ArrowRight") $(".quiz-next").click();
      if (ev.key === "ArrowLeft") $(".quiz-prev").click();
    });
    rebuild(false);
  }

  // ------------------------------------------- cheat sheet / traps: search as you type
  const ref = document.querySelector("[data-ref]");
  if (ref) {
    const input = ref.querySelector(".ref-q");
    const items = [...ref.querySelectorAll(".ref-item")];
    const secs = [...ref.querySelectorAll(".ref-sec")];
    const count = ref.querySelector(".ref-count");
    const none = ref.querySelector(".ref-none");
    const run = () => {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      items.forEach((li) => {
        const hit = words.every((w) => li.dataset.text.includes(w));
        li.hidden = !hit;
        if (hit) shown++;
      });
      secs.forEach((s) => { s.hidden = !s.querySelector(".ref-item:not([hidden])"); });
      count.textContent = words.length ? `${shown} of ${items.length} match` : `${items.length} entries`;
      none.hidden = shown > 0;
      if (words.length) history.replaceState(null, "", `?q=${encodeURIComponent(input.value)}`);
      else history.replaceState(null, "", location.pathname);
    };
    input.value = new URLSearchParams(location.search).get("q") || "";
    input.addEventListener("input", run);
    run();
  }

  // open a section linked by #sN
  const openHash = () => {
    const t = location.hash && document.getElementById(location.hash.slice(1));
    if (t && t.matches("details.sec")) { t.open = true; t.scrollIntoView(); }
  };
  addEventListener("hashchange", openHash);
  openHash();
})();
