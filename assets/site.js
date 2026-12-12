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

  // ------------------------------------------- lesson ticks: "done" marks per course, and your progress
  const doneKey = (c) => `done:${c}`;
  if (lesson) {
    const c = lesson.dataset.course;
    const tickRail = () => { const m = store.get(doneKey(c)) || {};
      document.querySelectorAll(".course-nav li[data-slug]").forEach((li) => li.classList.toggle("is-done", !!m[li.dataset.slug])); };
    const btn = document.querySelector(".lesson-done");
    if (btn) {
      const slug = btn.dataset.slug;
      const paintBtn = () => {
        const on = !!(store.get(doneKey(c)) || {})[slug];
        btn.setAttribute("aria-pressed", String(on));
        btn.classList.toggle("is-on", on);
        btn.textContent = on ? "Lesson done (press again to undo)" : "Mark this lesson as done";
      };
      btn.addEventListener("click", () => {
        const m = store.get(doneKey(c)) || {};
        if (m[slug]) delete m[slug]; else m[slug] = Date.now();
        store.set(doneKey(c), m);
        paintBtn(); tickRail();
      });
      btn.closest(".lesson-done-wrap").hidden = false;
      paintBtn();
    }
    tickRail();
  }

  const mine = document.querySelector("[data-mine]");
  if (mine) {
    const key = doneKey(mine.dataset.mine);
    const doms = [...document.querySelectorAll(".coverage > .dom")].map((li) => ({
      k: [...li.classList].find((x) => x.startsWith("d-")).slice(2),
      name: li.querySelector(".dom-name").textContent, grow: li.style.flexGrow }));
    const draw = () => {
      const m = store.get(key) || {};
      const per = {};
      let all = 0, done = 0, next = null;
      const order = [...document.querySelectorAll(".sec[data-sec] .lesson[data-slug]:not(.is-overview)")];
      const latest = order.reduce((best, r, i) => (m[r.dataset.slug] && (best < 0 || m[r.dataset.slug] > m[order[best].dataset.slug]) ? i : best), -1);
      for (let j = 1; j <= order.length && latest >= 0; j++) {
        const r = order[(latest + j) % order.length];
        if (!m[r.dataset.slug]) { next = r; break; }
      }
      document.querySelectorAll(".sec[data-sec]").forEach((sec) => {
        sec.querySelectorAll(".lesson[data-slug]").forEach((r) => r.classList.toggle("is-done", !!m[r.dataset.slug]));
        const rows = [...sec.querySelectorAll(".lesson[data-slug]:not(.is-overview)")];
        const d = rows.filter((r) => m[r.dataset.slug]).length;
        let tag = sec.querySelector(".sec-mine");
        if (!tag) { tag = document.createElement("span"); tag.className = "sec-mine"; sec.querySelector(".sec-meta").prepend(tag); }
        tag.textContent = d ? (d === rows.length ? "\u2713 all done \u00b7 " : `\u2713 ${d} done \u00b7 `) : "";
        sec.classList.toggle("is-complete", rows.length > 0 && d === rows.length);
        all += rows.length; done += d;
        const k = sec.dataset.dom;
        if (k) { per[k] = per[k] || [0, 0]; per[k][0] += d; per[k][1] += rows.length; }
      });
      mine.hidden = !done;
      if (!done) { mine.innerHTML = ""; return; }
      const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
      const nextLink = next ? (() => { const a = next.querySelector("a");
        return ` Up next: <a href="${a.getAttribute("href")}">${next.querySelector(".lesson-no").textContent.trim()} ${a.querySelector(".lesson-title").textContent}</a>.`; })() : " You have done every lesson.";
      mine.innerHTML = `<h2 id="mine-title" class="course-sub">Your progress</h2>
        <p class="mine-total"><b>${done}</b> of ${all} lessons done (${pct(done, all)}%).${nextLink}</p>
        <ol class="coverage mine-doms">${doms.filter((d) => per[d.k]).map((d) => { const [a, b] = per[d.k];
          return `<li class="dom d-${d.k}" style="flex-grow:${d.grow}"><span class="dom-bar" aria-hidden="true"><span style="width:${pct(a, b)}%"></span></span>
          <span class="dom-name">${d.name}</span><span class="dom-meta">${a} of ${b} done</span></li>`; }).join("")}</ol>
        <p class="mine-note">Your marks are saved in this browser only. <button type="button" class="mine-reset">Clear them</button></p>`;
      mine.querySelector(".mine-reset").addEventListener("click", () => {
        if (!confirm("Clear every \u201cdone\u201d mark in this course?")) return;
        store.set(key, {}); draw();
      });
    };
    draw();
    addEventListener("pageshow", draw);
  }

  // ------------------------------------------- practice questions: one card at a time
  // Without JavaScript the page is a plain list with folded answers; this turns it into a deck.
  const quiz = document.querySelector("[data-quiz]");
  if (quiz) {
    const key = `quiz:${quiz.dataset.quiz}`;
    const known = store.get(key) || {};
    const missKey = `quiz-miss:${quiz.dataset.quiz}`;
    const miss = store.get(missKey) || {};
    const all = [...quiz.querySelectorAll(".quiz-item")];
    const $ = (s) => quiz.querySelector(s);
    const secSel = $(".quiz-sec"), hide = $(".quiz-hide"), nav = $(".quiz-nav"), missOnly = $(".quiz-miss");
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
        if (g.dataset.g === "1") { known[li.dataset.id] = 1; delete miss[li.dataset.id]; }
        else { delete known[li.dataset.id]; miss[li.dataset.id] = 1; }
        store.set(key, known); store.set(missKey, miss);
        mark(li);
        progress();
        if (at < deck.length - 1) { at++; show(); }
      });
      mark(li);
    });

    function mark(li) {
      li.classList.toggle("is-known", !!known[li.dataset.id]);
      li.classList.toggle("is-miss", !!miss[li.dataset.id]);
      $(".quiz-miss-n").textContent = all.filter((x) => miss[x.dataset.id]).length;
    }
    function progress() {
      const pool = all.filter((li) => !secSel.value || li.dataset.sec === secSel.value);
      const k = pool.filter((li) => known[li.dataset.id]).length;
      $(".quiz-progress").textContent = `You know ${k} of ${pool.length} questions${secSel.value ? " in this section" : ""}.`;
    }
    function rebuild(shuffle) {
      deck = all.filter((li) => (!secSel.value || li.dataset.sec === secSel.value) && !(hide.checked && known[li.dataset.id])
        && (!missOnly.checked || miss[li.dataset.id]));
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
        $(".quiz-progress").textContent = missOnly.checked
          ? "Your review list is empty here. Questions go on it when you press \u201cReview again\u201d."
          : "No questions left here: you know them all. Untick \u201cSkip questions I know\u201d to go through them again.";
        return;
      }
      li.hidden = false;
      li.querySelector("details").open = false;
    }

    quiz.classList.add("is-deck");
    nav.hidden = false;
    secSel.addEventListener("change", () => rebuild(false));
    hide.addEventListener("change", () => rebuild(false));
    missOnly.addEventListener("change", () => rebuild(false));
    $(".quiz-shuffle").addEventListener("click", () => rebuild(true));
    $(".quiz-reset").addEventListener("click", () => {
      if (!confirm("Clear every \u201cI knew it\u201d mark and your review list on this page?")) return;
      Object.keys(known).forEach((k) => delete known[k]);
      Object.keys(miss).forEach((k) => delete miss[k]);
      store.set(key, known); store.set(missKey, miss);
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

  // ------------------------------------------- mock exam: timed, domain-weighted, scored per domain
  const mock = document.querySelector("[data-mock]");
  if (mock) {
    const DATA = JSON.parse(mock.querySelector(".mock-data").textContent);
    const BANK = DATA.questions;
    const byId = Object.fromEntries(BANK.map((q) => [q.id, q]));
    const DOMS = DATA.domains;
    const RUN_KEY = `mock-run:${DATA.track}`;
    const HIST_KEY = `mock-history:${DATA.track}`;
    const MISS_KEY = `mock-missed:${DATA.track}`;
    const missed = () => (store.get(MISS_KEY) || []).filter((id) => byId[id]);
    const $ = (s) => mock.querySelector(s);
    const startEl = $(".mock-start"), runEl = $(".mock-run"), resEl = $(".mock-result");
    const qEl = $(".mock-q"), palette = $(".mock-palette");
    let run = null, tick = null;

    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
      return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(r).padStart(2, "0")}`; };

    // pick n questions in the exam's domain proportions, as far as the bank allows
    function pick(n) {
      n = Math.min(n, BANK.length);
      const pools = Object.fromEntries(DOMS.map((d) => [d.k, shuffle(BANK.filter((q) => q.dom === d.k))]));
      const chosen = [];
      DOMS.forEach((d) => { chosen.push(...pools[d.k].splice(0, Math.round((n * d.w) / 100))); });
      const rest = shuffle(DOMS.flatMap((d) => pools[d.k]));
      while (chosen.length < n && rest.length) chosen.push(rest.pop());
      return shuffle(chosen.slice(0, n)).map(item);
    }
    const item = (q) => ({ id: q.id, order: shuffle(q.opts.map((_, i) => i)), ans: [], flag: false });

    const save = () => store.set(RUN_KEY, run);
    const isRight = (item) => { const q = byId[item.id];
      const ok = q.opts.map((o, i) => (o.ok ? i : -1)).filter((i) => i >= 0);
      return item.ans.length === ok.length && ok.every((i) => item.ans.includes(i)); };

    function start(n, minutes, ids) {
      const items = ids ? shuffle(ids.map((id) => item(byId[id]))) : pick(n);
      run = { items, pos: 0, end: Date.now() + minutes * 60000, minutes, retry: !!ids };
      save(); show();
    }

    function show() {
      startEl.hidden = true; resEl.hidden = true; runEl.hidden = false;
      clearInterval(tick);
      const timer = $(".mock-timer");
      const upd = () => { const left = run.end - Date.now(); timer.textContent = `${fmt(left)} left`;
        timer.classList.toggle("is-low", left < 5 * 60000); if (left <= 0) finish(true); };
      upd(); tick = setInterval(upd, 1000);
      render();
    }

    function render() {
      const item = run.items[run.pos], q = byId[item.id];
      const multi = q.pick > 1, type = multi ? "checkbox" : "radio";
      $(".mock-count").textContent = `Question ${run.pos + 1} of ${run.items.length}`;
      qEl.innerHTML = `<p class="mock-text">${q.q}</p>
        ${multi ? `<p class="mock-pick">Choose ${q.pick}.</p>` : ""}
        <fieldset class="mock-opts"><legend class="sr-only">Answer options</legend>
        ${item.order.map((oi, k) => `<label class="mock-opt"><input type="${type}" name="mock-opt" value="${oi}"
          ${item.ans.includes(oi) ? "checked" : ""}><span class="mock-letter">${"ABCDEF"[k]}</span><span>${q.opts[oi].t}</span></label>`).join("")}
        </fieldset>`;
      qEl.querySelectorAll("input").forEach((inp) => inp.addEventListener("change", () => {
        const vals = [...qEl.querySelectorAll("input:checked")].map((i) => Number(i.value));
        if (multi && vals.length > q.pick) { inp.checked = false; return; }
        item.ans = vals; save(); paint();
      }));
      const flag = $(".mock-flag");
      flag.setAttribute("aria-pressed", String(item.flag));
      flag.textContent = item.flag ? "Flagged" : "Flag for review";
      $(".mock-prev").disabled = run.pos === 0;
      $(".mock-next").textContent = run.pos === run.items.length - 1 ? "Review all" : "Next";
      paint();
    }

    function paint() {
      palette.innerHTML = run.items.map((it, i) => `<li><button type="button" data-i="${i}"
        class="${it.ans.length ? "is-done" : ""} ${it.flag ? "is-flag" : ""} ${i === run.pos ? "is-here" : ""}"
        aria-label="Question ${i + 1}${it.ans.length ? ", answered" : ""}${it.flag ? ", flagged" : ""}">${i + 1}</button></li>`).join("");
    }

    palette.addEventListener("click", (ev) => { const b = ev.target.closest("button[data-i]"); if (!b) return;
      run.pos = Number(b.dataset.i); save(); render(); qEl.scrollIntoView({ block: "nearest" }); });
    $(".mock-prev").addEventListener("click", () => { if (run.pos > 0) { run.pos--; save(); render(); } });
    $(".mock-next").addEventListener("click", () => {
      if (run.pos < run.items.length - 1) { run.pos++; save(); render(); }
      else $(".mock-palette-wrap").scrollIntoView({ behavior: "smooth", block: "center" });
    });
    $(".mock-flag").addEventListener("click", () => { const it = run.items[run.pos]; it.flag = !it.flag; save(); render(); });
    $(".mock-submit").addEventListener("click", () => {
      const open = run.items.filter((i) => !i.ans.length).length, flagged = run.items.filter((i) => i.flag).length;
      const warn = [open && `${open} unanswered`, flagged && `${flagged} flagged`].filter(Boolean).join(" and ");
      if (!warn || confirm(`You have ${warn}. Finish and score the exam now?`)) finish(false);
    });

    function finish(timeUp) {
      clearInterval(tick);
      const per = Object.fromEntries(DOMS.map((d) => [d.k, [0, 0]]));
      let right = 0;
      run.items.forEach((it) => { const ok = isRight(it); it.ok = ok; if (ok) right++; const p = per[byId[it.id].dom]; p[1]++; if (ok) p[0]++; });
      const pct = Math.round((100 * right) / run.items.length);
      const hist = store.get(HIST_KEY) || [];
      hist.unshift({ when: new Date().toISOString(), n: run.items.length, right, pct,
        used: run.minutes * 60000 - Math.max(0, run.end - Date.now()), per });
      if (run.retry) hist[0].retry = true;
      store.set(HIST_KEY, hist.slice(0, 20));
      const miss = new Set(missed());
      run.items.forEach((it) => { if (it.ok) miss.delete(it.id); else miss.add(it.id); });
      store.set(MISS_KEY, [...miss]);
      const done = run; run = null; localStorage.removeItem(RUN_KEY);
      result(done, right, pct, per, timeUp);
    }

    function result(done, right, pct, per, timeUp) {
      runEl.hidden = true; startEl.hidden = true; resEl.hidden = false;
      const pass = pct >= 72;
      const doms = DOMS.filter((d) => per[d.k][1]).map((d) => { const [r, t] = per[d.k]; const p = Math.round((100 * r) / t);
        return `<li class="dom d-${d.k}"><span class="dom-bar" aria-hidden="true"><span style="width:${p}%"></span></span>
          <span class="dom-name">${esc(d.name)}: ${p}%</span><span class="dom-meta">${r} of ${t} right &middot; ${d.w}% of the real exam</span></li>`; }).join("");
      const review = done.items.map((it, i) => { const q = byId[it.id];
        const opts = it.order.map((oi, k) => { const o = q.opts[oi], mine = it.ans.includes(oi);
          return `<li class="${o.ok ? "is-right" : ""} ${mine ? "is-mine" : ""}"><span class="mock-letter">${"ABCDEF"[k]}</span>
            <div><p>${o.t}${mine ? ' <span class="mock-tag">your answer</span>' : ""}${o.ok ? ' <span class="mock-tag mock-tag-ok">correct</span>' : ""}</p>
            <p class="mock-why">${o.why}</p></div></li>`; }).join("");
        return `<li class="mock-rev ${it.ok ? "is-ok" : "is-bad"} d-${q.dom}" data-ok="${it.ok ? 1 : 0}">
          <details${it.ok ? "" : " open"}><summary><span class="mock-mark">${it.ok ? "Right" : it.ans.length ? "Wrong" : "Not answered"}</span>
          ${i + 1}. ${q.q}</summary>
          <ol class="mock-rev-opts">${opts}</ol>
          <p class="mock-src">Section ${q.sec}${q.secTitle ? `: ${esc(q.secTitle)}` : ""} &middot; <a href="../#s${q.sec}">review this section</a></p>
          </details></li>`; }).join("");
      resEl.innerHTML = `<div class="mock-score ${pass ? "is-pass" : "is-fail"}">
          <p class="mock-big">${pct}%</p>
          <p>${right} of ${done.items.length} right${timeUp ? ", time ran out" : ""}. ${pass ? "Above the rough 72% pass line." : "Below the rough 72% pass line: review the wrong answers below."}</p>
        </div>
        <ul class="coverage mock-doms">${doms}</ul>
        <p class="mock-again"><button type="button" class="btn btn-main" data-again>Back to the start</button>
          <label class="quiz-check"><input type="checkbox" class="mock-only-wrong"> Show only questions I got wrong</label></p>
        <ol class="mock-review">${review}</ol>`;
      resEl.querySelector("[data-again]").addEventListener("click", home);
      resEl.querySelector(".mock-only-wrong").addEventListener("change", (ev) => {
        resEl.querySelectorAll(".mock-rev").forEach((li) => { li.hidden = ev.target.checked && li.dataset.ok === "1"; }); });
      resEl.scrollIntoView({ block: "start" });
    }

    function home() {
      runEl.hidden = true; resEl.hidden = true; startEl.hidden = false;
      const saved = store.get(RUN_KEY);
      const live = saved && saved.items && saved.items.every((i) => byId[i.id]);
      $(".mock-resume").hidden = !live;
      const mi = missed();
      $(".mock-retry").hidden = !mi.length;
      $(".mock-retry-btn").textContent = `Retry the ${mi.length} question${mi.length === 1 ? "" : "s"} you missed (${mi.length * 2} minutes)`;
      if (live) {
        const left = saved.end - Date.now();
        $(".mock-resume-btn").textContent = left > 0
          ? `Resume your unfinished exam (${saved.items.filter((i) => i.ans.length).length} of ${saved.items.length} answered, ${fmt(left)} left)`
          : "Score your unfinished exam (its time ran out)";
      }
      const hist = store.get(HIST_KEY) || [];
      $(".mock-history").innerHTML = hist.length ? `<h2 class="section-title">Your attempts</h2><table class="mock-hist">
        <thead><tr><th>Date</th><th>Score</th>${DOMS.map((d) => `<th>${esc(d.name)}</th>`).join("")}<th>Time</th></tr></thead><tbody>
        ${hist.map((h) => `<tr><td>${new Date(h.when).toLocaleDateString()}${h.retry ? " (missed only)" : ""}</td><td><b>${h.pct}%</b> (${h.right}/${h.n})</td>
          ${DOMS.map((d) => { const p = h.per[d.k]; return `<td>${p && p[1] ? Math.round((100 * p[0]) / p[1]) + "%" : "–"}</td>`; }).join("")}
          <td>${fmt(h.used)}</td></tr>`).join("")}</tbody></table>` : "";
    }

    mock.querySelectorAll(".mock-modes button").forEach((b) => b.addEventListener("click", () => {
      if (store.get(RUN_KEY) && !confirm("Start a new exam? Your unfinished one will be discarded.")) return;
      start(Number(b.dataset.n), Number(b.dataset.min));
    }));
    $(".mock-retry-btn").addEventListener("click", () => {
      if (store.get(RUN_KEY) && !confirm("Start a new exam? Your unfinished one will be discarded.")) return;
      const mi = missed();
      if (mi.length) start(mi.length, mi.length * 2, mi);
    });
    $(".mock-resume-btn").addEventListener("click", () => {
      run = store.get(RUN_KEY);
      if (run.end - Date.now() <= 0) finish(true); else show();
    });
    document.addEventListener("keydown", (ev) => {
      if (!run || runEl.hidden || ev.target.closest("input, textarea, select")) return;
      if (ev.key === "ArrowRight") $(".mock-next").click();
      if (ev.key === "ArrowLeft") $(".mock-prev").click();
    });
    home();
  }

  // ------------------------------------------- flashcards: spaced repetition in boxes, saved per course
  const fc = document.querySelector("[data-fc]");
  if (fc) {
    const DATA = JSON.parse(fc.querySelector(".fc-data").textContent);
    const CARDS = DATA.cards;
    const KEY = `fc:${DATA.track}`, NEW_KEY = `fc-new:${DATA.track}`, PREF_KEY = `fc-prefs:${DATA.track}`;
    const DAYS = [0, 1, 3, 7, 14, 30, 60]; // wait after a "Good" answer, by box
    const $ = (sel) => fc.querySelector(sel);
    const deckSel = $(".fc-deck"), secSel = $(".fc-sec"), limSel = $(".fc-limit");
    const cardEl = $(".fc-card"), front = $(".fc-front"), back = $(".fc-back"), flip = $(".fc-flip"),
      grades = $(".fc-grades"), stats = $(".fc-stats"), doneEl = $(".fc-done"), meta = $(".fc-meta");
    const root = "../../../";
    let state = store.get(KEY) || {};
    let queue = [], cur = null, shown = false;

    const today = () => { const d = new Date(); return Math.floor((d - d.getTimezoneOffset() * 60000) / 86400000); };
    const newToday = () => { const n = store.get(NEW_KEY); return n && n.day === today() ? n : { day: today(), n: 0, extra: 0 }; };
    const pool = () => CARDS.filter((c) => (!deckSel.value || c.k === deckSel.value) && (!secSel.value || String(c.sec) === secSel.value));
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

    const prefs = store.get(PREF_KEY) || {};
    if (prefs.deck != null) deckSel.value = prefs.deck;
    if (prefs.sec != null) secSel.value = prefs.sec;
    if (prefs.lim != null) limSel.value = prefs.lim;

    function build() {
      const t = today(), p = pool();
      const due = p.filter((c) => state[c.id] && state[c.id].d <= t)
        .sort((a, b) => state[a.id].d - state[b.id].d || Math.random() - 0.5);
      const nt = newToday();
      const room = Math.max(0, Number(limSel.value) + nt.extra - nt.n);
      const fresh = p.filter((c) => !state[c.id]).slice(0, room);
      // mix new cards in among the reviews so a long review pile doesn't hide them
      queue = [];
      const step = fresh.length ? Math.max(1, Math.floor(due.length / fresh.length)) : 0;
      let fi = 0;
      due.forEach((c, i) => { queue.push(c); if (step && (i + 1) % step === 0 && fi < fresh.length) queue.push(fresh[fi++]); });
      while (fi < fresh.length) queue.push(fresh[fi++]);
      next();
    }

    function paintStats() {
      const t = today(), p = pool();
      const seen = p.filter((c) => state[c.id]);
      const learned = seen.filter((c) => state[c.id].b >= 3).length;
      const left = queue.length + (cur ? 1 : 0);
      const unseen = p.length - seen.length;
      stats.innerHTML = `<b>${left}</b> to study now &middot; ${learned} of ${p.length} learned &middot; ${unseen} not seen yet`;
    }

    function next() {
      cur = queue.shift() || null;
      shown = false;
      paintStats();
      if (!cur) return finish();
      doneEl.hidden = true; cardEl.hidden = false;
      const st = state[cur.id];
      meta.innerHTML = `<span class="fc-kind fc-kind-${cur.k}">${cur.k === "trigger" ? "Keyword trigger" : "Exam trap"}</span>
        ${st ? "" : '<span class="fc-new">new</span>'}
        <a href="${root}${cur.u}">${cur.l ? `Lesson ${cur.l}` : "Overview"}: ${cur.t}</a>`;
      cardEl.className = `fc-card d-${cur.dom}`;
      const ask = cur.f.includes("fc-blank") ? "Fill in the blanks" : "What is the trap here?";
      front.innerHTML = cur.k === "trigger" ? `<p class="fc-ask">The question says</p><p class="fc-cue">${cur.f}</p>`
        : `<p class="fc-ask">${ask}</p>${cur.f}`;
      back.innerHTML = cur.k === "trigger" ? `<p class="fc-ask">Answer</p><p class="fc-ans">${cur.b}</p>`
        : `<p class="fc-ask">Answer</p>${cur.b}`;
      back.hidden = true; grades.hidden = true; flip.hidden = false;
      if (cur.k === "trap") front.hidden = false;
      const b = st ? st.b : 0;
      $(".fc-good-when").textContent = `in ${plural(DAYS[Math.min(6, b + 1)], "day")}`;
      flip.focus({ preventScroll: true });
    }

    function reveal() {
      if (!cur || shown) return;
      shown = true;
      if (cur.k === "trap") front.hidden = true;
      back.hidden = false; flip.hidden = true; grades.hidden = false;
      grades.querySelector('[data-g="2"]').focus({ preventScroll: true });
    }

    function grade(g) {
      if (!cur || !shown) return;
      const t = today(), st = state[cur.id];
      if (!st) { const nt = newToday(); nt.n++; store.set(NEW_KEY, nt); }
      const b = st ? st.b : 0;
      if (g === 0) { state[cur.id] = { b: 1, d: t }; queue.splice(Math.min(queue.length, 4), 0, cur); }
      else if (g === 1) state[cur.id] = { b: Math.max(1, b), d: t + 1 };
      else { const nb = Math.min(6, b + 1); state[cur.id] = { b: nb, d: t + DAYS[nb] }; }
      store.set(KEY, state);
      next();
    }

    function finish() {
      cardEl.hidden = true; doneEl.hidden = false;
      const t = today(), p = pool();
      const tomorrow = p.filter((c) => state[c.id] && state[c.id].d === t + 1).length;
      const unseen = p.filter((c) => !state[c.id]).length;
      doneEl.innerHTML = `<p class="fc-done-title">${Object.keys(state).length ? "Done for today." : "Nothing to study with these settings."}</p>
        <p>${tomorrow ? `${plural(tomorrow, "card")} will be due tomorrow.` : "No cards are due tomorrow."}
        ${unseen ? `${plural(unseen, "card")} you haven't seen yet.` : "You have seen every card here."}</p>
        ${unseen ? '<p><button type="button" class="btn btn-main fc-more">Learn 10 more new cards</button></p>' : ""}`;
      const more = doneEl.querySelector(".fc-more");
      if (more) more.addEventListener("click", () => { const nt = newToday(); nt.extra += 10; store.set(NEW_KEY, nt); build(); });
    }

    const savePrefs = () => store.set(PREF_KEY, { deck: deckSel.value, sec: secSel.value, lim: limSel.value });
    [deckSel, secSel, limSel].forEach((el) => el.addEventListener("change", () => { savePrefs(); build(); }));
    flip.addEventListener("click", reveal);
    grades.addEventListener("click", (ev) => { const b = ev.target.closest("[data-g]"); if (b) grade(Number(b.dataset.g)); });
    $(".fc-reset").addEventListener("click", () => {
      if (!confirm("Reset every flashcard to unseen? This clears your progress on this page.")) return;
      state = {}; store.set(KEY, state); localStorage.removeItem(NEW_KEY); build();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.target.closest("input, select, textarea")) return;
      if (!shown && (ev.key === " " || ev.key === "Enter") && cur) { ev.preventDefault(); reveal(); }
      else if (shown && ["1", "2", "3"].includes(ev.key)) { ev.preventDefault(); grade(Number(ev.key) - 1); }
    });
    build();
  }

  // ------------------------------------------- site search: lazy index, ranked, with snippets
  const search = document.querySelector("[data-search]");
  if (search) {
    const input = search.querySelector(".search-q");
    const list = search.querySelector(".search-results");
    const count = search.querySelector(".search-count");
    const more = search.querySelector(".search-more");
    const hints = search.querySelector(".search-hints");
    const root = search.dataset.root || "/";
    const PAGE = 25;
    let docs = null, shownN = PAGE, timer = 0;

    const norm = (t) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
    const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const terms = (q) => [...new Set(norm(q).split(/[\s,]+/).filter((w) => w.length > 0))];

    const load = () => docs ? Promise.resolve(docs) : fetch(root + "search.json")
      .then((r) => r.json())
      .then((d) => (docs = d.map((x) => ({ ...x, tl: norm(x.t), sl: norm(x.s || ""), kl: norm(x.k || ""),
        hl: norm((x.h || []).join(" • ")), gl: norm((x.g || []).join(" ")), xl: norm(x.x || ""), cl: norm(x.c || "") }))));

    // typo help: nearest indexed word within 1 edit (2 for long words)
    let vocab = null;
    const words = () => vocab || (vocab = [...new Set(docs.flatMap((d) =>
      (d.tl + " " + d.hl + " " + d.gl + " " + d.sl + " " + d.xl + " " + d.cl).split(/[^a-z0-9-]+/)))].filter((w) => w.length > 2));
    const dist = (a, b, max) => {
      if (Math.abs(a.length - b.length) > max) return max + 1;
      let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
      for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
          cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
          best = Math.min(best, cur[j]);
        }
        if (best > max) return max + 1;
        prev = cur;
      }
      return prev[b.length];
    };
    const correct = (w) => {
      if (w.length < 4 || docs.some((d) => d.xl.includes(w) || d.tl.includes(w) || d.cl.includes(w))) return w;
      const max = w.length >= 8 ? 2 : 1;
      let best = w, bd = max + 1;
      for (const v of words()) { const d = dist(w, v, max); if (d < bd) { bd = d; best = v; } }
      return best;
    };

    const occurrences = (hay, w) => { let n = 0, i = 0; while ((i = hay.indexOf(w, i)) !== -1 && n < 8) { n++; i += w.length; } return n; };

    const score = (d, ws, phrase) => {
      let total = 0;
      for (const w of ws) {
        const inT = d.tl.includes(w), inH = d.hl.includes(w), inG = d.gl.includes(w),
          inS = d.sl.includes(w), inK = d.kl.includes(w), nX = occurrences(d.xl, w) + occurrences(d.cl, w);
        if (!(inT || inH || inG || inS || inK || nX)) return 0;
        total += (inT ? 12 : 0) + (inT && new RegExp("\\b" + reEsc(w)).test(d.tl) ? 4 : 0)
          + (inH ? 6 : 0) + (inG ? 5 : 0) + (inS ? 4 : 0) + (inK ? 8 : 0) + Math.min(nX, 8);
      }
      if (ws.length > 1) {
        if (d.tl.includes(phrase)) total += 20;
        else if (d.hl.includes(phrase) || d.sl.includes(phrase)) total += 10;
        else if (d.xl.includes(phrase) || d.cl.includes(phrase)) total += 6;
      }
      return total;
    };

    const mark = (text, ws) => {
      let out = esc(text);
      const sorted = [...ws].sort((a, b) => b.length - a.length).map((w) => reEsc(esc(w)));
      if (sorted.length) out = out.replace(new RegExp("(" + sorted.join("|") + ")", "gi"), "<mark>$1</mark>");
      return out;
    };

    const snippet = (d, ws, phrase) => {
      let at = d.xl.indexOf(phrase);
      if (at < 0) for (const w of ws) { const i = d.xl.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
      if (at < 0) return mark(d.s || "", ws);
      let a = Math.max(0, at - 80), b = Math.min(d.x.length, at + 170);
      if (a > 0) a = d.x.indexOf(" ", a) + 1;
      if (b < d.x.length) b = d.x.lastIndexOf(" ", b);
      return (a > 0 ? "… " : "") + mark(d.x.slice(a, b), ws) + (b < d.x.length ? " …" : "");
    };

    const render = () => {
      const q = input.value.trim();
      const ws = terms(q);
      hints.hidden = ws.length > 0;
      if (!ws.length) { list.innerHTML = ""; count.textContent = ""; more.hidden = true;
        history.replaceState(null, "", location.pathname); return; }
      history.replaceState(null, "", "?q=" + encodeURIComponent(q));
      load().then((all) => {
        const rank = (tw) => { const ph = tw.join(" ");
          return all.map((d) => [d, score(d, tw, ph)]).filter(([, s]) => s > 0)
            .sort((a, b) => b[1] - a[1] || a[0].t.localeCompare(b[0].t)); };
        let hits = rank(ws), fixed = "";
        if (!hits.length) {
          const alt = ws.map(correct);
          if (alt.join(" ") !== ws.join(" ")) {
            const h2 = rank(alt);
            if (h2.length) { hits = h2; ws.splice(0, ws.length, ...alt); fixed = alt.join(" "); }
          }
        }
        const phrase = ws.join(" ");
        const many = `${hits.length} page${hits.length === 1 ? "" : "s"}`;
        count.innerHTML = !hits.length ? `Nothing matches “${esc(q)}”. Try fewer or shorter words.`
          : fixed ? `No exact match. Showing ${many} for <a href="?q=${encodeURIComponent(fixed)}">${esc(fixed)}</a>.`
          : `${many} match`;
        list.innerHTML = hits.slice(0, shownN).map(([d]) => `<li class="search-hit">
          <a href="${root}${d.u}"><span class="search-kicker">${esc(d.k)}</span>
          <span class="search-title">${mark(d.t, ws)}</span></a>
          <p class="search-snip">${snippet(d, ws, phrase)}</p></li>`).join("");
        more.hidden = hits.length <= shownN;
      }).catch(() => { count.textContent = "The search index didn't load. Reload the page to try again."; });
    };

    input.value = new URLSearchParams(location.search).get("q") || "";
    input.addEventListener("input", () => { shownN = PAGE; clearTimeout(timer); timer = setTimeout(render, 120); });
    search.querySelector(".search-form").addEventListener("submit", (ev) => { ev.preventDefault(); render(); });
    more.addEventListener("click", () => { shownN += PAGE; render(); });
    if (input.value) render(); else input.focus();
  }

  // "/" anywhere (outside a text field) opens search
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "/" || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const t = ev.target;
    if (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName)) return;
    const link = document.querySelector('header nav a[href$="search/"]');
    if (!link) return;
    ev.preventDefault();
    const box = document.querySelector(".search-q");
    if (box) box.focus(); else location.href = link.href;
  });

  // open a section linked by #sN
  const openHash = () => {
    const t = location.hash && document.getElementById(location.hash.slice(1));
    if (t && t.matches("details.sec")) { t.open = true; t.scrollIntoView(); }
  };
  addEventListener("hashchange", openHash);
  openHash();
})();

// Video walkthroughs: swap the poster for YouTube's player only when the reader asks for it.
// Timestamp links to the same video (youtu.be/ID?t=95) seek the embedded player instead of leaving.
(() => {
  const fig = document.querySelector("figure.video[data-video]");
  if (!fig) return;
  const id = fig.dataset.video;
  const play = (start, scroll) => {
    const src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1` +
      (start ? `&start=${start}` : "");
    let frame = fig.querySelector("iframe");
    if (!frame) {
      frame = document.createElement("iframe");
      frame.title = "Video walkthrough";
      frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      frame.allowFullscreen = true;
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      const link = fig.querySelector(".video-play");
      link.replaceWith(frame);
    }
    frame.src = src;
    if (scroll) fig.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  fig.querySelector(".video-play").addEventListener("click", (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;
    ev.preventDefault();
    play(0, false);
  });
  const seconds = (t) => {
    if (!t) return 0;
    if (/^\d+$/.test(t)) return +t;
    const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  };
  document.querySelectorAll(".prose a[href*='youtu']").forEach((a) => {
    let url;
    try { url = new URL(a.href); } catch { return; }
    const vid = url.hostname === "youtu.be" ? url.pathname.slice(1) : url.searchParams.get("v");
    if (vid !== id || !url.searchParams.get("t")) return;
    a.classList.add("ts");
    a.addEventListener("click", (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;
      ev.preventDefault();
      play(seconds(url.searchParams.get("t")), true);
    });
  });
})();
