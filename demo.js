/* ============================================================================
   探隙 GapScout · 纯前端演示版 (demo.js)
   ----------------------------------------------------------------------------
   作用：在没有后端的环境（GitHub Pages / 直接双击 index.html）里，接管所有
        /api/* 请求，用内置演示数据完整跑通「输入 → 进度 → 报告 → 导出」。
   原理：不改 app.js 一行代码，只包一层 window.fetch。
        · 启动时探测 /api/health
        · 探测成功 → 走真实后端（本地跑 FastAPI 时行为完全不变）
        · 探测失败 → 走本文件的演示流程
   用法：在 index.html 里 app.js 之后加一行 <script src="demo.js"></script>
   ========================================================================== */
(function () {
  "use strict";

  if (window.__GS_DEMO_LOADED__) return;
  window.__GS_DEMO_LOADED__ = true;

  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  var MODE = null;                 // "live" | "demo"
  var TOPIC = "";
  var OPT = { years: "近 5 年", count: 30, field: "不限", weight: 0.3 };
  var BASE = [];                   // 首次分析的全部文献（rerun 的基座）
  var JOB = null;                  // 演示任务状态
  var TICK = null;                 // 进度定时器
  var SEQ = 0;                     // 任务代次，避免旧定时器污染新任务

  var DISCLAIMER = "AI 辅助生成，仅供参考。选题前请人工核验并查阅原始文献；演示模式下的全部内容为演示数据，不代表真实分析结果。";

  /* ---------- 演示数据：与后端 app/mock_data.py 保持一致 ---------- */
  var PAPER_TITLES = [
    "{T}：研究进展、挑战与未来方向（综述）", "面向{T}的开放基准数据集与评测协议", "基于检索增强的{T}方法研究",
    "{T}中的不确定性估计与置信度校准", "一种用于{T}的轻量级检测框架", "多粒度视角下的{T}分析",
    "{T}在工业场景中的落地实践与反思", "对比学习驱动的{T}改进", "{T}的可解释性研究：现状与局限",
    "大规模预训练模型在{T}上的表现评估", "{T}的对抗鲁棒性分析", "融合知识图谱的{T}方法",
    "面向{T}的自监督表征学习", "{T}综述：方法分类与实验比较", "小样本条件下的{T}研究",
    "跨领域{T}迁移学习方法", "{T}的隐私与安全考量", "基于因果推断的{T}框架",
    "{T}中的人机协同范式", "面向长尾分布的{T}改进策略", "高效推理驱动的{T}系统设计",
    "{T}的多语言与跨文化研究", "联邦学习场景下的{T}", "{T}的自动化评测：指标与陷阱",
    "生成式模型辅助的{T}数据增广", "{T}在医疗与科学发现中的应用", "实时{T}系统：延迟与精度权衡",
    "{T}的失败案例分析", "下一代{T}：走向开放世界设定", "{T}与相关领域的交叉研究机会"
  ];
  var YEARS = [2022, 2022, 2023, 2023, 2023, 2023, 2024, 2024, 2024, 2024, 2024, 2024,
               2025, 2025, 2025, 2025, 2025, 2025, 2026, 2026, 2026, 2026, 2026, 2026,
               2022, 2023, 2024, 2025, 2026, 2025];
  var CITES = [380, 142, 96, 88, 75, 64, 60, 58, 52, 47, 44, 41, 39, 35, 33, 30, 28, 25,
               22, 20, 18, 16, 14, 12, 9, 8, 7, 6, 5, 4];

  var GAPS = [
    { type: "未解决子问题", title: "缺乏统一、可复现的评估基准",
      desc: "现有工作各自使用不同数据集与指标，结果之间无法横向比较，「谁的方法更好」缺乏公认答案。",
      why: "检索到的文献中，多篇提出不同的评测方案且互不兼容，两篇综述均点名这是该领域首要瓶颈。",
      ev: [[0, "支持"], [1, "支持"], [13, "支持"], [23, "矛盾"]],
      tip: "做一套被社区采纳的基准与评测协议，本身就是高被引工作。" },
    { type: "矛盾结论", title: "关键设计选择上存在相互矛盾的结论",
      desc: "关于「是否应该引入额外训练信号」，不同论文给出了相反结论，且都有实验支撑。",
      why: "证据文献中 2 篇支持、2 篇反对，矛盾未被任何现有工作正面解释。",
      ev: [[2, "支持"], [7, "矛盾"], [9, "支持"], [10, "矛盾"]],
      tip: "系统化地复现并解释矛盾，往往能产出有说服力的新结论。" },
    { type: "未覆盖场景", title: "低资源与长尾场景几乎无人研究",
      desc: "绝大多数工作聚焦英文主流数据，小语种、小样本、垂直领域场景被系统性忽略。",
      why: "文献中仅个别工作涉及低资源场景，且作者自述「缺乏可用数据」。",
      ev: [[14, "支持"], [19, "支持"], [21, "支持"]],
      tip: "从「场景×方法」的空白格切入，数据可得性需要重点评估。" },
    { type: "新兴方向", title: "不确定性量化刚起步，尚未形成主流",
      desc: "近两年开始出现把置信度估计纳入该领域的工作，方向新、竞争少，但基础不牢。",
      why: "相关文献全部发表于 2025 年之后，引用量低但增速快，尚无综述覆盖。",
      ev: [[3, "支持"], [17, "支持"], [24, "支持"]],
      tip: "窗口期短，适合作为「第二选题」或快出成果的方向。" }
  ];

  var TOPICS = [
    { qs: ["构建一个社区公认的评测基准，并给出跨方法的可复现对比报告",
           "以「基准缺失」为切入点，系统综述现有评测方案的冲突并给出统一协议"],
      scores: [["创新性", 4.5, "该方向被两篇综述点名但无人落地，属「公认缺失」而非「无人问津」"],
               ["工作量", 3.5, "基准构建本身可控，但需要持续维护与社区推广"],
               ["数据可得性", 4.5, "公开数据充足，可直接复用"],
               ["技术门槛", 3.0, "需要扎实的实验设计，无硬技术壁垒"],
               ["发表潜力", 4.5, "高被引潜质，开题叙事清晰"]],
      novel: "回查结果：未发现与「统一评测基准」高度相近的已发表工作（演示数据）",
      start: "先复现 3 个主流方法的评测流程，定位不可比之处，再提统一协议。" },
    { qs: ["系统复现关键设计选择的矛盾结论，并解释矛盾来源",
           "以矛盾为引，提出一个消除分歧的统一框架"],
      scores: [["创新性", 4.0, "矛盾已被观察但未被解释，解释本身即是贡献"],
               ["工作量", 4.0, "复现多篇论文成本较高"],
               ["数据可得性", 3.5, "部分实验资源受限"],
               ["技术门槛", 3.5, "需要较强的实验与理论功底"],
               ["发表潜力", 4.0, "结论有话题性，易获引用"]],
      novel: "回查结果：发现 1 篇相近的初步讨论，但未形成系统性工作（演示数据）",
      start: "锁定 2 组矛盾结论，设计最小可复现实验矩阵。" },
    { qs: ["把方法迁移到小语种/低资源场景并公开数据集",
           "为长尾分布场景设计轻量级改进"],
      scores: [["创新性", 4.0, "场景空白明确，「第一个做」即创新"],
               ["工作量", 3.0, "迁移为主，工作量可控"],
               ["数据可得性", 2.5, "需自建或清洗数据集，是主要风险"],
               ["技术门槛", 3.0, "工程为主"],
               ["发表潜力", 3.5, "影响面偏窄但故事好讲"]],
      novel: "回查结果：未发现高度相近的已发表工作（演示数据）",
      start: "先做数据可得性摸底，确认能拿到语料再定题。" }
  ];

  var CLUSTERS = [
    { name: "评估基准构建", size: 26, desc: "围绕「如何评价」的工作" },
    { name: "检测方法改进", size: 34, desc: "围绕「如何做得更准」的工作" },
    { name: "生成与检索增强", size: 22, desc: "围绕「如何做得更稳」的工作" },
    { name: "新兴：不确定性量化", size: 8, desc: "2025 年后出现的新方向" }
  ];
  var TREND = [{ year: 2022, count: 18 }, { year: 2023, count: 29 },
               { year: 2024, count: 41 }, { year: 2025, count: 63 }, { year: 2026, count: 78 }];

  /* ---------- 构造数据 ---------- */
  function seed3(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h) % 3;
  }

  function buildPapers(topic, count) {
    var n = Math.min(count, PAPER_TITLES.length);
    var out = [];
    for (var i = 0; i < n; i++) {
      out.push({
        id: i,
        title: PAPER_TITLES[i].replace(/\{T\}/g, topic),
        year: YEARS[i % 30],
        cites: Math.max(2, CITES[i % 30] - seed3(topic)),
        abstract: "本文围绕「" + topic + "」开展研究，验证了所提方法的有效性，并讨论了局限与未来工作。（演示数据）",
        problem: "围绕「" + topic + "」中的关键子问题展开研究（演示数据）",
        method: "提出并实验验证了一种方法（演示数据）",
        conclusion: "在基准上取得提升/发现新的规律（演示数据）",
        limitation: "仅在有限数据集上验证，泛化性存疑（演示数据）",
        source: "retrieved"
      });
    }
    return out;
  }

  function weightedTotal(scores, w) {
    var o = (1 - w) / 4, s = 0;
    for (var i = 0; i < scores.length; i++) {
      s += (scores[i].value || 0) * (scores[i].dim === "创新性" ? w : o);
    }
    return s;
  }

  function buildReport(topic, papers, weight, note) {
    var gaps = GAPS.map(function (g) {
      return {
        type: g.type, title: g.title, desc: g.desc, why: g.why, tip: g.tip,
        evidence: g.ev.map(function (e, i) {
          return { paper_id: papers[i % papers.length].id, tag: e[1] };
        })
      };
    });

    var topics = TOPICS.map(function (t) {
      return {
        questions: t.qs.slice(),
        scores: t.scores.map(function (s) { return { dim: s[0], value: s[1], reason: s[2] }; }),
        novel: t.novel,
        start: t.start
      };
    });

    var best = topics[0], bestV = -1;
    topics.forEach(function (t) {
      var v = weightedTotal(t.scores, weight);
      if (v > bestV) { bestV = v; best = t; }
    });
    var novelty = null;
    best.scores.forEach(function (s) { if (s.dim === "创新性") novelty = s.value; });

    var notes = ["文献来源：内置演示数据（静态托管环境无法访问真实学术数据库）"];
    if (note) notes.push(note);

    return {
      topic: topic,
      meta: {
        years: OPT.years, count: papers.length, field: OPT.field, weight: weight,
        mode: "demo", rerun_note: note || "", degraded: false, cached: false
      },
      tldr: {
        recommendation: (best.questions || [""])[0],
        because: gaps.length ? gaps[0].why : "",
        novelty_score: novelty,
        novelty_evidence: best.novel,
        weight: weight
      },
      clusters: CLUSTERS.map(function (c) { return { name: c.name, size: c.size, desc: c.desc }; }),
      trend: TREND.map(function (t) { return { year: t.year, count: t.count }; }),
      overview: "围绕「" + topic + "」，本报告共分析了近 5 年文献（演示数据）。领域内活跃子主题 3 个：" +
                "评估基准构建、检测方法改进、生成与检索增强；另有一个新兴方向（不确定性量化）。" +
                "主流方法以深度模型为主，近两年开始出现评测标准化与人机协同的趋势。",
      gaps: gaps,
      topics: topics,
      papers: papers,
      transparency: {
        databases: "OpenAlex（主）+ Semantic Scholar（补充）",
        years: OPT.years, count: papers.length,
        ranking: "相关性 → 引用量 → 年份",
        field: OPT.field, notes: notes
      },
      disclaimer: DISCLAIMER
    };
  }

  /* ---------- 任务模拟：检索 → 抽取 → 聚类 → 渲染 ---------- */
  function runDemoJob(papers, note) {
    var mySeq = ++SEQ;
    if (TICK) { clearInterval(TICK); TICK = null; }

    var total = papers.length;
    var t0 = Date.now();
    JOB = { status: "running", stage: "retrieving", done: 0, total: total, message: "正在检索文献…", report: null };

    var extEnd = 0.9 + Math.max(1.6, total * 0.09);
    TICK = setInterval(function () {
      if (mySeq !== SEQ) { clearInterval(TICK); TICK = null; return; }
      if (JOB.status === "cancelled") { clearInterval(TICK); TICK = null; return; }

      var el = (Date.now() - t0) / 1000;

      if (el < 0.9) {
        JOB.stage = "retrieving"; JOB.done = 0; JOB.message = "正在检索文献…";
        return;
      }
      if (el < extEnd) {
        var p = (el - 0.9) / (extEnd - 0.9);
        JOB.stage = "extracting";
        JOB.done = Math.min(total, Math.round(p * total));
        var cur = papers[Math.max(0, JOB.done - 1)] || papers[0];
        JOB.message = "正在阅读：" + cur.title.slice(0, 40) + "…";
        return;
      }
      if (el < extEnd + 0.8) {
        JOB.stage = "clustering"; JOB.done = total; JOB.message = "正在聚类主题并识别研究缺口…";
        return;
      }
      if (el < extEnd + 1.4) {
        JOB.stage = "rendering"; JOB.message = "正在生成可行性评估与中文报告…";
        return;
      }

      clearInterval(TICK); TICK = null;
      JOB.status = "done";
      JOB.message = "分析完成";
      JOB.report = buildReport(TOPIC, papers, OPT.weight, note);
    }, 150);
  }

  /* ---------- 导出（拦截 window.open） ---------- */
  function blocks(r) {
    var o = [];
    o.push({ t: "h1", v: "探隙 GapScout 选题报告：" + r.topic });
    o.push({ t: "p", v: r.disclaimer });
    o.push({ t: "h2", v: "30 秒结论" });
    o.push({ t: "li", v: "建议做：" + r.tldr.recommendation });
    o.push({ t: "li", v: "因为：" + r.tldr.because });
    o.push({ t: "li", v: "创新性：" + r.tldr.novelty_score + "/5（基于 " + r.papers.length + " 篇文献）" });
    o.push({ t: "h2", v: "领域概览" });
    o.push({ t: "p", v: r.overview });
    o.push({ t: "h2", v: "研究缺口" });
    (r.gaps || []).forEach(function (g, i) {
      o.push({ t: "h3", v: "缺口 " + (i + 1) + "：" + g.title + "（" + g.type + "）" });
      o.push({ t: "p", v: "描述：" + g.desc });
      o.push({ t: "p", v: "为什么是缺口：" + g.why });
      o.push({ t: "p", v: "建议切入点：" + g.tip });
    });
    o.push({ t: "h2", v: "选题方向" });
    (r.topics || []).forEach(function (t, i) {
      o.push({ t: "h3", v: "选题方向 " + (i + 1) });
      (t.questions || []).forEach(function (q) { o.push({ t: "li", v: q }); });
      (t.scores || []).forEach(function (s) {
        o.push({ t: "li", v: s.dim + "：" + Number(s.value).toFixed(1) + "/5 — " + s.reason });
      });
      o.push({ t: "p", v: "创新性证据：" + t.novel });
      o.push({ t: "p", v: "建议切入点：" + t.start });
    });
    o.push({ t: "h2", v: "文献清单" });
    (r.papers || []).forEach(function (p, i) {
      o.push({ t: "li", v: (i + 1) + ". " + p.title + "（" + (p.year || "—") + "，被引 " + (p.cites || 0) + "）" });
    });
    return o;
  }

  function toMarkdown(r) {
    var lines = [];
    blocks(r).forEach(function (b) {
      if (b.t === "h1") lines.push("# " + b.v, "");
      else if (b.t === "h2") lines.push("## " + b.v, "");
      else if (b.t === "h3") lines.push("### " + b.v, "");
      else if (b.t === "li") lines.push("- " + b.v);
      else lines.push(b.v, "");
    });
    return lines.join("\n");
  }

  function toWordHtml(r) {
    var h = '<html><head><meta charset="utf-8"><title>探隙报告</title></head><body style="font-family:Microsoft YaHei,sans-serif;line-height:1.7">';
    blocks(r).forEach(function (b) {
      if (b.t === "h1") h += "<h1>" + b.v + "</h1>";
      else if (b.t === "h2") h += "<h2>" + b.v + "</h2>";
      else if (b.t === "h3") h += "<h3>" + b.v + "</h3>";
      else if (b.t === "li") h += "<p>· " + b.v + "</p>";
      else h += "<p>" + b.v + "</p>";
    });
    return h + "</body></html>";
  }

  function save(text, filename, mime) {
    var blob = new Blob([text], { type: mime + ";charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  var realOpen = window.open;
  window.open = function (u, name, feat) {
    if (MODE === "demo" && typeof u === "string" && u.indexOf("/api/job/") === 0 && JOB && JOB.report) {
      var base = "探隙报告-" + TOPIC.slice(0, 20);
      if (/format=doc/.test(u)) save(toWordHtml(JOB.report), base + ".doc", "application/msword");
      else save(toMarkdown(JOB.report), base + ".md", "text/markdown");
      return null;
    }
    return realOpen.apply(window, arguments);
  };

  /* ---------- 接口模拟 ---------- */
  function json(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }

  function route(url, init) {
    var path = url.split("?")[0];

    if (path === "/api/health") return json({ status: "ok", mode: "demo" });

    if (path === "/api/analyze") {
      var body = {};
      try { body = JSON.parse((init && init.body) || "{}"); } catch (e) { body = {}; }
      TOPIC = (body.topic || "未命名主题").trim();
      OPT.years = body.years || "近 5 年";
      OPT.count = Math.min(PAPER_TITLES.length, parseInt(body.count, 10) || 30);
      OPT.field = body.field || "不限";
      OPT.weight = (typeof body.weight === "number" && isFinite(body.weight)) ? body.weight : 0.3;
      BASE = buildPapers(TOPIC, OPT.count);
      runDemoJob(BASE, "");
      return json({ job_id: 1, message: "任务已启动（演示模式）" });
    }

    if (/^\/api\/job\/\d+$/.test(path)) {
      if (!JOB) return json({ detail: "任务不存在，请重新开始分析" }, 404);
      return json({
        job_id: 1, status: JOB.status, stage: JOB.stage,
        done: JOB.done, total: JOB.total, message: JOB.message,
        error: JOB.status === "cancelled" ? "已取消" : null,
        report: JOB.report
      });
    }

    if (/^\/api\/job\/\d+\/cancel$/.test(path)) {
      if (JOB) { JOB.status = "cancelled"; JOB.message = "已取消"; }
      if (TICK) { clearInterval(TICK); TICK = null; }
      return json({ ok: true, message: "已取消" });
    }

    if (/^\/api\/job\/\d+\/rerun$/.test(path)) {
      var rb = {};
      try { rb = JSON.parse((init && init.body) || "{}"); } catch (e) { rb = {}; }
      var ex = rb.exclude_ids || [];
      var kept = BASE.filter(function (p) { return ex.indexOf(p.id) === -1; });
      var maxId = kept.reduce(function (m, p) { return Math.max(m, p.id); }, -1);
      var added = (rb.added || []).filter(function (t) { return String(t || "").trim().length >= 5; });
      added.forEach(function (t) {
        maxId += 1;
        kept.push({
          id: maxId, title: String(t).trim(), year: 0, cites: 0, abstract: "",
          problem: "（手动补充，未解析正文）", method: "（手动补充，未解析正文）",
          conclusion: "（手动补充，未解析正文）", limitation: "（手动补充，未解析正文）",
          source: "added"
        });
      });
      if (!kept.length) return json({ detail: "全部文献都被剔除了，请至少保留 1 篇" }, 409);
      var note = "人工调整后重析：剔除 " + (BASE.length - (kept.length - added.length)) + " 篇、补充 " + added.length + " 条";
      runDemoJob(kept, note);
      return json({ job_id: 1, message: "重析任务已启动" });
    }

    return json({ detail: "演示模式未实现该接口：" + path }, 404);
  }

  /* ---------- 启动探测 + 接管 fetch ---------- */
  var ready = (function () {
    if (!realFetch) { MODE = "demo"; return Promise.resolve("demo"); }
    return realFetch("/api/health", { cache: "no-store" })
      .then(function (r) { MODE = r.ok ? "live" : "demo"; return MODE; })
      .catch(function () { MODE = "demo"; return MODE; });
  })();

  window.fetch = function (input, init) {
    var url = (typeof input === "string") ? input : ((input && input.url) || "");
    if (url.indexOf("/api/") !== 0) {
      return realFetch ? realFetch(input, init) : Promise.reject(new Error("fetch unavailable"));
    }
    return ready.then(function (mode) {
      if (mode === "live") return realFetch(input, init);
      return route(url, init || {});
    });
  };

  if (window.console && console.info) {
    ready.then(function (mode) {
      console.info("[GapScout] 数据模式：" + (mode === "live" ? "真实后端" : "内置演示数据"));
    });
  }
})();
