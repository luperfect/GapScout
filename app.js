"use strict";
/* 探隙 GapScout MVP 前端：轮询任务进度，渲染报告；所有按钮均绑定处理。 */
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const state = { jobId: null, timer: null, report: null, excluded: new Set(), added: [], files: [] };

/* ---------- 通用 ---------- */
function toast(msg){ const t=$("#toast"); t.textContent=msg; t.classList.add("show"); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove("show"),2600); }
function show(id){ $$(".screen").forEach(s=>s.classList.remove("active")); $("#"+id).classList.add("active"); window.scrollTo({top:0}); }
function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function stopPoll(){ if(state.timer){ clearInterval(state.timer); state.timer=null; } }

/* ---------- 主题切换 ---------- */
$("#themeBtn").addEventListener("click",()=>{
  const dark = document.documentElement.dataset.theme!=="dark";
  document.documentElement.dataset.theme = dark?"dark":"light";
  $("#themeBtn").textContent = dark?"☀ 浅色":"🌓 深色";
});

/* ---------- 输入页 ---------- */
$$("[data-ex]").forEach(b=>b.addEventListener("click",()=>{ $("#topicInput").value=b.dataset.ex; updateCount(); }));
function updateCount(){ const v=$("#topicInput").value; $("#charCount").textContent=v.length+" / 500"; $("#charCount").classList.toggle("over", v.length>=480); }
$("#topicInput").addEventListener("input", updateCount);
function err(m){ $("#fieldErr").textContent=m; $("#fieldErr").classList.toggle("show", !!m); }
function validateInput(){
  const v=$("#topicInput").value.trim();
  if(!v){ err("请先输入研究方向：关键词或一句研究问题都可以"); return null; }
  if(v.length<2 || !/[一-龥A-Za-z0-9]/.test(v)){ err("输入太短或全是符号，请输入有含义的关键词或研究问题"); return null; }
  if(v.length>500){ err("输入超过 500 字，请精简"); return null; }
  err(""); return v;
}
$("#btnStart").addEventListener("click", async ()=>{
  const topic = validateInput(); if(!topic) return;
  const body = { topic, years:$("#optYears").value, count:parseInt($("#optCount").value,10), field:$("#optField").value, weight:parseFloat($("#optWeight").value) };
  $("#btnStart").disabled = true;
  try{
    const r = await fetch("/api/analyze", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) });
    if(!r.ok){
      let msg = "请求失败："+r.status;
      try{ const d=await r.json(); msg = (d.detail && d.detail[0] && d.detail[0].msg) ? d.detail[0].msg : (d.detail||msg); }catch(e){}
      if(r.status===409) toast(msg); else { err(msg); }
      $("#btnStart").disabled = false; return;
    }
    const d = await r.json();
    state.jobId = d.job_id;
    $("#waitTopic").textContent = topic; $("#st2total").textContent = body.count;
    resetWaitUI(); show("screen-wait");
    startPoll();
  }catch(e){ err("网络错误，无法启动分析："+e.message); $("#btnStart").disabled = false; }
});
$("#btnErrRetry").addEventListener("click", ()=>{ show("screen-input"); $("#btnStart").disabled=false; toast("已回到输入页，可重新开始"); });
$("#btnErrBack").addEventListener("click", ()=>{ show("screen-input"); $("#btnStart").disabled=false; });

/* ---------- 等待页 ---------- */
function resetWaitUI(){
  ["st1","st2","st3","st4"].forEach(id=>{ const el=$("#"+id); el.classList.remove("on","done"); });
  $("#st2n").textContent="0"; $("#pbarFill").style.width="0%"; $("#midline").textContent="正在准备…";
}
const STAGE_INDEX = { retrieving:1, extracting:2, clustering:3, scoring:4, rendering:4 };
function setStage(n, done, total){
  for(let i=1;i<=4;i++){ const el=$("#st"+i); el.classList.toggle("on", i===n); el.classList.toggle("done", i<n); }
  let pct=(n-1)*25;
  if(n===2 && total>0) pct += 50*done/total;
  if(n>=3) pct += (n===3?25:50);
  $("#pbarFill").style.width = Math.min(100,pct)+"%";
}
function startPoll(){
  stopPoll();
  state.timer = setInterval(async ()=>{
    try{
      const r = await fetch("/api/job/"+state.jobId);
      if(!r.ok) throw new Error("HTTP "+r.status);
      const d = await r.json();
      if(d.status==="done" && d.report){ stopPoll(); state.report=d.report; renderReport(d.report); show("screen-result"); toast(d.message||"分析完成"); return; }
      if(d.status==="error" || d.status==="cancelled"){ stopPoll(); showError(d.error || d.message || "分析未完成"); return; }
      if(d.status==="rerunning" || d.status==="running" || d.status==="pending"){
        const n = STAGE_INDEX[d.stage]||1;
        setStage(n, d.done||0, d.total||0);
        $("#st2n").textContent = d.done||0;
        $("#midline").textContent = d.message||"处理中…";
        if(d.total) $("#st2total").textContent=d.total;
      }
    }catch(e){ /* 网络抖动：下一轮重试，不打断 */ }
  }, 500);
}
$("#btnCancel").addEventListener("click", async ()=>{
  stopPoll();
  if(state.jobId){ try{ await fetch("/api/job/"+state.jobId+"/cancel", {method:"POST"}); }catch(e){} }
  $("#btnStart").disabled=false;
  $("#topicInput").value = state.report ? state.report.topic : $("#topicInput").value;
  show("screen-input"); toast("已取消分析");
});

