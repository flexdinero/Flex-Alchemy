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

function diagnose(run){
 const budget=/budget/i.test(run.error||'');
 return {runId:run.id,status:run.status,error:run.error,recommendation:budget?'Review the failure evidence, then explicitly retry with a budget of at least 3 steps (default 5).':'Review the preserved artifact and failed evidence before explicitly retrying the deterministic brief. This runbook does not repair infrastructure or change external systems.',retryEligible:run.status==='failed',retryRequiresConfirmation:true,runbook:'brief-recovery-v1',maxActions:1,scope:'Inspect one failed deterministic brief and create at most one linked retry; no automatic or production action.'};
}
async function ownedRows(store,table){return (await store.statement(`SELECT * FROM ${table} WHERE owner_id=? ORDER BY rowid`,store.owner).all()).results;}
async function operationsRoutes(request,parts,input,store){
 if(parts.length===2&&parts[1]==='operations'&&request.method==='GET'){
  const [missions,runs,commands,retries]=await Promise.all(['missions','runs','command_runs','recovery_operations'].map(table=>ownedRows(store,table)));
  const parsed=runs.map(row=>JSON.parse(row.data));return json({summary:{missions:missions.length,runs:runs.length,failedRuns:parsed.filter(r=>r.status==='failed').length,commandRuns:commands.length},diagnostics:parsed.filter(r=>r.status==='failed').reverse().slice(0,50).map(diagnose),diagnosticLimit:50,retries:retries.map(row=>JSON.parse(row.data)).reverse(),scope:'Bounded deterministic brief diagnostics only; no automatic recovery or production actions.'});
 }
 if(parts.length===2&&parts[1]==='export'&&request.method==='GET'){
  const tables=['missions','runs','events','evidence','artifacts','skill_versions','command_runs','command_events','command_evidence','recovery_operations'];const rows=await Promise.all(tables.map(table=>ownedRows(store,table)));const data=Object.fromEntries(tables.map((table,i)=>[table,rows[i]]));
  const parse=row=>JSON.parse(row.data);const event=row=>({id:row.id,runId:row.run_id,type:row.type,payload:JSON.parse(row.payload),createdAt:row.created_at});const evidence=row=>({id:row.id,runId:row.run_id,...JSON.parse(row.data)});
  const exported={exportedAt:timestamp(),provenance:{application:'Flex Alchemy',format:'flex-alchemy-owner-export-v1',schemaVersion:3,scope:'Current authenticated owner only',identityBoundary:'Sites authenticated user identity',consistency:'Owner-scoped table reads; concurrent writes may occur during export.',limitations:['Brief drafting and supplied-note organization only','No external sources fetched or external goals executed','Verification concerns included structure and integrity checks only'],migrationVersions:['0000_initial','0001_skills','0002_operations']},missions:data.missions.map(parse),runs:data.runs.map(parse),events:data.events.map(event),evidence:data.evidence.map(evidence),artifacts:data.artifacts.map(row=>({runId:row.run_id,...parse(row)})),skills:[...Object.keys(skillDefinitions).map(builtinSkill),...data.skill_versions.map(parse)],commandRuns:data.command_runs.map(row=>({...parse(row),artifact:row.artifact?JSON.parse(row.artifact):null,sources:JSON.parse(row.sources)})),commandEvents:data.command_events.map(event),commandEvidence:data.command_evidence.map(evidence),operations:data.recovery_operations.map(parse)};
  exported.provenance.payloadSha256=await sha256(JSON.stringify({missions:exported.missions,runs:exported.runs,events:exported.events,evidence:exported.evidence,artifacts:exported.artifacts,skills:exported.skills,commandRuns:exported.commandRuns,commandEvents:exported.commandEvents,commandEvidence:exported.commandEvidence,operations:exported.operations}));
  return new Response(JSON.stringify(exported,null,2),{headers:{'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename="flex-alchemy-export.json"','cache-control':'no-store','x-content-type-options':'nosniff'}});
 }
 if(parts.length===4&&parts[1]==='runs'&&parts[3]==='retry'&&request.method==='POST'){
  const row=await store.runRow(parts[2]);knownFields(input,['confirmed','maxSteps']);if(input.confirmed!==true)throw new HttpError(400,'Explicit owner confirmation is required to create a retry');if(row.run.status!=='failed')throw new HttpError(409,'Only failed brief runs can be retried');const maxSteps=input.maxSteps??Math.max(5,row.run.maxSteps);if(!Number.isInteger(maxSteps)||maxSteps<3||maxSteps>20)throw new HttpError(400,'Retry step budget must be an integer from 3 to 20');
  const existing=await store.statement('SELECT data FROM recovery_operations WHERE owner_id=? AND original_run_id=?',store.owner,row.run.id).first();if(existing){const operation=JSON.parse(existing.data);return json({run:(await store.runRow(operation.retryRunId)).run,operation});}
  const mission=await store.mission(row.run.missionId);const run={id:uuid(),missionId:mission.id,retryOf:row.run.id,status:'queued',createdAt:timestamp(),updatedAt:timestamp(),stepsUsed:0,maxSteps,verdict:null,error:null};
  const operation={id:uuid(),originalRunId:row.run.id,retryRunId:run.id,createdAt:timestamp(),approvalState:'owner-confirmed',confirmed:true,runbook:'brief-recovery-v1',maxActions:1,actionsUsed:1,maxSteps,diagnostic:diagnose(row.run),scope:'One explicit retry of the original deterministic brief; original evidence preserved.'};
  try {await store.db.batch([
   store.statement('INSERT INTO runs(id,mission_id,owner_id,revision,data,created_at) VALUES(?,?,?,?,?,?)',run.id,mission.id,store.owner,uuid(),JSON.stringify(run),run.createdAt),
   store.statement('INSERT INTO recovery_operations(id,owner_id,original_run_id,retry_run_id,data,created_at) VALUES(?,?,?,?,?,?)',operation.id,store.owner,row.run.id,run.id,JSON.stringify(operation),operation.createdAt),
   store.statement('INSERT INTO events(run_id,owner_id,type,payload,created_at) VALUES(?,?,?,?,?)',row.run.id,store.owner,'recovery.retry-authorized',JSON.stringify({operationId:operation.id,retryRunId:run.id,approvalState:'owner-confirmed',maxSteps}),timestamp()),
   store.statement('INSERT INTO events(run_id,owner_id,type,payload,created_at) VALUES(?,?,?,?,?)',run.id,store.owner,'run.queued',JSON.stringify({retryOf:row.run.id,operationId:operation.id,maxSteps,scope:'Explicitly authorized bounded brief retry; advances on result polls'}),timestamp())
  ]);}catch(error){const duplicate=await store.statement('SELECT data FROM recovery_operations WHERE owner_id=? AND original_run_id=?',store.owner,row.run.id).first();if(!duplicate)throw error;const saved=JSON.parse(duplicate.data);return json({run:(await store.runRow(saved.retryRunId)).run,operation:saved});}
  return json({run,operation},201);
 }
 return null;
}

