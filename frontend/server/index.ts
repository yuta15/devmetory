import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {spawn} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {gzip} from 'node:zlib';
import {promisify} from 'node:util';
import {prepareMetrics,type Scope} from './metrics';
import {readSnapshot} from './storage';

const dist=resolve(process.argv[2]??'dist');
const database=resolve(dist,'analytics.sqlite3');
const zip=promisify(gzip);
const port=Number(process.env.DEVMETRY_PORT??8765);
const configuredPython=process.env.DEVMETRY_PYTHON??'python3';
const python=configuredPython.includes('/')?resolve(configuredPython):configuredPython;
async function load(){
 const {snapshot,sources}=await readSnapshot(database);
 const analysis=prepareMetrics(snapshot);
 let details:Promise<Buffer>|undefined;
 let processes:Promise<Buffer>|undefined;
 const cache=new Map<string,string>();
 return {analysis,sources,cache,details:()=>details??=zip(JSON.stringify(snapshot)),
  processes:()=>processes??=zip(JSON.stringify([...analysis.getProcess()]))};
}

let current:{version:string;loaded:ReturnType<typeof load>}|undefined;
async function generation(){
 const file=await stat(database,{bigint:true});
 const version=[file.ino,file.size,file.mtimeNs].join('-');
 if(current?.version!==version){
  const loaded=load();
  current={version,loaded};
  loaded.catch(()=>{if(current?.loaded===loaded)current=undefined});
 }
 const selected=current;
 const data=await selected.loaded;
 const latest=await stat(database,{bigint:true});
 if([latest.ino,latest.size,latest.mtimeNs].join('-')!==version)return generation();
 return {version,...data};
}

function send(res:ServerResponse,status:number,data:unknown){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
 res.end(JSON.stringify(data));
}

async function body(req:IncomingMessage){
 let text='';
 for await(const chunk of req){
  text+=chunk;
  if(text.length>1_000_000)throw new Error('Too large');
 }
 return JSON.parse(text);
}
const units=['時間','日','週','月'];
const validDate=(date:unknown)=>{
 if(date==='')return true;
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const time=Date.parse(date+'T00:00:00Z');
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===date;
};
const validLocalTime=(value:unknown)=>value===''||
 typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)&&validDate(value.slice(0,10));
function validScope(scope:Scope){
 return scope?.range&&validDate(scope.range.start)&&validDate(scope.range.end)&&units.includes(scope.unit)&&
  ['overview','usage','work','behavior','period','task','tasks'].includes(scope.page)&&
  (scope.baseline===undefined||(scope.baseline&&validDate(scope.baseline.start)&&validDate(scope.baseline.end)))&&
  [scope.source,scope.model,scope.directory].every(value=>typeof value==='string')&&
  (scope.workGrouping===undefined||scope.workGrouping==='observed'||scope.workGrouping==='intent')&&
  (scope.taskPage===undefined||(scope.page==='work'&&Number.isSafeInteger(scope.taskPage)&&scope.taskPage>=0))&&
  (scope.taskFilter===undefined||(scope.page==='tasks'&&scope.taskFilter&&
   [scope.taskFilter.session,scope.taskFilter.taskId].every(value=>typeof value==='string')&&
   validLocalTime(scope.taskFilter.startAt)&&validLocalTime(scope.taskFilter.endAt)&&
   [scope.taskFilter.min,scope.taskFilter.max].every(value=>value===null||Number.isSafeInteger(value)&&value>=0)&&
   Number.isSafeInteger(scope.taskFilter.page)&&scope.taskFilter.page>=0))&&
  (scope.taskPurpose===undefined||(scope.page==='work'&&typeof scope.taskPurpose==='string'))&&
  (scope.page==='task'?scope.task&&typeof scope.task.id==='string'&&Number.isSafeInteger(scope.task.line)&&scope.task.line>0:
   scope.task===undefined)&&
  (scope.work===undefined||typeof scope.work==='string')&&
  (scope.cohort===undefined||(Array.isArray(scope.cohort)&&scope.cohort.every(id=>typeof id==='string')))&&
  (scope.bucket===undefined||(scope.bucket&&units.includes(scope.bucket.unit)&&
   typeof scope.bucket.key==='string'&&Number.isFinite(Date.parse(scope.bucket.key.replace(' ','T')))));
}
function displayEvidence(sources:unknown[],page:number,signal:AbortSignal){
 return new Promise<string>((resolveText,reject)=>{
  const child=spawn(python,['-m','log_analysis.display_evidence'],{
   cwd:resolve('..'),signal,stdio:['pipe','pipe','ignore'],timeout:60_000,
  });
  let output='';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   output+=chunk;
   if(output.length>8_000_000)child.kill();
  });
  child.on('error',reject);
  child.stdin.on('error',reject);
  child.on('close',code=>code===0?resolveText(output):reject(new Error('Local log read failed')));
  child.stdin.end(JSON.stringify({sources,page}));
 });
}
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};

