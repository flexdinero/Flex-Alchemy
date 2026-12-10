(() => {
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const state = { missions: [], runsByMission: new Map(), runs: new Map(), selectedMission: null, activeRunId: null, busy: false, toastTimer: null };
  const dialog = $('#mission-dialog'), detailDialog = $('#detail-dialog');
  const activeStatuses = new Set(['queued','executing','verifying']);
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dateTime = value => { if (!value) return 'Time not recorded'; const d = new Date(value); return Number.isNaN(+d) ? escapeHTML(value) : d.toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}); };
  const humanStatus = s => ({queued:'Queued',executing:'In progress',verifying:'Checking brief',verified:'Brief verified',failed:'Failed',cancelled:'Cancelled'}[s] || (s ? s.replace(/[_-]/g,' ') : 'No run yet'));
  const badgeClass = s => activeStatuses.has(s) ? 'active' : s === 'verified' ? 'verified' : ['failed','cancelled'].includes(s) ? s : '';
  function toast(message) { const el=$('#toast'); el.textContent=message; el.classList.add('visible'); clearTimeout(state.toastTimer); state.toastTimer=setTimeout(()=>el.classList.remove('visible'),3800); }
  async function api(path, options={}) {
    const res = await fetch(path, { ...options, headers: { ...(options.body ? {'Content-Type':'application/json'} : {}), ...(options.headers||{}) }, cache:'no-store' });
    const text = await res.text(); let data={}; try { data=text ? JSON.parse(text) : {}; } catch { data={message:text}; }
    if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`);
    return data;
  }
  function setConnection(ok, text) { $('#connection-label').textContent=text; const dot=$('.rail-status .pulse-dot'); if(dot){dot.style.background=ok?'var(--green)':'var(--amber)';dot.style.boxShadow=ok?'0 0 0 3px color-mix(in srgb,var(--green) 14%,transparent)':'0 0 0 3px color-mix(in srgb,var(--amber) 14%,transparent)';} }
  function newestRun(missionId) { return (state.runsByMission.get(missionId)||[])[0] || null; }
  async function health() { try { const h=await api('/api/health'); setConnection(true, h.mode==='hosted-brief-proof' ? 'Connected · private workspace' : 'Connected'); } catch { setConnection(false,'API unavailable'); } }
  async function loadMissions({quiet=false}={}) {
    if (!quiet) $('#mission-list').innerHTML='<div class="loading-row"><span class="spinner"></span>Loading workspace…</div>';
    try {
      const result=await api('/api/missions'); state.missions=Array.isArray(result.missions)?result.missions:[];
      await Promise.all(state.missions.map(async m=>{try{const r=await api(`/api/missions/${encodeURIComponent(m.id)}/runs`);const runs=Array.isArray(r.runs)?r.runs:[];state.runsByMission.set(m.id,runs);runs.forEach(run=>state.runs.set(run.id,run));}catch{state.runsByMission.set(m.id, state.runsByMission.get(m.id)||[]);}}));
      setConnection(true,'Connected · private workspace'); renderMissions(); renderStats();
      if(state.selectedMission && detailDialog.open) await refreshDetail(state.selectedMission.id, {quiet:true});
      armPolling();
    } catch(error) {
      setConnection(false,'API unavailable');
      $('#mission-list').innerHTML=`<div class="empty-state"><div class="empty-symbol" aria-hidden="true">!</div><h3>Workspace could not load</h3><p>${escapeHTML(error.message)}. Check the connection and try again.</p><button class="button button-secondary" id="retry-load">Try again</button></div>`;
      $('#retry-load')?.addEventListener('click',()=>loadMissions());
      if(!quiet) { $('#active-total').textContent='—';$('#verified-total').textContent='—';$('#attention-total').textContent='—'; }
    }
  }
  function renderStats() {
    const runs=[...state.runs.values()];
    $('#mission-count').textContent=state.missions.length;
    $('#active-total').textContent=state.missions.filter(m=>activeStatuses.has((newestRun(m.id)||{}).status)).length;
    $('#verified-total').textContent=runs.filter(r=>r.status==='verified').length;
    $('#attention-total').textContent=runs.filter(r=>['failed','cancelled'].includes(r.status)).length;
  }
  function renderMissions() {
    const host=$('#mission-list');
    if(!state.missions.length) { host.innerHTML='<div class="empty-state"><div class="empty-symbol" aria-hidden="true">✳</div><h3>Your first mission starts here</h3><p>Describe one useful outcome. You will review the brief before authorizing a sandbox run.</p><button class="button button-primary" id="empty-create">Create a mission <span aria-hidden="true">→</span></button></div>'; $('#empty-create').addEventListener('click',openCreate); return; }
    host.innerHTML=state.missions.map(m=>{
      const run=newestRun(m.id), status=run?.status || m.status || 'not-started';
      const stepCount=run ? `${run.stepsUsed ?? 0} / ${run.maxSteps ?? m.maxSteps ?? '—'} steps` : `${m.maxSteps ?? '—'} step limit`;
      return `<article class="mission-row" data-mission="${escapeHTML(m.id)}"><span class="mission-glyph" aria-hidden="true">◇</span><div class="mission-copy"><div class="mission-title">${escapeHTML(m.title)}</div><p class="mission-goal">${escapeHTML(m.goal)}</p><div class="mission-meta"><span>${run ? dateTime(run.updatedAt||run.createdAt) : dateTime(m.createdAt)}</span><i class="mini-dot"></i><span>${escapeHTML(stepCount)}</span>${run?.status==='verified'?'<i class="mini-dot"></i><span>Mission brief verified · goal not executed</span>':''}</div><div class="mission-actions"><button class="small-action open-mission" type="button" data-id="${escapeHTML(m.id)}">Review details</button>${!run||['verified','failed','cancelled'].includes(run.status)?`<button class="small-action start-run" type="button" data-id="${escapeHTML(m.id)}">Start sandbox run</button>`:''}${run&&activeStatuses.has(run.status)?`<button class="small-action cancel-run" type="button" data-run="${escapeHTML(run.id)}">Cancel run</button>`:''}</div></div><span class="status-badge ${badgeClass(status)}">${escapeHTML(humanStatus(status))}</span></article>`;
    }).join('');
    $$('.mission-row').forEach(row=>row.addEventListener('click',e=>{if(e.target.closest('button'))return;openDetail(row.dataset.mission);}));
    $$('.open-mission').forEach(b=>b.addEventListener('click',()=>openDetail(b.dataset.id)));
    $$('.start-run').forEach(b=>b.addEventListener('click',()=>startRun(b.dataset.id,b)));
    $$('.cancel-run').forEach(b=>b.addEventListener('click',()=>cancelRun(b.dataset.run,b)));
  }
  function openCreate() { $('#mission-form').reset();$('#form-error').hidden=true;$('#mission-dialog').showModal();setTimeout(()=>$('#mission-title').focus(),30); }
  $('#new-mission').addEventListener('click',openCreate); $('#start-brief').addEventListener('click',openCreate);
  $$('.close-dialog').forEach(b=>b.addEventListener('click',()=>dialog.close()));
  $$('.close-detail').forEach(b=>b.addEventListener('click',()=>detailDialog.close()));
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()}); detailDialog.addEventListener('click',e=>{if(e.target===detailDialog)detailDialog.close()});
  $('#mission-form').addEventListener('submit', async e=>{
    e.preventDefault(); if(state.busy)return; const form=e.currentTarget, button=$('#create-submit'), error=$('#form-error');
    const body={title:form.elements.title.value.trim(),goal:form.elements.goal.value.trim(),acceptanceCriteria:form.elements.acceptanceCriteria.value.split('\n').map(x=>x.trim()).filter(Boolean),maxSteps:Number(form.elements.maxSteps.value)};
    if (!body.acceptanceCriteria.length) delete body.acceptanceCriteria;
    if(!body.title||!body.goal){error.textContent='Add a mission name and describe the outcome.';error.hidden=false;return;}
    state.busy=true;button.disabled=true;button.innerHTML='<span class="spinner"></span> Saving…';error.hidden=true;
    try { const result=await api('/api/missions',{method:'POST',body:JSON.stringify(body)});const mission=result.mission||result;dialog.close();toast('Mission created. Review it before starting a run.');await loadMissions();if(mission.id)openDetail(mission.id); }
    catch(err){error.textContent=`Mission was not created: ${err.message}`;error.hidden=false;}
    finally{state.busy=false;button.disabled=false;button.innerHTML='Create mission <span aria-hidden="true">→</span>';}
  });
  async function startRun(id, button) {
    if(button){button.disabled=true;button.textContent='Starting…';}
    try { const result=await api(`/api/missions/${encodeURIComponent(id)}/runs`,{method:'POST',body:'{}'});const run=result.run||result;state.runs.set(run.id,run);state.activeRunId=run.id;toast('Sandbox run started. Its activity and checks will update here.');await loadMissions({quiet:true});if(detailDialog.open) await refreshDetail(id);else openDetail(id);armPolling(); }
    catch(err){toast(`Run did not start: ${err.message}`);if(button){button.disabled=false;button.textContent='Start sandbox run';}}
  }
  async function cancelRun(id, button) {
    if(button){button.disabled=true;button.textContent='Cancelling…';}
    try { const result=await api(`/api/runs/${encodeURIComponent(id)}/cancel`,{method:'POST',body:'{}'});const run=result.run||result;state.runs.set(run.id,run);state.activeRunId=null;toast('Cancellation requested. Run status is being refreshed.');await loadMissions({quiet:true});const m=state.missions.find(x=>x.id===run.missionId);if(m&&detailDialog.open)await refreshDetail(m.id);armPolling(); }
    catch(err){toast(`Run could not be cancelled: ${err.message}`);if(button){button.disabled=false;button.textContent='Cancel run';}}
  }
  async function openDetail(id) { const m=state.missions.find(x=>String(x.id)===String(id));if(!m)return;state.selectedMission=m;$('#detail-title').textContent=m.title;$('#detail-content').innerHTML='<div class="loading-row"><span class="spinner"></span>Loading mission and evidence…</div>';detailDialog.showModal();await refreshDetail(id); }
  function eventText(event) {
    const p=event.payload||{}; const raw=p.message||p.detail||p.label||p.status||p.action||event.type||'Activity recorded';
    return typeof raw==='string'?raw:JSON.stringify(raw);
  }
  function renderDetail(mission, runs, runData) {
    state.selectedMission=mission;const criteria=Array.isArray(mission.acceptanceCriteria)?mission.acceptanceCriteria:[];
    const current=runData?.run||runs[0]||null;const events=runData?.events||[];const evidence=runData?.evidence||[];const artifact=runData?.artifact||null;
    const canRun=!current||['verified','failed','cancelled'].includes(current.status);
    const runBadge=current?`<span class="status-badge ${badgeClass(current.status)}">${escapeHTML(humanStatus(current.status))}</span>`:'<span class="status-badge">Not started</span>';
    let out=`<div class="detail-header-row"><p class="detail-goal">${escapeHTML(mission.goal)}</p><div>${runBadge}<div class="detail-actions">${canRun?'<button class="button button-primary" id="detail-start">Start sandbox run →</button>':''}${current&&activeStatuses.has(current.status)?'<button class="button button-quiet" id="detail-cancel">Cancel run</button>':''}</div></div></div>`;
    out+=`<div class="verdict-line"><b>Scope:</b> This sandbox run generates and verifies a mission brief. A verified brief means the brief checks passed; the requested mission goal has not been executed.</div>`;
    out+=`<section class="detail-section"><h3>Acceptance checks</h3>${criteria.length?`<ul class="criteria-list">${criteria.map(c=>`<li>${escapeHTML(c)}</li>`).join('')}</ul>`:'<p>No acceptance checks were added to this mission.</p>'}</section>`;
    if(current){
      out+=`<section class="detail-section"><h3>Latest run <span class="status-badge ${badgeClass(current.status)}">${escapeHTML(humanStatus(current.status))}</span></h3><p>Run started ${dateTime(current.createdAt)} · ${escapeHTML(current.stepsUsed??0)} of ${escapeHTML(current.maxSteps??mission.maxSteps??'—')} steps used${current.verdict?`<br>${escapeHTML(current.verdict)}`:''}${current.error?`<br><span style="color:var(--red)">${escapeHTML(current.error)}</span>`:''}</p></section>`;
      out+=`<section class="detail-section"><h3>Activity</h3>${events.length?`<div class="event-list">${events.map(ev=>`<div class="event-item"><i class="event-bullet"></i><span>${escapeHTML(eventText(ev))}</span><time>${dateTime(ev.createdAt)}</time></div>`).join('')}</div>`:'<p>No activity events have been recorded for this run.</p>'}</section>`;
      out+=`<section class="detail-section"><h3>Verification evidence</h3>${evidence.length?evidence.map(ev=>`<div class="evidence-card"><span class="evidence-check ${ev.passed?'':'fail'}" aria-label="${ev.passed?'Passed':'Failed'}">${ev.passed?'✓':'!'}</span><div><b>${escapeHTML(ev.check)}</b><p>${escapeHTML(ev.detail)}</p></div></div>`).join(''):'<p>No verification evidence is available yet. This does not mean the mission goal is complete.</p>'}</section>`;
      out+=`<section class="detail-section"><h3>Artifact</h3>${artifact?.content?`<p class="artifact-meta">Mission brief artifact${artifact.sha256?` · SHA-256 ${escapeHTML(artifact.sha256)}`:''}</p><pre class="artifact-box">${escapeHTML(artifact.content)}</pre>`:'<p>No artifact has been recorded for this run yet.</p>'}</section>`;
    } else out+='<section class="detail-section"><h3>Run status</h3><p>No run exists yet. Review the mission scope and start a sandbox run when ready.</p></section>';
    if(runs.length>1)out+=`<section class="detail-section"><h3>Earlier runs</h3>${runs.slice(1).map(r=>`<p><span class="status-badge ${badgeClass(r.status)}">${escapeHTML(humanStatus(r.status))}</span> · ${dateTime(r.createdAt)} · ${escapeHTML(r.id)}</p>`).join('')}</section>`;
    $('#detail-content').innerHTML=out;
    $('#detail-start')?.addEventListener('click',e=>startRun(mission.id,e.currentTarget));$('#detail-cancel')?.addEventListener('click',e=>cancelRun(current.id,e.currentTarget));
  }
  async function refreshDetail(id,{quiet=false}={}) {
    try {
      const [missionResult,historyResult]=await Promise.all([api(`/api/missions/${encodeURIComponent(id)}`),api(`/api/missions/${encodeURIComponent(id)}/runs`)]);
      const mission=missionResult.mission||missionResult;const runs=Array.isArray(historyResult.runs)?historyResult.runs:[];state.runsByMission.set(mission.id,runs);runs.forEach(r=>state.runs.set(r.id,r));
      const current=runs[0]||null;let data=null;
      if(current){try{data=await api(`/api/runs/${encodeURIComponent(current.id)}`);if(data.run)state.runs.set(data.run.id,data.run);}catch(error){if(!quiet)toast(`Run detail could not load: ${error.message}`);data={run:current,events:[],evidence:[],artifact:null};}}
      renderDetail(mission,runs,data);renderMissions();renderStats();armPolling();
    } catch(error) { $('#detail-content').innerHTML=`<div class="empty-state"><div class="empty-symbol">!</div><h3>Mission details unavailable</h3><p>${escapeHTML(error.message)}</p><button class="button button-secondary" id="retry-detail">Try again</button></div>`;$('#retry-detail').addEventListener('click',()=>refreshDetail(id)); }
  }
  let pollTimer=null;
  function armPolling() {
    clearTimeout(pollTimer);const hasActive=[...state.runs.values()].some(r=>activeStatuses.has(r.status));if(!hasActive)return;
    pollTimer=setTimeout(async()=>{
      const ids=[...state.runs.values()].filter(r=>activeStatuses.has(r.status)).map(r=>r.id);
      await Promise.all(ids.map(async id=>{try{const data=await api(`/api/runs/${encodeURIComponent(id)}`);if(data.run)state.runs.set(id,data.run);if(state.selectedMission?.id===data.run?.missionId&&detailDialog.open){const arr=state.runsByMission.get(data.run.missionId)||[];if(arr[0]?.id===id)await refreshDetail(data.run.missionId,{quiet:true});}}catch{}}));
      await loadMissions({quiet:true});
    },1400);
  }
  $('#refresh-missions').addEventListener('click',()=>loadMissions());
  $('#theme-toggle').addEventListener('click',()=>{const light=document.documentElement.dataset.theme!=='light';document.documentElement.dataset.theme=light?'light':'dark';$('#theme-label').textContent=light?'Light':'Dark';try{localStorage.setItem('fa-theme',light?'light':'dark')}catch{}});
  try {const theme=localStorage.getItem('fa-theme');if(theme==='light'){document.documentElement.dataset.theme='light';$('#theme-label').textContent='Light';}}catch{}
  const now=new Date();$('#today-label').textContent=now.toLocaleDateString([], {weekday:'short',month:'short',day:'numeric'});
  health();loadMissions();setInterval(health,30000);
})();