/* ---------- 错误页 ---------- */
function showError(msg){
  $("#errDesc").textContent = msg;
  show("screen-error");
}

/* ---------- 结果页渲染 ---------- */
function renderReport(report){
  $("#resTopic").textContent = report.topic;
  const badges=[];
  const m = report.meta||{};
  if(m.mode==="demo") badges.push("演示模式 · 数据为演示数据");
  if(m.degraded) badges.push("已降级处理");
  if(m.cached) badges.push("缓存快照 · 离线展示");
  if(m.rerun_note) badges.push(m.rerun_note);
  const b=$("#resBadge"); b.style.display = badges.length?"":"none"; b.textContent = badges.join(" · ");
  $("#disclaimerBox").textContent = report.disclaimer||"";

  const t = report.tldr||{};
  $("#tldrBox").innerHTML =
    '<div class="k">30 秒结论 · 基于 '+((report.papers||[]).length)+' 篇文献'+(m.mode==="demo"?"（演示数据）":"")+'</div>'+
    '<div class="v">建议做：「'+esc(t.recommendation)+'」</div>'+
    '<div style="font-size:14px;color:var(--ink2)">因为：'+esc(t.because)+'</div>'+
    '<span class="novel">创新性 '+(t.novelty_score!=null?t.novelty_score.toFixed(1):"—")+'/5 · 置顶</span>'+
    '<span class="mini-note" style="margin-left:8px">加权计算：创新性权重 '+((m.weight||0.3).toFixed(2))+'</span>';

  renderCharts(report);
  $("#overviewText").innerHTML = '<p>'+esc(report.overview||"")+'</p>';
  $("#gapsList").innerHTML = (report.gaps||[]).map((g,i)=>gapHTML(g,i,report)).join("");
  $("#topicsList").innerHTML = (report.topics||[]).map((t,i)=>topicHTML(t,i,report)).join("");
  renderPapers(report);
  renderTrans(report);
  bindResultActions();
}
function gapHTML(g,i,report){
  const byId = new Map((report.papers||[]).map(p=>[p.id,p]));
  const evs=(g.evidence||[]).map(ev=>{
    const p = byId.get(ev.paper_id);
    if(!p) return '<div class="mini-note">（证据文献已被剔除）</div>';
    return '<details class="ev"><summary>证据文献：'+esc(p.title)+' <span class="mini-note">'+(p.year||"—")+' · 被引 '+(p.cites||0)+'</span>'+
      '<span class="tag '+(ev.tag==="支持"?"sup":"con")+'">'+(ev.tag==="支持"?"✓ 支持":"⚡ 矛盾")+'</span></summary><div class="body">'+
      '<p><b>研究问题：</b>'+esc(p.problem)+'</p><p><b>方法：</b>'+esc(p.method)+'</p><p><b>结论：</b>'+esc(p.conclusion)+'</p><p><b>局限：</b>'+esc(p.limitation)+'</p>'+
      '<p><b>摘要：</b>'+esc(p.abstract||"—")+'</p></div></details>';
  }).join("");
  return '<div class="gapblock" id="gap-'+i+'"><span class="gtype">'+esc(g.type)+'</span><div class="gtitle">缺口 '+(i+1)+'：'+esc(g.title)+'</div>'+
   '<p><span class="mk">缺口描述：</span>'+esc(g.desc)+'</p>'+
   '<p><span class="mk">为什么是缺口：</span>'+esc(g.why)+'</p>'+evs+
   '<p style="margin-top:8px"><span class="mk">建议切入点：</span>'+esc(g.tip)+'</p></div>';
}
function topicHTML(t,i,report){
  const w=(report.meta&&report.meta.weight)||0.3, o=(1-w)/4;
  const rows=(t.scores||[]).map(s=>{
    const v=s.value||0, pct=Math.min(100, v/5*100);
    return '<tr><td style="width:110px"><b>'+(s.dim==="创新性"?"★ "+s.dim:s.dim)+'</b>'+(s.dim==="创新性"?'<span class="tag sup" style="margin-left:4px">置顶</span>':'')+'</td><td class="sc">'+(v!=null?v.toFixed(1):"—")+'</td><td><div class="scorebar"><i style="width:'+pct+'%"></i></div></td><td>'+esc(s.reason)+'</td></tr>';
  }).join("");
  const tot=(t.scores||[]).reduce((s,x)=>s+(x.value||0)*(x.dim==="创新性"?w:o),0);
  return '<div class="topicblock"><div class="gtitle">选题方向 '+(i+1)+'</div>'+
   '<div class="qlist">'+(t.questions||[]).map(q=>'<li>'+esc(q)+'</li>').join("")+'</div>'+
   '<table class="scoretable"><tr><th>维度</th><th>评分</th><th style="width:190px"></th><th>理由</th></tr>'+rows+
   '<tr><td><b>加权总分</b></td><td class="sc">'+tot.toFixed(2)+'</td><td colspan="2" class="mini-note">创新性权重 '+w.toFixed(2)+'（可在输入页高级选项调整）</td></tr></table>'+
   '<div class="novel-ev"><b>创新性证据：</b>'+esc(t.novel)+'</div>'+
   '<p><span class="mk">建议切入点：</span>'+esc(t.start)+'</p></div>';
}
function renderCharts(report){
  const clusters = report.clusters||[];
  const svg=$("#clusterSvg");
  const colors=["var(--s1)","var(--s2)","var(--s3)","var(--other)","var(--s1)","var(--s3)"];
  const pos=[[170,120],[400,100],[180,230],[430,235],[300,180],[480,300]];
  let s="";
  clusters.slice(0,6).forEach((c,idx)=>{
    const size=c.size||5, r=Math.max(26,Math.min(72,10+size*1.5)), [x,y]=pos[idx];
    s+='<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+colors[idx]+'"><title>'+esc(c.name)+'：'+size+' 篇 · '+esc(c.desc||"")+'</title></circle>';
    s+='<text x="'+x+'" y="'+(y-4)+'" text-anchor="middle" font-size="13" font-weight="600" fill="#ffffff">'+esc(c.name)+'</text>';
    s+='<text x="'+x+'" y="'+(y+14)+'" text-anchor="middle" font-size="11" fill="#ffffff">'+size+' 篇</text>';
  });
  svg.innerHTML = s || '<text x="320" y="170" text-anchor="middle" fill="var(--ink2)">暂无聚类数据</text>';
  $("#clusterLegend").innerHTML = clusters.map((c,idx)=>'<span><i style="background:'+colors[idx]+'"></i>'+esc(c.name)+'</span>').join("");
  const trend = report.trend||[];
  const ts=$("#trendSvg");
  if(!trend.length){ ts.innerHTML='<text x="320" y="150" text-anchor="middle" fill="var(--ink2)">暂无趋势数据</text>'; }
  else{
    const maxV=Math.max(1,...trend.map(t=>t.count||0)), W=640,H=300,padL=44,padB=34,padT=20;
    const bw=24, gap=(W-padL-20-trend.length*bw)/(trend.length+1);
    let g="";
    for(let i=0;i<=4;i++){ const yy=padT+(H-padT-padB)*i/4;
      g+='<line x1="'+padL+'" y1="'+yy+'" x2="'+(W-10)+'" y2="'+yy+'" stroke="var(--grid)" stroke-width="1"/>';
      g+='<text x="'+(padL-8)+'" y="'+(yy+4)+'" text-anchor="end" font-size="11" fill="var(--ink2)">'+Math.round(maxV*i/4)+'</text>'; }
    trend.forEach((t,idx)=>{
      const h=(H-padT-padB)*(t.count||0)/maxV, x=padL+gap*(idx+1)+bw*idx, y=H-padB-h;
      g+='<rect x="'+x+'" y="'+y+'" width="'+bw+'" height="'+h+'" rx="4" fill="var(--seq)"><title>'+esc(t.year)+' 年：'+(t.count||0)+' 篇</title></rect>';
      g+='<text x="'+(x+bw/2)+'" y="'+(y-6)+'" text-anchor="middle" font-size="11" fill="var(--ink2)">'+(t.count||0)+'</text>';
      g+='<text x="'+(x+bw/2)+'" y="'+(H-padB+16)+'" text-anchor="middle" font-size="11" fill="var(--ink2)">'+esc(t.year)+'</text>';
    });
    g+='<line x1="'+padL+'" y1="'+(H-padB)+'" x2="'+(W-10)+'" y2="'+(H-padB)+'" stroke="var(--axis)" stroke-width="1"/>';
    ts.innerHTML=g;
  }
  $("#gapCards").innerHTML = (report.gaps||[]).map((g,i)=>
    '<div class="gapcard" data-gap="'+i+'" role="button" tabindex="0"><div class="gt">'+esc(g.type)+'</div><div class="gn">缺口 '+(i+1)+'：'+esc(g.title)+'</div><div class="mini-note">点击定位到报告正文</div></div>').join("");
  $$(".gapcard").forEach(c=>c.addEventListener("click",()=>{
    const el=$("#gap-"+c.dataset.gap); if(!el) return;
    el.scrollIntoView({behavior:"smooth",block:"start"}); el.classList.add("flash"); setTimeout(()=>el.classList.remove("flash"),1600);
  }));
  $$(".tab").forEach(t=>t.addEventListener("click",()=>{
    $$(".tab").forEach(x=>x.classList.remove("on")); t.classList.add("on");
    $$(".tabpanel").forEach(x=>x.classList.remove("on")); $("#"+t.dataset.tab).classList.add("on");
  }));
}
function renderPapers(report){
  const papers=report.papers||[];
  $("#paperCount").textContent = "共 "+papers.length+" 篇 · 已剔除 "+state.excluded.size+" 篇";
  $("#paperList").innerHTML = papers.map(p=>{
    const off=state.excluded.has(p.id);
    return '<details class="ev" style="margin-bottom:4px"><summary style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">'+
     '<input type="checkbox" data-pid="'+p.id+'" '+(off?"checked":"")+' style="transform:scale(1.15);flex:0 0 auto">'+
     '<span class="t">'+esc(p.title)+'</span><span class="meta">'+(p.year||"—")+' · 被引 '+(p.cites||0)+'</span>'+
     (p.source==="added"?'<span class="tag" style="background:var(--ink2);color:var(--surface)">手动补充</span>':'')+'</summary>'+
     '<div class="papercard"><p><b>研究问题：</b>'+esc(p.problem)+'</p><p><b>方法：</b>'+esc(p.method)+'</p><p><b>结论：</b>'+esc(p.conclusion)+'</p><p><b>局限：</b>'+esc(p.limitation)+'</p><p><b>摘要：</b>'+esc(p.abstract||"—")+'</p></div></details>';
  }).join("");
  $$("#paperList input[type=checkbox]").forEach(cb=>cb.addEventListener("change",()=>{
    const pid=parseInt(cb.dataset.pid,10);
    cb.checked?state.excluded.add(pid):state.excluded.delete(pid);
    $("#paperCount").textContent="共 "+papers.length+" 篇 · 已剔除 "+state.excluded.size+" 篇";
  }));
  const pend = state.added.concat(state.files);
  if(pend.length){
    $("#paperList").insertAdjacentHTML("beforeend",
      '<div class="mini-note" style="margin:8px 0 4px">待提交的补充条目（'+pend.length+' 条，点「重新分析」生效）</div>'+
      pend.map((a,idx)=>'<div class="paperrow" style="border-style:dashed"><span class="t">'+esc(a.title)+'</span>'+
        (a.badge?'<span class="tag" style="background:var(--ink2);color:var(--surface)">'+esc(a.badge)+'</span>':'')+
        '<button class="btn small" data-rm="'+idx+'">移除</button></div>').join(""));
    $$("[data-rm]").forEach(b=>b.addEventListener("click",()=>{
      const idx=parseInt(b.dataset.rm,10);
      if(idx<state.added.length) state.added.splice(idx,1); else state.files.splice(idx-state.added.length,1);
      renderPapers(report);
    }));
  }
}
function renderTrans(report){
  const tr=report.transparency||{};
  $("#transBox").innerHTML =
   '<p>· 数据库：'+esc(tr.databases)+'</p>'+
   '<p>· 时间窗：'+esc(tr.years)+'　·　深度分析：'+esc(tr.count)+' 篇</p>'+
   '<p>· 排序规则：'+esc(tr.ranking)+'　·　学科过滤：'+esc(tr.field)+'</p>'+
   ((tr.notes||[]).map(n=>'<p>· 备注：'+esc(n)+'</p>').join(""))+
   '<p class="mini-note">⚠ 本检索存在遗漏可能：仅覆盖英文开放数据库，未含中文数据库与灰色文献。</p>';
}
function bindResultActions(){
  $("#btnExportMD").onclick = ()=>{ if(state.jobId!=null) window.open("/api/job/"+state.jobId+"/export?format=md","_blank"); toast("Markdown 已导出（开题可用格式）"); };
  $("#btnExportMD2").onclick = ()=>{ $("#btnExportMD").click(); };
  $("#btnExportWord").onclick = ()=>{ if(state.jobId!=null) window.open("/api/job/"+state.jobId+"/export?format=doc","_blank"); toast("Word 已导出（用 Word 打开即可）"); };
  $("#btnNewTopic").onclick = ()=>{ stopPoll(); state.report=null; state.excluded=new Set(); state.added=[]; state.files=[]; $("#btnStart").disabled=false; show("screen-input"); $("#topicInput").value=""; updateCount(); toast("已回到输入页，换个主题试试"); };
  $("#btnNewTopic2").onclick = ()=>{ $("#btnNewTopic").click(); };
  $("#btnMeetAdvisor").onclick = ()=>{ toast("建议：把导出的报告发给导师，重点展示「创新性证据」部分"); };
  $("#btnRerun").onclick = async ()=>{
    if(!state.jobId) { toast("任务不存在，请重新开始分析"); return; }
    const exclude_ids=[...state.excluded];
    const added=state.added.map(a=>a.title).concat(state.files.map(f=>f.title));
    if(!exclude_ids.length && !added.length){ toast("未做任何调整。如无变化无需重析（仍可点击以重新生成）"); }
    const btn=$("#btnRerun"); btn.disabled=true; btn.textContent="重新分析中…";
    $("#rerunNote").textContent="正在应用调整并重跑缺口识别与评估…";
    try{
      const r=await fetch("/api/job/"+state.jobId+"/rerun",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({exclude_ids,added})});
      if(!r.ok){ let msg="重析请求失败："+r.status; try{const d=await r.json(); msg=(d.detail&&d.detail[0]&&d.detail[0].msg)?d.detail[0].msg:(d.detail||msg);}catch(e){} toast(msg); btn.disabled=false; btn.textContent="重新分析（应用剔除与补充）"; $("#rerunNote").textContent=""; return; }
      $("#rerunNote").textContent="重析中…";
      startPoll(); // 轮询直到 done → renderReport 更新页面
    }catch(e){ toast("网络错误："+e.message); btn.disabled=false; btn.textContent="重新分析（应用剔除与补充）"; $("#rerunNote").textContent=""; }
  };
  $("#btnPickFile").onclick = ()=>{ $("#fileInput").click(); };
  $("#fileInput").onchange = ()=>{
    const fs=$("#fileInput").files; if(!fs.length){ toast("未选择文件"); return; }
    [...fs].forEach(f=>{ const size=f.size>1048576?(f.size/1048576).toFixed(1)+" MB":Math.max(1,Math.round(f.size/1024))+" KB";
      state.files.push({title:f.name+"（"+size+"）", badge:"自备文件 · 仅列清单，未解析"}); });
    $("#fileInput").value=""; renderPapers(state.report); toast("已加入 "+fs.length+" 个文件（仅列清单，未解析正文）");
  };
  $("#btnAddPapers").onclick = ()=>{
    const txt=$("#addText").value.trim(); let ok=0,bad=0;
    if(txt){ txt.split("\n").map(s=>s.trim()).filter(Boolean).forEach(line=>{
      if(/^10\.\d{4,9}\/|^https?:\/\/doi\.org\/|[一-龥A-Za-z0-9].{5,}/.test(line)){ state.added.push({title:line,badge:"粘贴补充"}); ok++; }
      else { state.added.push({title:line,badge:"无法识别 · 已跳过"}); bad++; }
    }); }
    if(!ok && !bad){ toast("请先粘贴标题/DOI 或选择文件"); return; }
    $("#addText").value=""; renderPapers(state.report);
    toast("已添加 "+ok+" 条"+(bad?"，"+bad+" 条无法识别（不会参与分析）":"")+"。点击「重新分析」应用");
  };
}
