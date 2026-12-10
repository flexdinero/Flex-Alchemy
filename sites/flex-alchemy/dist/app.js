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
  const skillState={skills:[],commandRuns:[],ledgerError:null};
  const skillNames={ 'fa-intake':'Intake brief','fa-verify':'Brief verification','fa-research':'Supplied source notes' };
  function showView(name){
    const overview=$('#overview'),skills=$('#skills-view'),sources=$('#sources-view'),operations=$('#operations-view'),integrations=$('#integrations-view');
    overview.hidden=name==='skills'||name==='sources'||name==='operations'||name==='integrations';skills.hidden=name!=='skills';sources.hidden=name!=='sources';operations.hidden=name!=='operations';integrations.hidden=name!=='integrations';
    const titles={overview:'Overview',missions:'Missions',skills:'Skills & Commands',sources:'Sources & Evidence',operations:'Operations',integrations:'Integrations'};
    $('#breadcrumb-title').textContent=titles[name]||'Overview';
    $$('.nav-list [data-view]').forEach(b=>{const active=b.dataset.view===name;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    if(name==='skills')loadSkills();if(name==='sources')loadLedger();if(name==='operations')loadOperations();if(name==='integrations')loadIntegrations();
    if(name==='missions'){overview.hidden=false;setTimeout(()=>$('#missions').scrollIntoView({behavior:'smooth',block:'start'}),0);}
  }
  $$('[data-view]').forEach(el=>el.addEventListener('click',e=>{e.preventDefault();showView(el.dataset.view);}));
  $('#help-button').addEventListener('click',()=>$('#help-dialog').showModal());
  $$('.close-help').forEach(b=>b.addEventListener('click',()=>$('#help-dialog').close()));
  const skillDialog=$('#skill-dialog'),commandDialog=$('#command-dialog'),commandDetailDialog=$('#command-detail-dialog');
  $$('.close-skill-dialog').forEach(b=>b.addEventListener('click',()=>skillDialog.close()));
  $$('.close-command-dialog').forEach(b=>b.addEventListener('click',()=>commandDialog.close()));
  $$('.close-command-detail').forEach(b=>b.addEventListener('click',()=>commandDetailDialog.close()));
  [skillDialog,commandDialog,commandDetailDialog].forEach(d=>d.addEventListener('click',e=>{if(e.target===d)d.close();}));
  $('#new-skill-button').addEventListener('click',()=>{ $('#skill-form').reset();$('#skill-form-error').hidden=true;skillDialog.showModal();setTimeout(()=>$('#skill-name').focus(),25); });
  $('#skill-form').addEventListener('submit',async e=>{
    e.preventDefault();const f=e.currentTarget,err=$('#skill-form-error'),btn=$('#skill-submit');err.hidden=true;btn.disabled=true;btn.textContent='Saving…';
    const body={name:f.elements.name.value.trim(),displayName:f.elements.displayName.value.trim(),description:f.elements.description.value.trim(),executor:f.elements.executor.value};
    try{const result=await api('/api/skills',{method:'POST',body:JSON.stringify(body)});skillDialog.close();toast(`Skill version ${result.version||result.skill?.version||''} saved.`);await loadSkills();}
    catch(error){err.textContent=`Skill could not be saved: ${error.message}`;err.hidden=false;}
    finally{btn.disabled=false;btn.textContent='Create skill version →';}
  });
  function permissionsText(skill){return (skill.permissions||[]).map(p=>({'draft-only':'Draft only','read-own-artifact':'Read own mission artifact','supplied-notes-only':'Supplied source notes only'}[p]||p)).map(escapeHTML);}
  async function loadSkills(){
    const host=$('#skill-list'),history=$('#command-run-list');if(!host)return;
    host.innerHTML='<div class="loading-row"><span class="spinner"></span>Loading skills…</div>';
    try{const data=await api('/api/skills');skillState.skills=Array.isArray(data.skills)?data.skills:[];renderSkills();await loadCommandRuns();}
    catch(error){host.innerHTML=`<div class="empty-state"><div class="empty-symbol">!</div><h3>Skills could not load</h3><p>${escapeHTML(error.message)}</p><button class="button button-secondary" id="retry-skills">Try again</button></div>`;$('#retry-skills').addEventListener('click',loadSkills);if(history)history.innerHTML='';}
  }
  function renderSkills(){
    const host=$('#skill-list');if(!skillState.skills.length){host.innerHTML='<div class="ledger-empty"><b>No skills are available</b>The registry returned no skills.</div>';return;}
    host.innerHTML=skillState.skills.map(s=>`<article class="skill-card"><div class="skill-card-top"><div><h3 class="skill-name">${escapeHTML(s.displayName||s.name)}</h3><code class="skill-id">${escapeHTML(s.name)} · v${escapeHTML(s.version)}</code></div><span class="status-badge ${s.builtin?'verified':''}">${s.builtin?'Built in':'Owner skill'}</span></div><p>${escapeHTML(s.description||'No description recorded.')}</p><div class="skill-permissions">${permissionsText(s).map(p=>`<span class="permission-chip">${p}</span>`).join('')}</div><div class="skill-actions"><button class="button button-primary execute-skill" type="button" data-id="${escapeHTML(s.id)}">Run command →</button><button class="button button-secondary skill-history" type="button" data-id="${escapeHTML(s.id)}">Version &amp; run history</button></div></article>`).join('');
    $$('.execute-skill').forEach(b=>b.addEventListener('click',()=>openCommandForm(b.dataset.id)));
    $$('.skill-history').forEach(b=>b.addEventListener('click',()=>showSkillHistory(b.dataset.id)));
  }
  async function loadCommandRuns(){
    const host=$('#command-run-list');if(!host)return;host.innerHTML='<div class="loading-row"><span class="spinner"></span>Loading command history…</div>';
    try{const data=await api('/api/command-runs');skillState.commandRuns=Array.isArray(data.commandRuns)?data.commandRuns:[];renderCommandRuns();}
    catch(error){host.innerHTML=`<div class="ledger-empty"><b>Command history unavailable</b>${escapeHTML(error.message)}</div>`;}
  }
  function renderCommandRuns(){
    const host=$('#command-run-list');if(!skillState.commandRuns.length){host.innerHTML='<div class="ledger-empty"><b>No command runs yet</b>Run an available skill to create a saved command receipt.</div>';return;}
    host.innerHTML=skillState.commandRuns.slice(0,30).map(r=>`<div class="run-table-row"><div><b>${escapeHTML(r.skillName||skillNames[r.executor]||'Skill command')}</b><small>${escapeHTML(r.skillId||r.executor||'')}</small></div><div><span class="status-badge ${r.status==='verified'?'verified':'failed'}">${escapeHTML(r.status==='verified'?'Verified':'Failed')}</span></div><div><small>${dateTime(r.createdAt)} · ${escapeHTML(r.stepsUsed??'—')} / ${escapeHTML(r.maxSteps??'—')} steps</small></div><button class="small-action command-receipt" type="button" data-id="${escapeHTML(r.id)}">Open receipt</button></div>`).join('');
    $$('.command-receipt').forEach(b=>b.addEventListener('click',()=>openCommandReceipt(b.dataset.id)));
  }
  async function showSkillHistory(id){
    $('#command-detail-title').textContent='Skill history';$('#command-detail-content').innerHTML='<div class="loading-row"><span class="spinner"></span>Loading versions and runs…</div>';if(!commandDetailDialog.open)commandDetailDialog.showModal();
    try{const d=await api(`/api/skills/${encodeURIComponent(id)}`);const s=d.skill;const versions=d.versions||[],runs=d.commandRuns||[];$('#command-detail-title').textContent=`${s.displayName||s.name} history`;
      $('#command-detail-content').innerHTML=`<p class="detail-goal">${escapeHTML(s.description||'')}</p><section class="detail-section"><h3>Saved versions</h3>${versions.length?versions.map(v=>`<div class="evidence-card"><span class="evidence-check">v${escapeHTML(v.version)}</span><div><b>${escapeHTML(v.displayName||v.name)}</b><p>${escapeHTML(v.description||'')} · ${dateTime(v.createdAt)}</p></div></div>`).join(''):'<p>No prior version records.</p>'}</section><section class="detail-section"><h3>Commands on this skill</h3>${runs.length?runs.map(r=>`<div class="evidence-card"><span class="evidence-check ${r.status==='verified'?'':'fail'}">${r.status==='verified'?'✓':'!'}</span><div><b>${escapeHTML(r.status)} · ${dateTime(r.createdAt)}</b><p>${escapeHTML(r.verdict||r.error||r.scope||'No run detail')}</p><button class="small-action command-receipt" data-id="${escapeHTML(r.id)}" type="button">Open receipt</button></div></div>`).join(''):'<p>No commands recorded for this skill.</p>'}</section>`;
      $$('.command-receipt',$('#command-detail-content')).forEach(b=>b.addEventListener('click',()=>openCommandReceipt(b.dataset.id)));
    }catch(error){$('#command-detail-content').innerHTML=`<div class="ledger-empty"><b>History unavailable</b>${escapeHTML(error.message)}</div>`;}
  }
  async function openCommandForm(id){
    let skill=skillState.skills.find(s=>String(s.id)===String(id));if(!skill)return;
    try{await loadMissions({quiet:true});}catch{}
    $('#command-dialog-title').textContent=`Run ${skill.displayName||skill.name}`;
    const executor=skill.executor;let fields='',hasRunOptions=false;
    if(executor==='fa-intake')fields='<div class="form-grid"><div class="span-2"><label for="cmd-title">Brief title</label><input id="cmd-title" required maxlength="120" placeholder="Outcome name"></div><div class="span-2"><label for="cmd-goal">Goal</label><textarea id="cmd-goal" required rows="3" maxlength="8000" placeholder="Describe the result to organize into a brief."></textarea></div><div class="span-2"><label for="cmd-criteria">Acceptance criteria <span class="optional">Optional · one per line</span></label><textarea id="cmd-criteria" rows="3" placeholder="A checkable condition"></textarea></div></div>';
    else if(executor==='fa-verify'){
      const options=[];for(const m of state.missions){try{const d=await api(`/api/missions/${encodeURIComponent(m.id)}/runs`);for(const r of (d.runs||[]))options.push({id:r.id,title:m.title,status:r.status});}catch{}}
      hasRunOptions=options.length>0;fields=hasRunOptions?`<label for="cmd-run">Mission run to inspect</label><select id="cmd-run" required>${options.map(o=>`<option value="${escapeHTML(o.id)}">${escapeHTML(o.title)} · ${escapeHTML(humanStatus(o.status))} · ${escapeHTML(o.id.slice(0,8))}</option>`).join('')}</select><p class="dialog-intro">Verification checks the saved brief artifact and recorded evidence for the selected run. It does not execute or verify the mission goal.</p>`:'<div class="ledger-empty"><b>No mission runs found</b>Create and start a mission run first. This command verifies a run in your own workspace.</div>';
    } else if(executor==='fa-research')fields='<div class="form-grid"><div class="span-2"><label for="cmd-question">Research question</label><textarea id="cmd-question" required rows="2" maxlength="2000" placeholder="What question should these supplied notes help answer?"></textarea></div><div class="span-2"><div class="command-source-head"><label>Sources you provide</label><button class="small-action" id="add-command-source" type="button">＋ Add source</button></div><div id="command-sources"><div class="command-source-row"><label>HTTPS or HTTP URL</label><input class="source-url" type="url" required placeholder="https://example.org/report"><label>What should be recorded?</label><textarea class="source-note" required maxlength="2000" rows="2" placeholder="Your note about this source"></textarea></div></div><small class="meta-caption">URLs are stored as notes and are not fetched or independently checked.</small></div></div>';
    const suggested=executor==='fa-intake'?3:executor==='fa-verify'?2:3;
    $('#command-form-content').innerHTML=fields?`<form id="command-form" class="command-form"><div class="dialog-intro">${escapeHTML(skill.description||'Run this bounded workflow.')}<br>Execution scope is fixed by the skill.</div>${fields}<div class="scope-row"><div><label for="cmd-budget">Step budget</label><small>Actual result and any limit failure are saved.</small></div><select id="cmd-budget"><option value="1">1 step</option><option value="2">2 steps</option><option value="3" selected>3 steps</option><option value="5">5 steps</option><option value="10">10 steps</option><option value="20">20 steps</option></select></div><div class="approval-note"><span aria-hidden="true">◎</span><span><b>Explicit command run</b><small>No external action, tool access, or permission expansion.</small></span></div><div id="command-error" class="dialog-error" role="alert" hidden></div><div class="dialog-actions"><button class="button button-quiet close-command-dialog" type="button">Cancel</button><button class="button button-primary" type="submit" ${executor==='fa-verify'&&!hasRunOptions?'disabled':''}>Run command →</button></div></form>`:'<div class="ledger-empty"><b>Run unavailable</b>This skill executor is not supported.</div>';
    $$('.close-command-dialog').forEach(b=>b.addEventListener('click',()=>commandDialog.close()));
    $('#add-command-source')?.addEventListener('click',()=>{const wrap=$('#command-sources');if(wrap.children.length>=8){toast('A research command supports up to eight source notes.');return;}const row=document.createElement('div');row.className='command-source-row';row.innerHTML='<div class="command-source-head"><label>Source note</label><button class="remove-source" type="button">Remove</button></div><label>HTTPS or HTTP URL</label><input class="source-url" type="url" required placeholder="https://example.org/report"><label>What should be recorded?</label><textarea class="source-note" required maxlength="2000" rows="2" placeholder="Your note about this source"></textarea>';row.querySelector('.remove-source').addEventListener('click',()=>{row.remove();$('#cmd-budget')?.dispatchEvent(new Event('source-count-change'));});wrap.appendChild(row);row.querySelector('.source-url').focus();});
    const commandBudget=$('#cmd-budget');
    if(commandBudget&&executor==='fa-research'){
      const estimate=()=>{if(commandBudget.dataset.userChoice==='true')return;const need=$$('#command-sources .command-source-row').length+2;const choice=[1,2,3,5,10,20].find(n=>n>=need)||20;commandBudget.value=String(choice);};
      commandBudget.addEventListener('change',()=>commandBudget.dataset.userChoice='true');estimate();
      commandBudget.addEventListener('source-count-change',estimate);
      $('#add-command-source')?.addEventListener('click',estimate);
      $$('#command-sources .remove-source').forEach(button=>button.addEventListener('click',()=>setTimeout(estimate,0)));
    }
    $('#command-form')?.addEventListener('submit',e=>executeCommand(e,skill));commandDialog.showModal();
  }
  async function executeCommand(e,skill){
    e.preventDefault();const form=e.currentTarget,btn=$('button[type="submit"]',form),err=$('#command-error');err.hidden=true;btn.disabled=true;btn.textContent='Running…';let input={};
    if(skill.executor==='fa-intake'){input={title:$('#cmd-title').value.trim(),goal:$('#cmd-goal').value.trim(),acceptanceCriteria:$('#cmd-criteria').value.split('\n').map(x=>x.trim()).filter(Boolean)};if(!input.acceptanceCriteria.length)delete input.acceptanceCriteria;}
    else if(skill.executor==='fa-verify')input={runId:$('#cmd-run').value};
    else if(skill.executor==='fa-research'){const rows=$$('.command-source-row');input={question:$('#cmd-question').value.trim(),sources:rows.map(r=>({url:$('.source-url',r).value.trim(),note:$('.source-note',r).value.trim()}))};}
    try{const result=await api(`/api/skills/${encodeURIComponent(skill.id)}/execute`,{method:'POST',body:JSON.stringify({input,maxSteps:Number($('#cmd-budget').value)})});commandDialog.close();await loadCommandRuns();toast(`Command saved with status: ${result.commandRun?.status||'recorded'}.`);await openCommandReceipt(result.commandRun.id);if(!$('#sources-view').hidden)await loadLedger();}
    catch(error){err.textContent=`Command did not run: ${error.message}`;err.hidden=false;btn.disabled=false;btn.textContent='Run command →';}
  }
  function safeHttpUrl(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)?u.href:null;}catch{return null;}}
  async function openCommandReceipt(id){
    $('#command-detail-title').textContent='Command result';$('#command-detail-content').innerHTML='<div class="loading-row"><span class="spinner"></span>Loading saved receipt…</div>';if(!commandDetailDialog.open)commandDetailDialog.showModal();
    try{const d=await api(`/api/command-runs/${encodeURIComponent(id)}`);renderCommandReceipt(d);}
    catch(error){$('#command-detail-content').innerHTML=`<div class="ledger-empty"><b>Receipt unavailable</b>${escapeHTML(error.message)}</div>`;}
  }
  function renderCommandReceipt(d){
    const r=d.commandRun||{},events=d.events||[],evidence=d.evidence||[],sources=d.sources||[],artifact=d.artifact||null;
    $('#command-detail-title').textContent=`${r.skillName||'Skill command'} · ${r.status||'result'}`;
    let out=`<div class="verdict-line"><b>Result:</b> ${escapeHTML(r.status||'unknown')} · ${escapeHTML(r.scope||'Bounded command')} · ${escapeHTML(r.approvalState||'')}<br>${escapeHTML(r.verdict||r.error||'No verdict recorded')}<br>${escapeHTML(r.stepsUsed??'—')} / ${escapeHTML(r.maxSteps??'—')} steps · ${dateTime(r.createdAt)}</div>`;
    if(sources.length)out+=`<section class="detail-section"><h3>Supplied source notes</h3><p>These URLs were recorded as user-supplied notes. They were not fetched or independently validated.</p>${sources.map(s=>`<div class="source-entry"><div class="source-entry-head">${safeHttpUrl(s.url)?`<a href="${escapeHTML(safeHttpUrl(s.url))}" target="_blank" rel="noopener noreferrer">${escapeHTML(s.url)}</a>`:`<span>${escapeHTML(s.url)}</span>`}</div><p>${escapeHTML(s.note)}</p></div>`).join('')}</section>`;
    out+=`<section class="detail-section"><h3>Activity</h3>${events.length?`<div class="event-list">${events.map(ev=>`<div class="event-item"><i class="event-bullet"></i><span>${escapeHTML(eventText(ev))}</span><time>${dateTime(ev.createdAt)}</time></div>`).join('')}</div>`:'<p>No events were recorded.</p>'}</section>`;
    out+=`<section class="detail-section"><h3>Evidence</h3>${evidence.length?evidence.map(ev=>`<div class="evidence-card"><span class="evidence-check ${ev.passed?'':'fail'}">${ev.passed?'✓':'!'}</span><div><b>${escapeHTML(ev.check)}</b><p>${escapeHTML(ev.detail)}</p></div></div>`).join(''):'<p>No evidence was recorded for this command.</p>'}</section>`;
    out+=`<section class="detail-section"><h3>Artifact</h3>${artifact?.content?`<p class="artifact-meta">${escapeHTML(artifact.filename||'Artifact')} · ${escapeHTML(artifact.mediaType||'text')} ${artifact.sha256?`· SHA-256 ${escapeHTML(artifact.sha256)}`:''}</p><pre class="artifact-box">${escapeHTML(artifact.content)}</pre>`:'<p>No artifact was produced.</p>'}</section>`;
    $('#command-detail-content').innerHTML=out;
  }
  $('#refresh-skills').addEventListener('click',loadSkills);
  $('#refresh-sources').addEventListener('click',loadLedger);
  async function loadLedger(){
    const sourceHost=$('#source-ledger'),evidenceHost=$('#evidence-ledger');sourceHost.innerHTML='<div class="loading-row"><span class="spinner"></span>Loading source ledger…</div>';evidenceHost.innerHTML='<div class="loading-row"><span class="spinner"></span>Loading evidence…</div>';
    try{
      const [commandResult,missionResult]=await Promise.all([api('/api/command-runs'),api('/api/missions')]);const commandRuns=commandResult.commandRuns||[],missions=missionResult.missions||[];
      let detailFailures=0,historyFailures=0;
      const commandDetails=await Promise.all(commandRuns.map(async r=>{try{return await api(`/api/command-runs/${encodeURIComponent(r.id)}`)}catch{detailFailures++;return null}}));
      const sourceRows=[];const evidenceRows=[];
      commandDetails.filter(Boolean).forEach(d=>{const r=d.commandRun||{};(d.sources||[]).forEach(s=>sourceRows.push({source:s,run:r}));(d.evidence||[]).forEach(ev=>evidenceRows.push({evidence:ev,run:r,kind:'command'}));});
      const missionRuns=[];for(const mission of missions){try{const data=await api(`/api/missions/${encodeURIComponent(mission.id)}/runs`);for(const run of (data.runs||[]))missionRuns.push({run,mission});}catch{historyFailures++;}}
      const terminalRuns=missionRuns.filter(x=>['verified','failed','cancelled'].includes(x.run.status));
      const missionDetails=await Promise.all(terminalRuns.map(async x=>{try{return {...x,detail:await api(`/api/runs/${encodeURIComponent(x.run.id)}`)}}catch{detailFailures++;return {...x,detail:null}}}));
      missionDetails.filter(x=>x.detail).forEach(x=>(x.detail.evidence||[]).forEach(ev=>evidenceRows.push({evidence:ev,run:x.run,mission:x.mission,kind:'mission'})));
      sourceRows.sort((a,b)=>new Date(b.run.createdAt)-new Date(a.run.createdAt));evidenceRows.sort((a,b)=>new Date(b.evidence.createdAt||b.run.createdAt)-new Date(a.evidence.createdAt||a.run.createdAt));
      sourceHost.innerHTML=sourceRows.length?sourceRows.map(({source:s,run:r})=>{const href=safeHttpUrl(s.url);return `<article class="source-entry"><div class="source-entry-head">${href?`<a href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">${escapeHTML(s.url)}</a>`:`<span>${escapeHTML(s.url)}</span>`}<span class="status-badge neutral">Supplied note</span></div><p>${escapeHTML(s.note)}</p><div class="source-meta"><span>${escapeHTML(r.skillName||'Research command')}</span><span>${dateTime(r.createdAt)}</span><span>Not fetched or independently checked</span><button class="small-action command-receipt" type="button" data-id="${escapeHTML(r.id)}">Open receipt</button></div></article>`}).join(''):'<div class="ledger-empty"><b>No research source notes recorded</b>Run the supplied source notes command to add URLs and notes to this ledger.</div>';
      evidenceHost.innerHTML=evidenceRows.length?evidenceRows.map(({evidence:ev,run,mission,kind})=>`<article class="evidence-entry"><div class="source-entry-head"><b>${escapeHTML(ev.check||'Evidence check')}</b><span class="status-badge ${ev.passed?'verified':'failed'}">${ev.passed?'Passed':'Failed'}</span></div><p>${escapeHTML(ev.detail||'')}</p><div class="source-meta"><span>${kind==='mission'?'Mission brief':'Skill command'} · ${escapeHTML(mission?.title||run.skillName||run.executor||'Run')}</span><span>${dateTime(ev.createdAt||run.createdAt)}</span>${kind==='mission'?`<button class="small-action mission-receipt" type="button" data-id="${escapeHTML(run.missionId)}">Open mission</button>`:`<button class="small-action command-receipt" type="button" data-id="${escapeHTML(run.id)}">Open command receipt</button>`}</div></article>`).join(''):'<div class="ledger-empty"><b>No evidence records available</b>Verification checks will appear here after a command or mission brief run records them.</div>';
      $$('.command-receipt',sourceHost).forEach(b=>b.addEventListener('click',()=>openCommandReceipt(b.dataset.id)));
      $$('.command-receipt',evidenceHost).forEach(b=>b.addEventListener('click',()=>openCommandReceipt(b.dataset.id)));
      $$('.mission-receipt',evidenceHost).forEach(b=>b.addEventListener('click',()=>openDetail(b.dataset.id)));
      if(missionRuns.some(x=>activeStatuses.has(x.run.status)))evidenceHost.insertAdjacentHTML('afterbegin','<div class="verdict-line">Active mission runs are omitted from this ledger until checks are recorded. “Not yet checked” is not a pass.</div>');
      if(detailFailures||historyFailures){const warning=`Some records could not be loaded (${detailFailures} detail${detailFailures===1?'':'s'}, ${historyFailures} mission histor${historyFailures===1?'y':'ies'}). The ledgers may be incomplete.`;sourceHost.insertAdjacentHTML('afterbegin',`<div class="verdict-line" role="status">${escapeHTML(warning)}</div>`);evidenceHost.insertAdjacentHTML('afterbegin',`<div class="verdict-line" role="status">${escapeHTML(warning)}</div>`);}
    }catch(error){sourceHost.innerHTML=`<div class="ledger-empty"><b>Source ledger unavailable</b>${escapeHTML(error.message)}</div>`;evidenceHost.innerHTML=`<div class="ledger-empty"><b>Evidence ledger unavailable</b>${escapeHTML(error.message)}</div>`;}
  }
  const operationsState={diagnostics:[],retries:[],summary:null,retryTarget:null};
  async function loadOperations(){
    const healthHost=$('#ops-health'),summaryHost=$('#operations-summary'),diagnosticsHost=$('#operations-diagnostics'),retryHost=$('#operations-retries');
    healthHost.innerHTML='<div class="loading-row"><span class="spinner"></span>Checking service health…</div>';summaryHost.innerHTML='<div class="loading-row"><span class="spinner"></span>Loading operations…</div>';diagnosticsHost.innerHTML='<div class="loading-row"><span class="spinner"></span>Loading failures…</div>';retryHost.innerHTML='<div class="loading-row"><span class="spinner"></span>Loading retry history…</div>';
    const [healthResult,opsResult]=await Promise.allSettled([api('/api/health'),api('/api/operations')]);
    if(healthResult.status==='fulfilled'){
      const h=healthResult.value,healthy=h.status==='ok'||h.status==='healthy';setConnection(healthy,healthy?'Connected · private workspace':'Service status needs review');
      healthHost.innerHTML=`<div class="ops-health-head"><span class="status-badge ${healthy?'verified':'failed'}">${escapeHTML(healthy?'Service reachable':h.status||'Status unavailable')}</span><span class="ops-health-mode">${escapeHTML(h.mode||'Mode not reported')}</span></div><div class="ops-health-copy"><b>Provider connection</b><span>${h.providerConnected===true?'Connected':h.providerConnected===false?'Not connected':'Not reported'}</span></div><p>Health describes the API and provider connection reported now. It does not certify mission outcomes.</p>`;
    }else{setConnection(false,'API unavailable');healthHost.innerHTML=`<div class="ops-health-head"><span class="status-badge failed">Health unavailable</span></div><p>${escapeHTML(healthResult.reason?.message||'The health endpoint could not be reached.')}</p>`;}
    if(opsResult.status==='rejected'){
      summaryHost.innerHTML=`<div class="ledger-empty"><b>Operations data unavailable</b>${escapeHTML(opsResult.reason?.message||'Request failed.')}</div>`;diagnosticsHost.innerHTML='';retryHost.innerHTML='';return;
    }
    const data=opsResult.value;operationsState.summary=data.summary||{};operationsState.diagnostics=Array.isArray(data.diagnostics)?data.diagnostics:[];operationsState.retries=Array.isArray(data.retries)?data.retries:[];
    $('#diagnostic-limit').textContent=data.diagnosticLimit?`Showing up to ${data.diagnosticLimit} recent diagnostics`:'';
    const s=operationsState.summary;
    summaryHost.innerHTML=`<div class="ops-summary-grid"><div class="ops-metric"><small>Missions</small><b>${escapeHTML(s.missions??'—')}</b></div><div class="ops-metric"><small>Mission runs</small><b>${escapeHTML(s.runs??'—')}</b></div><div class="ops-metric"><small>Failed runs</small><b>${escapeHTML(s.failedRuns??'—')}</b></div><div class="ops-metric"><small>Command runs</small><b>${escapeHTML(s.commandRuns??'—')}</b></div></div>`;
    diagnosticsHost.innerHTML=operationsState.diagnostics.length?operationsState.diagnostics.map(d=>{const prior=operationsState.retries.find(r=>String(r.originalRunId)===String(d.runId));return `<article class="ops-diagnostic"><div class="ops-diagnostic-top"><div><b>Run ${escapeHTML(d.runId)}</b><small>${escapeHTML(d.status||'status not reported')}</small></div><span class="status-badge failed">Failed</span></div><p class="ops-error"><b>Recorded error</b><br>${escapeHTML(d.error||'No error detail was recorded.')}</p>${d.recommendation?`<p class="ops-recommendation"><b>Suggested next step</b><br>${escapeHTML(d.recommendation)}</p>`:''}<div class="ops-diagnostic-scope">${escapeHTML(d.scope||'Scope not reported')}${d.runbook?` · Runbook ${escapeHTML(d.runbook)}`:''}${d.maxActions?` · Maximum ${escapeHTML(d.maxActions)} action${d.maxActions===1?'':'s'}`:''}</div><div class="ops-diagnostic-actions">${prior?`<span class="status-badge neutral">Retry already recorded</span><span class="meta-caption">New run ${escapeHTML(prior.retryRunId||'not reported')}</span>`:d.retryEligible&&d.retryRequiresConfirmation?`<button class="button button-primary request-retry" data-run="${escapeHTML(d.runId)}" type="button">Review retry →</button>`:`<span class="status-badge neutral">${d.retryEligible?'Retry confirmation unavailable':'Retry not eligible'}</span>`}<span class="meta-caption">Original evidence is retained</span></div></article>`}).join(''):(Number(s.failedRuns)>0?`<div class="ledger-empty"><b>Failure count exceeds available details</b>The summary reports ${escapeHTML(s.failedRuns)} failed runs, but the API returned no diagnostics. Refresh or inspect the mission records.</div>`:'<div class="ledger-empty"><b>No failed runs reported</b>The operations API returned no diagnostics requiring recovery.</div>');
    retryHost.innerHTML=operationsState.retries.length?operationsState.retries.map(r=>`<article class="evidence-entry"><div class="source-entry-head"><b>Owner-confirmed retry</b><span class="status-badge ${r.retryRunId?'active':'neutral'}">${r.retryRunId?'New run created':'Record only'}</span></div><div class="source-meta"><span>Original ${escapeHTML(r.originalRunId||'not reported')}</span><span>Retry ${escapeHTML(r.retryRunId||'not created')}</span><span>${dateTime(r.createdAt)}</span><span>${escapeHTML(r.approvalState||'approval state not reported')}</span>${r.maxSteps?`<span>${escapeHTML(r.maxSteps)} steps</span>`:''}</div>${r.scope?`<p>${escapeHTML(r.scope)}</p>`:''}</article>`).join(''):'<div class="ledger-empty"><b>No retry actions recorded</b>Retries appear here after an owner confirms a retry for an eligible failed brief run.</div>';
    $$('.request-retry',diagnosticsHost).forEach(b=>b.addEventListener('click',()=>reviewRetry(b.dataset.run)));
  }
  function coverageLabel(value){return ({integrated:'MCP endpoint declared · host not verified','configured-pending-deployment':'Configured · pending deployment',unsupported:'Unsupported by current service'}[value]||'Not reported');}
  function coverageBadgeClass(value){return value==='configured-pending-deployment'?'active':'neutral';}
  function schemaSummary(schema){
    if(!schema||typeof schema!=='object')return 'Input schema not reported';
    const properties=schema.properties&&typeof schema.properties==='object'?Object.entries(schema.properties):[];
    if(!properties.length)return schema.type==='object'?'No named inputs':'Input schema recorded';
    const required=Array.isArray(schema.required)?schema.required:[];
    return properties.map(([name,detail])=>`${name}${required.includes(name)?' (required)':''}${detail?.type?`: ${detail.type}`:''}`).join(' · ');
  }
  function integrationLimitations(integration){
    return Array.isArray(integration?.limitations)?integration.limitations.filter(x=>typeof x==='string'&&x.trim()):[];
  }
  async function loadIntegrations(){
    const toolsHost=$('#mcp-tool-list'),policyHost=$('#integration-policy'),badge=$('#mcp-connection-badge');
    badge.className='status-badge neutral';badge.textContent='Checking inventory';toolsHost.innerHTML='<div class="loading-row"><span class="spinner"></span>Checking declared MCP capabilities…</div>';policyHost.innerHTML='<div class="loading-row"><span class="spinner"></span>Loading trust and policy details…</div>';
    $('#cooperative-host-status').textContent='Checking';$('#closed-host-status').textContent='Checking';
    try{
      const response=await api('/api/integrations');const integrations=Array.isArray(response.integrations)?response.integrations:[];const mcp=integrations.find(x=>x.id==='sites-mcp')||integrations.find(x=>x.transport==='Site MCP');const others=integrations.find(x=>x.id==='other-hosts')||integrations.find(x=>x.coverage==='unsupported');
      if(!mcp){badge.className='status-badge neutral';badge.textContent='MCP status not reported';toolsHost.innerHTML='<div class="ledger-empty"><b>No MCP integration record was returned</b>This view cannot infer whether a plugin is installed or tools are available.</div>';}else{
        badge.className=`status-badge ${coverageBadgeClass(mcp.coverage)}`;badge.textContent=coverageLabel(mcp.coverage);
        const toolList=Array.isArray(mcp.tools)?mcp.tools:[];
        toolsHost.innerHTML=toolList.length?toolList.map(tool=>`<article class="mcp-tool-card"><div class="mcp-tool-title"><b>${escapeHTML(tool.name||'Unnamed tool')}</b><span class="status-badge neutral">Declared</span></div><p>${escapeHTML(tool.description||'No description reported.')}</p><div class="mcp-tool-inputs"><b>Inputs</b><span>${escapeHTML(schemaSummary(tool.inputSchema))}</span></div></article>`).join(''):'<div class="ledger-empty"><b>No tools listed by the MCP manifest</b>The integration record returned no tool declarations.</div>';
      }
      const coverage=mcp?coverageLabel(mcp.coverage):'Status not reported';
      $('#mcp-updated-at').textContent=`${mcp?.transport||'Transport not reported'}${mcp?.endpoint?` · endpoint ${mcp.endpoint}`:''}${mcp?.protocolVersion?` · protocol ${mcp.protocolVersion}`:''} · ${coverage}. Plugin installation and host-side tool availability are not verified by this API.`;
      const trustItems=integrations.map(i=>`<article class="policy-card"><div class="policy-card-top"><b>${escapeHTML(i.name||i.id||'Integration')}</b><span class="status-badge ${coverageBadgeClass(i.coverage)}">${escapeHTML(coverageLabel(i.coverage))}</span></div><div class="policy-facts"><div><small>Trust mode</small><b>${escapeHTML(i.trustMode==='read-only'?'Read-only':i.trustMode==='unavailable'?'Unavailable':i.trustMode||'Not reported')}</b></div><div><small>Identity boundary</small><b>${escapeHTML(i.identity||'Not reported')}</b></div></div>${integrationLimitations(i).length?`<ul class="limitation-list">${integrationLimitations(i).map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</ul>`:'<p class="coverage-detail">No limitations were returned by the inventory endpoint.</p>'}</article>`).join('');
      policyHost.innerHTML=trustItems||'<div class="ledger-empty"><b>No policy records reported</b>The integrations API returned no trust-mode details.</div>';
      const otherCoverage=others?.coverage||'not-reported';const otherLabel=coverageLabel(otherCoverage);$('#cooperative-host-status').textContent=otherCoverage==='unsupported'?'Unsupported':'Not configured';$('#closed-host-status').textContent=otherCoverage==='unsupported'?'Unsupported':'Not configured';
      const otherLimitations=integrationLimitations(others);const otherDetail=others?`${otherLabel}${otherLimitations.length?`: ${otherLimitations.join(' ')}`:''}`:'No other-host integration record returned.';
      $('#cooperative-host-detail').textContent=otherDetail;$('#closed-host-detail').textContent=otherDetail;
    }catch(error){badge.className='status-badge neutral';badge.textContent='Status unknown';toolsHost.innerHTML=`<div class="ledger-empty"><b>MCP inventory unavailable</b>${escapeHTML(error.message)}. Plugin installation and tool availability are unknown.</div>`;$('#mcp-updated-at').textContent='No live capability status was returned.';policyHost.innerHTML=`<div class="ledger-empty"><b>Trust and policy details unavailable</b>${escapeHTML(error.message)}.</div>`;$('#cooperative-host-status').textContent='Status unknown';$('#closed-host-status').textContent='Status unknown';$('#cooperative-host-detail').textContent='Coverage could not be checked.';$('#closed-host-detail').textContent='Coverage could not be checked.';}
  }
  $('#refresh-integrations').addEventListener('click',loadIntegrations);
  async function reviewRetry(runId){
    const diagnostic=operationsState.diagnostics.find(d=>String(d.runId)===String(runId));if(!diagnostic||!diagnostic.retryEligible||!diagnostic.retryRequiresConfirmation){toast('This run is not currently eligible for a confirmed retry.');return;}
    operationsState.retryTarget=diagnostic;$('#retry-error').hidden=true;$('#retry-budget').value='5';$('#retry-description').textContent=`The failed run ${diagnostic.runId} reported: ${diagnostic.error||'no error detail'}. ${diagnostic.recommendation||'Review the run and its evidence before deciding.'}`;$('#retry-dialog').showModal();
  }
  $$('.close-retry').forEach(b=>b.addEventListener('click',()=>$('#retry-dialog').close()));$('#retry-dialog').addEventListener('click',e=>{if(e.target===$('#retry-dialog'))$('#retry-dialog').close();});
  $('#retry-form').addEventListener('submit',async e=>{
    e.preventDefault();const target=operationsState.retryTarget;if(!target)return;const button=$('#retry-confirm'),error=$('#retry-error');button.disabled=true;button.textContent='Requesting retry…';error.hidden=true;
    try{const result=await api(`/api/runs/${encodeURIComponent(target.runId)}/retry`,{method:'POST',body:JSON.stringify({confirmed:true,maxSteps:Number($('#retry-budget').value)})});$('#retry-dialog').close();const newRun=result.run||{};toast(`Retry recorded. New run status: ${newRun.status||'created'}.`);operationsState.retryTarget=null;await Promise.all([loadOperations(),loadMissions({quiet:true})]);if(newRun.status&&activeStatuses.has(newRun.status))armPolling();}
    catch(err){error.textContent=`Retry was not started: ${err.message}`;error.hidden=false;}
    finally{button.disabled=false;button.textContent='Confirm retry →';}
  });
  $('#refresh-operations').addEventListener('click',loadOperations);
  $('#export-data').addEventListener('click',async e=>{
    const button=e.currentTarget;button.disabled=true;button.textContent='Preparing export…';
    try{const data=await api('/api/export');const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`flex-alchemy-export-${new Date().toISOString().slice(0,10)}.json`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Owner-scoped JSON export downloaded.');}
    catch(error){toast(`Export could not be prepared: ${error.message}`);}
    finally{button.disabled=false;button.textContent='Export my data ↓';}
  });
  $('#refresh-missions').addEventListener('click',()=>loadMissions());
  function toggleTheme(){const light=document.documentElement.dataset.theme!=='light';document.documentElement.dataset.theme=light?'light':'dark';$('#theme-label').textContent=light?'Light':'Dark';try{localStorage.setItem('fa-theme',light?'light':'dark')}catch{}}
  $('#theme-toggle').addEventListener('click',toggleTheme);$('#theme-toggle-top').addEventListener('click',toggleTheme);
  try {const theme=localStorage.getItem('fa-theme');if(theme==='light'){document.documentElement.dataset.theme='light';$('#theme-label').textContent='Light';}}catch{}
  const now=new Date();$('#today-label').textContent=now.toLocaleDateString([], {weekday:'short',month:'short',day:'numeric'});
  health();loadMissions();setInterval(health,30000);
})();