const server=createServer(async(req,res)=>{
 try{
  const host=req.headers.host;
  if(host!==`127.0.0.1:${port}`&&host!==`localhost:${port}`){send(res,403,{error:'Local host required'});return}
  if(req.headers.origin&&req.headers.origin!==`http://${host}`){send(res,403,{error:'Same origin required'});return}
  const url=new URL(req.url??'/','http://127.0.0.1');
  const route=url.pathname;
  if(route==='/api/meta'&&req.method==='GET'){
   const data=await generation();
   send(res,200,{version:data.version,...data.analysis.metadata});
   return;
  }
  if((route==='/api/detail'||route==='/api/process')&&req.method==='GET'){
   const data=await generation();
   if(url.searchParams.get('version')!==data.version){send(res,409,{error:'スナップショットが更新されました。再読み込みしてください。'});return}
   const payload=await (route==='/api/process'?data.processes():data.details());
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Encoding':'gzip','Cache-Control':'no-store'});
   res.end(payload);
   return;
  }
  if(route==='/api/log-evidence'&&req.method==='POST'){
   let scope:Scope,version:string,page:number;
   try{({scope,version,page}=await body(req))}catch{send(res,400,{error:'Invalid request'});return}
   if(!validScope(scope)||(scope.page!=='task'&&scope.page!=='behavior')||!Number.isSafeInteger(page)||page<0){
    send(res,400,{error:'Invalid scope'});return;
   }
   const data=await generation();
   if(version!==data.version){send(res,409,{error:'スナップショットが更新されました。再読み込みしてください。'});return}
   const sources=data.analysis.logSelection(scope).flatMap(selection=>{
    const source=data.sources.get(selection.id);
    return source?[{...source,...selection}]:[];
   });
   const controller=new AbortController();
   res.on('close',()=>controller.abort());
   const result=sources.length?await displayEvidence(sources,page,controller.signal):null;
   if(!result){send(res,200,{commands:[],count:0,page:0,prompt:null,unavailable:0});return}
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(result);
   return;
  }
  if(route==='/api/metrics'&&req.method==='POST'){
   let scope:Scope,version:string;
   try{({scope,version}=await body(req))}catch{send(res,400,{error:'Invalid request'});return}
   if(!validScope(scope)){send(res,400,{error:'Invalid scope'});return}
   const data=await generation();
   if(version!==data.version){send(res,409,{error:'スナップショットが更新されました。再読み込みしてください。'});return}
   const dashboard=url.searchParams.get('view')==='dashboard';
   const key=JSON.stringify([dashboard,scope]);
   let result=data.cache.get(key);
   if(result===undefined){
    result=JSON.stringify(dashboard?data.analysis.dashboard(scope):data.analysis.metrics(scope));
    if(data.cache.size>=12)data.cache.delete(data.cache.keys().next().value!);
    if(result.length<=250_000)data.cache.set(key,result);
   }
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(result);
   return;
  }
  const file=resolve(dist,'.'+(route==='/'?'/index.html':route));
  if(req.method!=='GET'||!file.startsWith(dist+sep)||!(extname(file) in mime)){
   send(res,404,{error:'Not found'});return;
  }
  if(!(await stat(file).catch(()=>null))?.isFile()){send(res,404,{error:'Not found'});return}
  res.writeHead(200,{'Content-Type':mime[extname(file)]});
  createReadStream(file).on('error',()=>res.destroy()).pipe(res);
 }catch(error){
  if(res.destroyed)return;
  if(res.headersSent){res.destroy();return}
  const missing=(error as NodeJS.ErrnoException).code==='ENOENT'&&!(error as NodeJS.ErrnoException).syscall?.startsWith('spawn');
  send(res,missing?404:500,{error:missing?'DBが見つかりません。make collect を実行してください。':'分析結果を読み込めませんでした。'});
 }
});
server.listen(port,'127.0.0.1',()=>console.log(`Devmetry http://127.0.0.1:${port}`));
