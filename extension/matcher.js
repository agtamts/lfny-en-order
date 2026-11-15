// SNL 播出顺序 —— 匹配引擎（从 build.py 移植）
// 输入：wiki 剧集页的行（按播出先后）+ YouTube 片单里的视频
// 输出：按播出顺序排列的段落
(function (global) {
  const COLORS = /^(grey|gray|black|darkred|navy|white|red|blue|green|purple|orange|yellow|darkblue|pink|brown|teal|gold|silver|maroon|olive|cyan|magenta|#?[0-9a-fA-F]{3,8})$/;
  const MG_RE = /(.+?)\s+performed\s+["\u201c](.+?)["\u201d]/;
  const STOP = new Set(["the", "a", "an"]);
  const GENERIC = new Set(["movie", "trailer", "commercial", "the", "a", "an", "live", "sketch",
    "part", "2", "3", "4", "and", "of", "with", "ft"]);

  const stripSnl = t => (t || "").replace(/\s*-\s*SNL\s*$/i, "").trim();

  function classify(title) {
    const t = (title || "").toLowerCase();
    if (t.includes("cold open")) return "cold_open";
    if (t.includes("opening montage")) return "montage";
    if (t.includes("monologue")) return "monologue";
    if (t.includes("commercial bumper") || t.includes("next episode") || t.includes("promo")) return "bumper";
    if (t.startsWith("weekend update")) return "wu";
    if (t.startsWith("goodbyes") || t.includes("closing credits")) return "goodbye";
    if (t.includes(" performed ")) return "musical";
    return "sketch";
  }

  function norm(s) {
    return (s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ")
      .split(" ").filter(w => w && !STOP.has(w)).join(" ").trim();
  }

  function lcsRatio(a, b) {
    if (!a.length || !b.length) return 0;
    const m = a.length, n = b.length;
    let prev = new Array(n + 1).fill(0), cur = new Array(n + 1).fill(0);
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
      }
      [prev, cur] = [cur, prev];
      cur.fill(0);
    }
    return (2 * prev[n]) / (m + n);
  }

  function sim(a, b) {
    a = norm(a); b = norm(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.includes(b) || b.includes(a)) return 0.92;
    const ta = new Set(a.split(" ")), tb = new Set(b.split(" "));
    const small = ta.size <= tb.size ? ta : tb, big = small === ta ? tb : ta;
    let subset = true;
    for (const w of small) if (!big.has(w)) { subset = false; break; }
    if (subset && small.size) return small.size >= 2 ? 0.85 : 0.62;
    let inter = 0;
    for (const w of ta) if (tb.has(w)) inter++;
    const jac = inter / (ta.size + tb.size - inter);
    return Math.max(lcsRatio(a, b) * 0.85, jac);
  }

  function distinct(t) {
    return new Set(norm(t).split(" ").filter(w => w && !GENERIC.has(w)));
  }

  // rows: [{title, group(0广播/1删减/2播出后)}]  videos: [{vid, title}] 片单原顺序
  function match(rows, videos) {
    const vids = videos.map((v, i) => ({ ...v, clean: stripSnl(v.title), used: false, i, wu: stripSnl(v.title).toLowerCase().startsWith("weekend update") }));
    const matches = [];
    const has = t => matches.some(m => m.title === t);

    // A: 维基行里点名了 Weekend Update 的某个子段
    for (const r of rows) {
      if (classify(r.title) !== "wu" || !r.title.includes(":")) continue;
      const sub = r.title.split(":").slice(1).join(":").trim();
      if (!sub) continue;
      let best = null, bs = 0;
      for (const v of vids) {
        if (v.used || !v.wu) continue;
        const s = sim(sub, v.clean.split(":").slice(1).join(":"));
        if (s > bs) { best = v; bs = s; }
      }
      if (best && bs >= 0.6) { best.used = true; matches.push({ src: "wu_sub", title: r.title, idx: [best.i] }); }
    }

    // B: 逐行贪心匹配
    const pending = rows.filter(r => !["montage", "bumper", "goodbye"].includes(classify(r.title)) && !has(r.title));
    const scored = [];
    pending.forEach(r => {
      const k = classify(r.title);
      for (const v of vids) {
        if (v.used) continue;
        const c = v.clean;
        let score = 0;
        if (k === "cold_open") {
          if (c.toLowerCase().includes("cold open")) score = sim(r.title.replace(/Opening/g, "Open"), c) + 0.15;
        } else if (k === "monologue") {
          if (c.toLowerCase().includes("monologue")) score = 0.85;
        } else if (k === "wu") {
          if (v.wu) score = 0.3;
        } else if (k === "musical") {
          const m = MG_RE.exec(r.title);
          if (m && c.toLowerCase().startsWith(m[1].trim().toLowerCase())) {
            score = sim(m[2], c.split(":").slice(1).join(":")) + 0.2;
          }
        } else {
          if (v.wu) continue;
          score = sim(r.title, c);
          if (/monologue|cold open/i.test(c)) score *= 0.5;
          if (c.includes(":")) score = Math.max(score, sim(r.title, c.split(":")[0]));
        }
        if (score > 0) scored.push({ score, r, v });
      }
    });
    scored.sort((a, b) => b.score - a.score);
    const taken = new Set();
    for (const s of scored) {
      if (s.v.used || taken.has(s.r.title) || s.score < 0.45) continue;
      s.v.used = true; taken.add(s.r.title);
      matches.push({ src: "row", title: s.r.title, idx: [s.v.i] });
    }

    // C: 剩下的 Weekend Update 片段归到主条目，保持片单顺序
    const mainWu = rows.find(r => classify(r.title) === "wu" && !r.title.includes(":"));
    const wuLeft = vids.filter(v => !v.used && v.wu);
    if (wuLeft.length) {
      let target = matches.find(m => mainWu && m.title === mainWu.title);
      if (!target && mainWu) { target = { src: "row", title: mainWu.title, idx: [] }; matches.push(target); }
      if (target) { target.idx.push(...wuLeft.map(v => v.i)); wuLeft.forEach(v => { v.used = true; }); }
    }

    // D: 剩余视频 vs 仍未匹配的维基行（维基改过名的情形）
    for (const r of rows) {
      if (has(r.title) || ["montage", "bumper", "goodbye"].includes(classify(r.title))) continue;
      const dr = distinct(r.title);
      let best = null, bs = 0;
      for (const v of vids) {
        if (v.used) continue;
        const dv = distinct(v.clean);
        let inter = 0, union = new Set([...dr, ...dv]);
        for (const w of dr) if (dv.has(w)) inter++;
        if (!inter) continue;
        let s = inter / union.size;
        let sub = true;
        const small = dr.size <= dv.size ? dr : dv, big = small === dr ? dv : dr;
        for (const w of small) if (!big.has(w)) { sub = false; break; }
        if (sub) s += 0.3;
        if (s > bs) { best = v; bs = s; }
      }
      if (best && bs >= 0.55) { best.used = true; matches.push({ src: "renamed", title: r.title, idx: [best.i] }); }
    }

    // 维基有、片单没有
    for (const r of rows) {
      if (has(r.title) || ["montage", "bumper", "goodbye"].includes(classify(r.title))) continue;
      matches.push({ src: "missing", title: r.title, idx: [] });
    }

    const orderOf = new Map();
    rows.forEach((r, i) => { if (!orderOf.has(r.title)) orderOf.set(r.title, i); });
    matches.sort((a, b) => (orderOf.get(a.title) ?? 1e6) - (orderOf.get(b.title) ?? 1e6));

    const catOf = new Map(), groupOf = new Map();
    rows.forEach(r => {
      if (!catOf.has(r.title)) catOf.set(r.title, r.cat || "Other");
      if (!groupOf.has(r.title)) groupOf.set(r.title, r.group || 0);
    });
    const MONO = /monologue/i;

    return matches.map(m => ({
      wiki: m.title,
      // fandom 把 Monologue 归在 Other 里，但标题出现 monologue 就单列
      cat: (MONO.test(m.title) || m.idx.some(i => MONO.test(vids[i].clean)))
        ? "Monologue" : (catOf.get(m.title) || "Other"),
      group: groupOf.get(m.title) || 0,
      kind: m.idx.length ? classify(m.title) : "missing",
      missing: !m.idx.length,
      src: m.src,
      videos: m.idx.sort((x, y) => x - y).map(i => ({ vid: vids[i].vid, title: vids[i].clean, i: vids[i].i })),
    }));
  }

  global.SNLMatch = { match, classify, sim, stripSnl, norm };
})(window);