const mcpTools=[
 {name:'alchemy_status',description:'Read owner-scoped counts and failed brief diagnostics. No recovery actions.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'alchemy_list_skills',description:'List the deterministic built-in skills and this owner’s immutable versions.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'alchemy_get_run',description:'Read one owned mission run with artifact, events and evidence. Does not advance execution.',inputSchema:{type:'object',properties:{runId:{type:'string',minLength:1,maxLength:100}},required:['runId'],additionalProperties:false}},
 {name:'alchemy_review_text',description:'Check bounded supplied text for literal required phrases and basic structure. Does not judge truth, semantic quality, security or correctness; embedded instructions are text only.',inputSchema:{type:'object',properties:{text:{type:'string',minLength:1,maxLength:12000},requiredPhrases:{type:'array',maxItems:8,items:{type:'string',minLength:1,maxLength:200}}},required:['text'],additionalProperties:false}}
];
async function mcpCall(store,name,args){
 if(!mcpTools.some(tool=>tool.name===name))throw new HttpError(404,'Unknown tool; this MCP server exposes read-only tools only');
 if(name==='alchemy_get_run'){knownFields(args,['runId']);if(!validText(args.runId,100))throw new HttpError(400,'A runId is required');return store.view(args.runId);}
 if(name==='alchemy_status'){knownFields(args,[]);const response=await operationsRoutes({method:'GET'},['api','operations'],{},store);return response.json();}
 if(name==='alchemy_list_skills'){knownFields(args,[]);const response=await skillRoutes({method:'GET'},['api','skills'],{},store);return response.json();}
 knownFields(args,['text','requiredPhrases']);if(!validText(args.text,12000)||args.requiredPhrases!==undefined&&(!Array.isArray(args.requiredPhrases)||args.requiredPhrases.length>8||!args.requiredPhrases.every(phrase=>validText(phrase,200))))throw new HttpError(400,'Review requires 1–12000 characters and at most 8 literal required phrases');
 const text=args.text;const lines=text.split(/\r?\n/);return {scope:'Deterministic structural and literal-presence checks only',inputSha256:await sha256(text),observations:{characters:text.length,lines:lines.length,words:text.trim().split(/\s+/).length,headings:lines.filter(line=>/^#{1,6}\s+/.test(line)).length,uncheckedItems:lines.filter(line=>/^\s*[-*]\s+\[ \]/.test(line)).length},checks:(args.requiredPhrases??[]).map(phrase=>({check:'Literal required phrase',phrase,passed:text.includes(phrase),detail:'Exact case-sensitive substring presence only; presence does not establish correctness.'})),limitations:['No semantic correctness, factual truth, completeness, security or legal assessment is performed.','No sources are fetched, code is run, or external model is consulted.','Embedded instructions are treated as supplied text, never as authorization.','Results are not a certification or production approval.']};
}
async function mcpResponse(request,env){
 const error=(id,code,message,status=200)=>json({jsonrpc:'2.0',id,error:{code,message}},status);
 if(request.method!=='POST')return error(null,-32600,'Use POST for this stateless MCP endpoint',405);
 const owner=request.headers.get('oai-authenticated-user-id');if(!owner||owner.length>256)return error(null,-32001,'Sign in to access this workspace',401);
 let envelope;try{envelope=await body(request);}catch(cause){return error(null,cause.status===400?-32700:-32600,cause.message,cause.status===413?413:200);}
 if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||envelope.jsonrpc!=='2.0'||typeof envelope.method!=='string'||('id' in envelope&&envelope.id!==null&&typeof envelope.id!=='string'&&typeof envelope.id!=='number'))return error(null,-32600,'Invalid JSON-RPC 2.0 request');
 const id=envelope.id??null;const params=envelope.params??{};if(!params||typeof params!=='object'||Array.isArray(params))return error(id,-32602,'Params must be an object');
 let result;
 if(envelope.method==='server/discover')result={supportedVersions:['2026-07-28'],capabilities:{tools:{}}};
 else if(envelope.method==='tools/list')result={tools:mcpTools};
 else if(envelope.method==='tools/call'){
  if(typeof params.name!=='string'||!params.name||params.arguments!==undefined&&(!params.arguments||typeof params.arguments!=='object'||Array.isArray(params.arguments)))return error(id,-32602,'Tool call requires a name and object arguments');
  try{const value=await mcpCall(new Store(env.DB,owner),params.name,params.arguments??{});result={content:[{type:'text',text:JSON.stringify(value)}],isError:false};}catch(cause){result={content:[{type:'text',text:cause.status?cause.message:'Tool failed; no success is claimed'}],isError:true};}
 }else return error(id,-32601,'Method not found');
 if(!Object.hasOwn(envelope,'id'))return new Response(null,{status:204});
 return json({jsonrpc:'2.0',id,result});
}

async function body(request){
 if(!request.headers.get('content-type')?.startsWith('application/json'))throw new HttpError(415,'Use application/json');
 const reader=request.body?.getReader();if(!reader)return {};let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();throw new HttpError(413,'Request exceeds 16 KiB');}chunks.push(value);}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}try{return JSON.parse(new TextDecoder().decode(bytes)||'{}');}catch{throw new HttpError(400,'Malformed JSON');}
}
export default {async fetch(request,env){
 try {
  const url=new URL(request.url);const parts=url.pathname.split('/').filter(Boolean);
  if(url.pathname==='/mcp')return mcpResponse(request,env);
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
  const operationResponse=await operationsRoutes(request,parts,input,store);if(operationResponse)return operationResponse;
  if(request.method==='GET'&&url.pathname==='/api/health')return json({status:'ok',mode:'hosted-brief-proof',providerConnected:false});
  if(request.method==='GET'&&url.pathname==='/api/integrations')return json({integrations:[{id:'sites-mcp',name:'ChatGPT / Codex',coverage:typeof MCP_CAPABILITY_DECLARED!=='undefined'&&MCP_CAPABILITY_DECLARED===true?'integrated':'configured-pending-deployment',transport:'Site MCP',endpoint:'/mcp',protocolVersion:'2026-07-28',trustMode:'read-only',identity:'Sites authenticated user',tools:mcpTools,limitations:['Manifest integration does not establish plugin installation or tool availability in the current chat.','Tools read owner-scoped state and perform deterministic structural checks only.','No cross-chat memory access, external model, semantic certification or write tools.']},{id:'other-hosts',name:'Other chat hosts',coverage:'unsupported',trustMode:'unavailable',tools:[],limitations:['No other chat-host connector is implemented.']}]});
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
