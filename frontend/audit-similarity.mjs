/** Local manual-verification sample, using the exact similarity implementation from UI. */
import fs from 'node:fs';
import {parseArgs} from 'node:util';
import {resolve} from 'node:path';
import ts from 'typescript';
import initSqlJs from 'sql.js';
const {positionals,values}=parseArgs({allowPositionals:true,options:{db:{type:'string',default:'../analytics.sqlite3'},output:{type:'string',default:'../similarity-samples.json'},mode:{type:'string',default:'combined'},'per-stratum':{type:'string',default:'15'},seed:{type:'string',default:'28'},threshold:{type:'string',default:'.45'},'max-sessions':{type:'string',default:'250'}}});
const [command,file]=positionals;
const threshold=Number(values.threshold),limit=Number(values['per-stratum']),max=Number(values['max-sessions']);
if(!['prompt','behavior','combined'].includes(values.mode)||!Number.isFinite(threshold)||threshold<0||threshold>1||!Number.isInteger(limit)||limit<1||!Number.isInteger(max)||max<2||max>2000||!Number.isInteger(Number(values.seed)))throw Error('Invalid arguments');
async function module(name){
 const src=fs.readFileSync(new URL('./src/'+name+'.ts',import.meta.url),'utf8');
 return import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'));
}
const frac=(a,b)=>b?(a/b).toFixed(3):'—';
if(command==='sample'){
 const {buildIndex,scorePair}=await module('similarity');
 const SQL=await initSqlJs();const db=new SQL.Database(fs.readFileSync(resolve(values.db)));
 const read=q=>{const r=db.exec(q)[0];return r?r.values.map(v=>Object.fromEntries(r.columns.map((c,i)=>[c,v[i]]))):[]};
 let rng=Number(values.seed)>>>0;
 const next=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296};
 const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(next()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
 const rows=read('SELECT s.session_id AS id,s.path,p.line_no,COUNT(t.event_no) AS events FROM sessions s JOIN token_usage_events t USING(session_id) LEFT JOIN prompt_meta p USING(session_id) GROUP BY s.session_id ORDER BY s.session_id').map(r=>({...r,complete:true}));
 const actions=read("SELECT session_id,line_no,kind,target FROM analysis_behavior WHERE kind IN ('work_phase','observed_event')");
 const features=read('SELECT * FROM prompt_features');db.close();
 // All token-bearing sessions form the IDF corpus; restrict only pair sampling, not the vector space.
 const index=buildIndex(rows,actions,features);
 const sampleRows=shuffle([...rows]).slice(0,max);
 const buckets=new Map();let possible=0,scorable=0;
 for(let i=0;i<sampleRows.length;i++)for(let j=i+1;j<sampleRows.length;j++){
   possible++;const a=sampleRows[i],b=sampleRows[j],s=scorePair(index,a.id,b.id,values.mode);
   const stratum=s.score==null?'missing':s.score<threshold?'below':s.score<Math.max(threshold,.75)?'above':'high';
   if(s.score!=null)scorable++;
   const arr=buckets.get(stratum)??[];
   // Reservoir sampling avoids retaining all O(n²) pairs.
   const count=arr.count=(arr.count??0)+1;
   const r={a:{id:a.id,path:a.path,initial_line:a.line_no},b:{id:b.id,path:b.path,initial_line:b.line_no},stratum,score:s.score,prompt:s.prompt,behavior:s.behavior,expected:''};
   if(arr.length<limit)arr.push(r);else{const k=Math.floor(next()*count);if(k<limit)arr[k]=r}buckets.set(stratum,arr);
 }
 const pairs=shuffle([...buckets.values()].flatMap(x=>[...x]));
 const result={version:1,mode:values.mode,threshold,seed:Number(values.seed),corpus_sessions:rows.length,sampled_sessions:sampleRows.length,possible_pairs:possible,scorable_pairs:scorable,strata:Object.fromEntries([...buckets].map(([k,v])=>[k,v.count])),instructions:'Inspect the original logs locally. Set expected to similar / different / unknown. Prompt mode: similar initial purpose. Behavior mode: similar observed operation pattern. Combined: both. Do not label on the basis of token consumption.',pairs};
 fs.writeFileSync(resolve(values.output),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 console.log('Exported',pairs.length,'pairs:',values.output,'| scorable',scorable,'/',possible);
}else if(command==='score'&&file){
 const d=JSON.parse(fs.readFileSync(resolve(file),'utf8'));if(d.version!==1||!Number.isFinite(d.threshold)||d.threshold<0||d.threshold>1)throw Error('Invalid sample');
 const groups={};let tp=0,fp=0,tn=0,fn=0,labeled=0,missing=0,unknown=0;
 for(const p of d.pairs){
   if(!['','unknown','similar','different'].includes(p.expected))throw Error('Invalid expected label');
   const g=groups[p.stratum]??{sample:0,labeled:0,tp:0,fp:0,tn:0,fn:0,missing:0};g.sample++;
   if(!p.expected||p.expected==='unknown'){unknown++;groups[p.stratum]=g;continue}
   labeled++;g.labeled++;
   if(p.score==null){missing++;g.missing++;groups[p.stratum]=g;continue}
   if(!Number.isFinite(p.score)||p.score<0||p.score>1)throw Error('Invalid similarity score');
   const predicted=p.score>=d.threshold,actual=p.expected==='similar';
   if(predicted&&actual){tp++;g.tp++}else if(predicted&&!actual){fp++;g.fp++}else if(!predicted&&actual){fn++;g.fn++}else{tn++;g.tn++}groups[p.stratum]=g;
 }
 console.log(JSON.stringify({mode:d.mode,threshold:d.threshold,total:d.pairs.length,labeled,unlabeled_or_unknown:unknown,unscorable_labeled:missing,scorable_labeled:labeled-missing,TP:tp,FP:fp,TN:tn,FN:fn,precision:frac(tp,tp+fp),recall:frac(tp,tp+fn),f1:frac(2*tp,2*tp+fp+fn),by_stratum:groups,warning:'Stratified sample metrics only; not population accuracy. Missing scores excluded, label coverage reported.'},null,2));
}else{console.log('Usage: node audit-similarity.mjs sample --mode combined --db ../analytics.sqlite3 --output ../similarity-samples.json\n       node audit-similarity.mjs score ../similarity-samples.json');process.exitCode=1}
