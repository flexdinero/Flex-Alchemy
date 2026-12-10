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
