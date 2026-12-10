const timestamp=()=>new Date().toISOString();
const uuid=()=>crypto.randomUUID();
class HttpError extends Error {constructor(status,message){super(message);this.status=status;}}
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
async function sha256(content){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content)))].map(n=>n.toString(16).padStart(2,'0')).join('');}
export async function verify(mission,artifact){
 const lines=artifact.content.split('\n');
 return [
  {check:'Title preserved',passed:lines.includes(`# ${mission.title}`),detail:'Exact mission title is present.'},
  {check:'Goal preserved',passed:lines.includes(mission.goal),detail:'Exact goal text is present; the goal itself was not executed.'},
  {check:'Acceptance criteria preserved',passed:mission.acceptanceCriteria.every(c=>lines.includes(`- [ ] ${c}`)),detail:'Checks inclusion only, not completion of the requested work.'},
  {check:'Artifact integrity',passed:await sha256(artifact.content)===artifact.sha256,detail:'SHA-256 recomputed from artifact bytes.'}
 ];
}
export function validateMission(input){
 const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!v.includes('\u0000');
 const {title,goal,maxSteps=5,acceptanceCriteria=['Preserve the requested goal','Produce a reviewable mission brief']}=input??{};
 if(!text(title,120)||!text(goal,8000)||!Number.isInteger(maxSteps)||maxSteps<1||maxSteps>20||!Array.isArray(acceptanceCriteria)||acceptanceCriteria.length<1||acceptanceCriteria.length>12||!acceptanceCriteria.every(c=>text(c,500)))throw new HttpError(400,'Invalid mission: provide a title, goal, 1–12 criteria and step budget from 1 to 20.');
 return {id:uuid(),title:title.trim(),goal:goal.trim(),acceptanceCriteria:acceptanceCriteria.map(c=>c.trim()),maxSteps,status:'requested',createdAt:timestamp()};
}
class Store {
 constructor(db,owner){this.db=db;this.owner=owner;}
 statement(sql,...params){return this.db.prepare(sql).bind(...params);}
 async mission(id){const row=await this.statement('SELECT data FROM missions WHERE id=? AND owner_id=?',id,this.owner).first();if(!row)throw new HttpError(404,'Mission not found');return JSON.parse(row.data);}
 async runRow(id){const row=await this.statement('SELECT data,revision FROM runs WHERE id=? AND owner_id=?',id,this.owner).first();if(!row)throw new HttpError(404,'Run not found');return {...row,run:JSON.parse(row.data)};}
 async transition(row,run,type,payload,artifact=null,checks=[]){
  const revision=uuid();run.updatedAt=timestamp();
  const statements=[this.statement('UPDATE runs SET data=?,revision=? WHERE id=? AND owner_id=? AND revision=?',JSON.stringify(run),revision,run.id,this.owner,row.revision),this.statement('INSERT INTO events(run_id,owner_id,type,payload,created_at) SELECT id,owner_id,?,?,? FROM runs WHERE id=? AND owner_id=? AND revision=?',type,JSON.stringify(payload),timestamp(),run.id,this.owner,revision)];
  if(artifact)statements.push(this.statement('INSERT INTO artifacts(run_id,owner_id,data) SELECT id,owner_id,? FROM runs WHERE id=? AND owner_id=? AND revision=?',JSON.stringify(artifact),run.id,this.owner,revision));
  for(const check of checks)statements.push(this.statement('INSERT INTO evidence(run_id,owner_id,data) SELECT id,owner_id,? FROM runs WHERE id=? AND owner_id=? AND revision=?',JSON.stringify({...check,createdAt:timestamp()}),run.id,this.owner,revision));
  await this.db.batch(statements);
 }
 async advance(id){
  const row=await this.runRow(id);const run={...row.run};if(!['queued','executing','verifying'].includes(run.status))return;
  if(run.stepsUsed>=run.maxSteps){run.status='failed';run.error='Step budget exhausted before verification';await this.transition(row,run,'run.failed',{reason:run.error});return;}
  run.stepsUsed++;const mission=await this.mission(run.missionId);
  if(run.status==='queued'){run.status='executing';await this.transition(row,run,'execution.started',{executor:'deterministic-brief-v1',scope:'Text drafting only; no AI, shell, code or network execution'});return;}
  if(run.status==='executing'){
   const content=`# ${mission.title}\n\n## Goal\n${mission.goal}\n\n## Acceptance criteria\n${mission.acceptanceCriteria.map(c=>`- [ ] ${c}`).join('\n')}\n\n## Execution boundary\nThis deterministic brief is a draft for human review. It does not execute the goal or certify its criteria as completed.\n`;
   const artifact={content,sha256:await sha256(content),mediaType:'text/markdown',filename:'mission-brief.md'};run.status='verifying';await this.transition(row,run,'artifact.created',{sha256:artifact.sha256,bytes:new TextEncoder().encode(content).length},artifact);return;
  }
  const artifact=await this.statement('SELECT data FROM artifacts WHERE run_id=? AND owner_id=?',id,this.owner).first();
  if(!artifact){run.status='failed';run.error='Artifact missing; verification cannot proceed';await this.transition(row,run,'run.failed',{reason:run.error});return;}
  const checks=await verify(mission,JSON.parse(artifact.data));run.verdict=checks.every(c=>c.passed)?'pass':'fail';run.status=run.verdict==='pass'?'verified':'failed';if(run.status==='failed')run.error='Brief verification failed';await this.transition(row,run,'verification.completed',{verdict:run.verdict,verifier:'brief-checks-v1',scope:'Brief structure and integrity only; requested goal remains unexecuted'},null,checks);
 }
 async view(id){const {run}=await this.runRow(id);const [events,evidence,artifact]=await Promise.all([this.statement('SELECT * FROM events WHERE run_id=? AND owner_id=? ORDER BY id',id,this.owner).all(),this.statement('SELECT * FROM evidence WHERE run_id=? AND owner_id=? ORDER BY id',id,this.owner).all(),this.statement('SELECT data FROM artifacts WHERE run_id=? AND owner_id=?',id,this.owner).first()]);return {run,events:events.results.map(e=>({id:e.id,runId:e.run_id,type:e.type,payload:JSON.parse(e.payload),createdAt:e.created_at})),evidence:evidence.results.map(e=>({id:e.id,runId:e.run_id,...JSON.parse(e.data)})),artifact:artifact?JSON.parse(artifact.data):null};}
}
const skillDefinitions={
 'fa-intake':{displayName:'Mission intake',description:'Draft a structured brief from supplied mission text. Does not execute the goal.',permission:'draft-only'},
 'fa-verify':{displayName:'Artifact verification',description:'Check the integrity and brief structure of one owned mission artifact.',permission:'read-own-artifact'},
 'fa-research':{displayName:'Source ledger',description:'Organize supplied source URLs and notes. Sources are not fetched or independently verified.',permission:'supplied-notes-only'}
};
const builtinSkill=name=>({id:name,name,displayName:skillDefinitions[name].displayName,description:skillDefinitions[name].description,executor:name,version:1,builtin:true,permissions:[skillDefinitions[name].permission],createdAt:'2026-12-10T00:00:00.000Z'});
const validText=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!v.includes('\u0000');
function knownFields(value,fields){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!fields.includes(key)))throw new HttpError(400,'Unsupported input or permission field');}
async function getSkill(store,id){if(Object.hasOwn(skillDefinitions,id))return builtinSkill(id);const row=await store.statement('SELECT data FROM skill_versions WHERE id=? AND owner_id=?',id,store.owner).first();if(!row)throw new HttpError(404,'Skill not found');return JSON.parse(row.data);}
async function commandHistory(store,skillId=null){const rows=skillId?await store.statement('SELECT data FROM command_runs WHERE owner_id=? AND skill_id=? ORDER BY created_at DESC,rowid DESC',store.owner,skillId).all():await store.statement('SELECT data FROM command_runs WHERE owner_id=? ORDER BY created_at DESC,rowid DESC',store.owner).all();return rows.results.map(r=>JSON.parse(r.data));}
async function commandView(store,id){const row=await store.statement('SELECT * FROM command_runs WHERE id=? AND owner_id=?',id,store.owner).first();if(!row)throw new HttpError(404,'Command run not found');const [events,evidence]=await Promise.all([store.statement('SELECT * FROM command_events WHERE run_id=? AND owner_id=? ORDER BY id',id,store.owner).all(),store.statement('SELECT * FROM command_evidence WHERE run_id=? AND owner_id=? ORDER BY id',id,store.owner).all()]);return {commandRun:JSON.parse(row.data),artifact:row.artifact?JSON.parse(row.artifact):null,sources:JSON.parse(row.sources),events:events.results.map(e=>({id:e.id,runId:id,type:e.type,payload:JSON.parse(e.payload),createdAt:e.created_at})),evidence:evidence.results.map(e=>({id:e.id,runId:id,...JSON.parse(e.data)}))};}
async function executeSkill(store,skill,input){
 knownFields(input,['input','maxSteps']);const maxSteps=input.maxSteps??12;if(!Number.isInteger(maxSteps)||maxSteps<1||maxSteps>20)throw new HttpError(400,'Step budget must be an integer from 1 to 20');
 const values=input.input;let mission=null,target=null,sources=[],requiredSteps;
 if(skill.executor==='fa-intake'){knownFields(values,['title','goal','acceptanceCriteria']);mission=validateMission(values);requiredSteps=3;}
 else if(skill.executor==='fa-verify'){knownFields(values,['runId']);if(!validText(values.runId,100))throw new HttpError(400,'A runId is required');target=await store.view(values.runId);if(!target.artifact)throw new HttpError(409,'Run has no artifact to verify');mission=await store.mission(target.run.missionId);requiredSteps=2;}
 else if(skill.executor==='fa-research'){
  knownFields(values,['question','sources']);if(!validText(values.question,1000)||!Array.isArray(values.sources)||values.sources.length<1||values.sources.length>8)throw new HttpError(400,'Supply a question and 1–8 source notes');
  sources=values.sources.map(source=>{knownFields(source,['url','note']);if(!validText(source.url,2000)||!validText(source.note,1000))throw new HttpError(400,'Each source needs a URL and note');let url;try{url=new URL(source.url);}catch{throw new HttpError(400,'Invalid source URL');}if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw new HttpError(400,'Only HTTP(S) source URLs without credentials are accepted');return {url:url.href,note:source.note.trim()};});requiredSteps=sources.length+2;
 }else throw new HttpError(403,'Executor is not allowlisted');
 const scope=skillDefinitions[skill.executor].description;const commandRun={id:uuid(),skillId:skill.id,skillName:skill.name,skillVersion:skill.version,executor:skill.executor,status:'verified',stepsUsed:Math.min(maxSteps,requiredSteps),maxSteps,verdict:'pass',error:null,approvalState:'not-required',createdAt:timestamp(),updatedAt:timestamp(),scope};let artifact=null,checks=[];
 if(maxSteps<requiredSteps){commandRun.status='failed';commandRun.verdict='fail';commandRun.error='Step budget exhausted before command verification';checks=[{check:'Step budget',passed:false,detail:`Requires ${requiredSteps} bounded steps; allowed ${maxSteps}.`}];}
 else {
  let content,filename;
  if(skill.executor==='fa-intake'){content=`# ${mission.title}\n\n## Goal\n${mission.goal}\n\n## Acceptance criteria\n${mission.acceptanceCriteria.map(c=>`- [ ] ${c}`).join('\n')}\n\nDraft only: the requested goal was not executed.\n`;filename='mission-brief.md';}
  if(skill.executor==='fa-research'){content=`# Source ledger\n\n## Question\n${values.question.trim()}\n\n${sources.map((s,i)=>`## Source ${i+1}\nURL: ${s.url}\nSupplied note: ${s.note}`).join('\n\n')}\n\n## Evidence boundary\nURLs were not fetched. Notes are user supplied and not independently verified. This ledger organizes supplied notes without claiming source accuracy or research completeness.\n`;filename='source-ledger.md';}
  if(skill.executor==='fa-verify'){checks=await verify(mission,target.artifact);content=JSON.stringify({runId:target.run.id,artifactSha256:target.artifact.sha256,scope,checks},null,2);filename='verification-report.json';}
  artifact={content,sha256:await sha256(content),mediaType:filename.endsWith('.json')?'application/json':'text/markdown',filename};
  if(skill.executor==='fa-intake')checks=await verify(mission,artifact);
  if(skill.executor==='fa-research')checks=[{check:'Supplied sources preserved',passed:sources.every(s=>content.includes(s.url)&&content.includes(s.note)),detail:`Preserved ${sources.length} supplied URLs and notes; content accuracy remains unverified.`},{check:'Research boundary disclosed',passed:content.includes('URLs were not fetched'),detail:'No network requests or external model calls were performed.'}];
  checks.push({check:'Output integrity',passed:await sha256(artifact.content)===artifact.sha256,detail:'Output digest recomputed.'});
  if(!checks.every(c=>c.passed)){commandRun.status='failed';commandRun.verdict='fail';commandRun.error='Command verification failed';}
 }
 const statements=[store.statement('INSERT INTO command_runs(id,owner_id,skill_id,data,artifact,sources,created_at) VALUES(?,?,?,?,?,?,?)',commandRun.id,store.owner,skill.id,JSON.stringify(commandRun),artifact?JSON.stringify(artifact):null,JSON.stringify(sources),commandRun.createdAt)];
 for(const [type,payload] of [['command.authorized',{skillId:skill.id,skillVersion:skill.version,executor:skill.executor,permissions:skill.permissions,approvalState:'not-required',scope,maxSteps}],['command.completed',{status:commandRun.status,verdict:commandRun.verdict,stepsUsed:commandRun.stepsUsed,error:commandRun.error,sha256:artifact?.sha256??null}]])statements.push(store.statement('INSERT INTO command_events(run_id,owner_id,type,payload,created_at) VALUES(?,?,?,?,?)',commandRun.id,store.owner,type,JSON.stringify(payload),timestamp()));
 for(const check of checks)statements.push(store.statement('INSERT INTO command_evidence(run_id,owner_id,data) VALUES(?,?,?)',commandRun.id,store.owner,JSON.stringify({...check,createdAt:timestamp()})));
 await store.db.batch(statements);return commandView(store,commandRun.id);
}
async function skillRoutes(request,parts,input,store){
 if(parts.length===2&&parts[1]==='skills'){
  if(request.method==='GET'){const rows=await store.statement('SELECT data FROM skill_versions WHERE owner_id=? ORDER BY name,version DESC',store.owner).all();return json({skills:[...Object.keys(skillDefinitions).map(builtinSkill),...rows.results.map(r=>JSON.parse(r.data))]});}
  if(request.method==='POST'){
   knownFields(input,['name','displayName','description','executor']);if(!validText(input.name,64)||!/^[a-z][a-z0-9-]{1,63}$/.test(input.name)||Object.hasOwn(skillDefinitions,input.name)||!validText(input.displayName,120)||!validText(input.description,1000)||!Object.hasOwn(skillDefinitions,input.executor))throw new HttpError(400,'Invalid skill or unsupported executor');
   const id=uuid(),createdAt=timestamp();const definition=skillDefinitions[input.executor];
   // Version allocation and insert are a single statement, avoiding concurrent duplicate versions.
   const base={id,name:input.name,displayName:input.displayName.trim(),description:input.description.trim(),executor:input.executor,builtin:false,permissions:[definition.permission],createdAt};
   await store.statement("INSERT INTO skill_versions(id,owner_id,name,version,data,created_at) SELECT ?,?,?,COALESCE(MAX(version),0)+1,json_set(?, '$.version', COALESCE(MAX(version),0)+1),? FROM skill_versions WHERE owner_id=? AND name=?",id,store.owner,input.name,JSON.stringify(base),createdAt,store.owner,input.name).run();return json(await getSkill(store,id),201);
  }
 }
 if(parts.length===3&&parts[1]==='skills'&&request.method==='GET'){const skill=await getSkill(store,parts[2]);const rows=skill.builtin?null:await store.statement('SELECT data FROM skill_versions WHERE owner_id=? AND name=? ORDER BY version DESC',store.owner,skill.name).all();return json({skill,versions:rows?rows.results.map(r=>JSON.parse(r.data)):[skill],commandRuns:await commandHistory(store,skill.id)});}
 if(parts.length===4&&parts[1]==='skills'&&parts[3]==='execute'&&request.method==='POST')return json(await executeSkill(store,await getSkill(store,parts[2]),input),201);
 if(parts.length===2&&parts[1]==='command-runs'&&request.method==='GET')return json({commandRuns:await commandHistory(store)});
 if(parts.length===3&&parts[1]==='command-runs'&&request.method==='GET')return json(await commandView(store,parts[2]));
 return null;
}

async function body(request){
 if(!request.headers.get('content-type')?.startsWith('application/json'))throw new HttpError(415,'Use application/json');
 const reader=request.body?.getReader();if(!reader)return {};let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();throw new HttpError(413,'Request exceeds 16 KiB');}chunks.push(value);}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}try{return JSON.parse(new TextDecoder().decode(bytes)||'{}');}catch{throw new HttpError(400,'Malformed JSON');}
}
export default {async fetch(request,env){
 try {
  const url=new URL(request.url);const parts=url.pathname.split('/').filter(Boolean);
  if(parts[0]!=='api'){
   if(request.method!=='GET'&&request.method!=='HEAD')throw new HttpError(405,'Method not allowed');
   if(/%2f|%5c|%2e/i.test(url.pathname))throw new HttpError(403,'Encoded traversal denied');
   const path=url.pathname==='/'?'/index.html':url.pathname;
   const asset=typeof ASSETS!=='undefined'?(ASSETS[path]||(path==='/index.html'?ASSETS['/']:null)):null;if(!asset)throw new HttpError(404,'File not found');
   return new Response(request.method==='HEAD'?null:asset.body,{headers:{'content-type':asset.contentType,'x-content-type-options':'nosniff','content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'"}});
  }
  const owner=request.headers.get('oai-authenticated-user-id');if(!owner||owner.length>256)throw new HttpError(401,'Sign in to access this workspace');
  const store=new Store(env.DB,owner);
  if(request.method==='POST') {const origin=request.headers.get('origin');if(origin&&origin!==url.origin)throw new HttpError(403,'Cross-origin writes denied');}
  const input=request.method==='POST'?await body(request):{};
  const skillResponse=await skillRoutes(request,parts,input,store);if(skillResponse)return skillResponse;
  if(request.method==='GET'&&url.pathname==='/api/health')return json({status:'ok',mode:'hosted-brief-proof',providerConnected:false});
  if(url.pathname==='/api/missions'&&request.method==='GET'){const rows=await store.statement('SELECT data FROM missions WHERE owner_id=? ORDER BY created_at DESC,rowid DESC',owner).all();return json({missions:rows.results.map(r=>JSON.parse(r.data))});}
  if(url.pathname==='/api/missions'&&request.method==='POST'){const mission=validateMission(input);await store.statement('INSERT INTO missions(id,owner_id,data,created_at) VALUES(?,?,?,?)',mission.id,owner,JSON.stringify(mission),mission.createdAt).run();return json(mission,201);}
  if(parts.length===3&&parts[1]==='missions'&&request.method==='GET')return json(await store.mission(parts[2]));
  if(parts.length===4&&parts[1]==='missions'&&parts[3]==='runs'){
   const mission=await store.mission(parts[2]);
   if(request.method==='GET'){const rows=await store.statement('SELECT data FROM runs WHERE mission_id=? AND owner_id=? ORDER BY created_at DESC,rowid DESC',mission.id,owner).all();return json({runs:rows.results.map(r=>JSON.parse(r.data))});}
   if(request.method==='POST'){const run={id:uuid(),missionId:mission.id,status:'queued',createdAt:timestamp(),updatedAt:timestamp(),stepsUsed:0,maxSteps:mission.maxSteps,verdict:null,error:null};await env.DB.batch([store.statement('INSERT INTO runs(id,mission_id,owner_id,revision,data,created_at) VALUES(?,?,?,?,?,?)',run.id,mission.id,owner,uuid(),JSON.stringify(run),run.createdAt),store.statement('INSERT INTO events(run_id,owner_id,type,payload,created_at) VALUES(?,?,?,?,?)',run.id,owner,'run.queued',JSON.stringify({maxSteps:run.maxSteps,scope:'Persisted brief workflow; advances one bounded step on each result poll'}),timestamp())]);return json({run},202);}
  }
  if(parts.length===3&&parts[1]==='runs'&&request.method==='GET'){await store.advance(parts[2]);return json(await store.view(parts[2]));}
  if(parts.length===4&&parts[1]==='runs'&&parts[3]==='cancel'&&request.method==='POST'){const row=await store.runRow(parts[2]);if(!['queued','executing','verifying'].includes(row.run.status))throw new HttpError(409,'Run is already terminal');const run={...row.run,status:'cancelled'};await store.transition(row,run,'run.cancelled',{actor:'workspace-owner'});const current=await store.runRow(parts[2]);if(current.run.status!=='cancelled')throw new HttpError(409,'Run changed during cancellation; refresh and retry');return json({run:current.run});}
  throw new HttpError(404,'API route not found');
 } catch(error){return json({error:error.status?error.message:'Internal server error'},error.status||500);}
}};
