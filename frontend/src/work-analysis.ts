import type {Action} from './behavior-analysis';
import type {Agent} from './activity';

export type WorkFile={session_id:string;line_no:number;timestamp:string;operation:'read'|'edit';path:string;category:string;scope:'inside_cwd'|'outside_cwd';evidence:'observed'|'static'};
export const FILE_NAMES:Record<string,string>={
 agent_guide:'エージェント指示・ルール',skill:'スキル',agent_definition:'エージェント定義',specification:'仕様書',design:'設計書',adr:'ADR',
 source:'ソースコード',test:'テスト・フィクスチャ',ci:'CI/CD',infrastructure:'インフラ・コンテナ',build_config:'ビルド・開発ツール設定',dependency:'依存関係',config:'設定',
 documentation:'その他ドキュメント',generated:'生成物・依存ライブラリ',data:'データ・その他資産',unknown:'分類不能'
};
export const INTENT_NAMES:Record<string,string>={specification:'仕様策定',design:'設計',implementation:'実装・修正',feature_addition:'機能追加',bugfix:'障害・不具合修正',review:'レビュー',investigation:'調査・障害対応',verification:'テスト・検証',environment:'環境整備',documentation:'文書作成',agent_rules:'エージェント・スキル',unclassified:'判定不能'};
export const WORK_NAMES:Record<string,string>={
 agent_rules:'エージェント・スキル整備',specification:'仕様書変更',design:'設計書・ADR変更',implementation:'実装変更',test_creation:'テスト変更',
 environment:'環境・設定変更',documentation:'文書変更',other_change:'その他の変更',mixed_change:'複数領域の変更',change_unknown:'変更先不明',
 verification:'検証あり・変更記録なし',review:'差分確認・レビュー候補',investigation:'検索・読込・調査候補',environment_operation:'環境操作',operation:'その他の操作',
 unknown:'分類不能',no_evidence:'作業記録なし',uncollected:'未解析'
};
export function workName(type:string){
 if(type==='__other')return 'その他の分類';
 if(type==='intent:mixed')return '複数の目的候補';
 if(type==='intent:missing')return '指示記録なし';
 return (type.startsWith('intent:')?INTENT_NAMES[type.slice(7)]:WORK_NAMES[type])??type;
}
export const PHASE_NAMES:Record<string,string>={investigate:'調査・読込',review:'差分確認',change:'変更',verify:'検証',build:'ビルド',environment:'環境操作',git_management:'Git操作',execution:'汎用操作',unknown:'未分類',mixed:'複合操作'};
export const VERIFY_NAMES:Record<string,string>={test:'テスト',lint:'Lint・静的検査',typecheck:'型検査',verification:'その他・複合検証'};
const groups:Record<string,string>={
 agent_guide:'agent_rules',skill:'agent_rules',agent_definition:'agent_rules',specification:'specification',design:'design',adr:'design',source:'implementation',test:'test_creation',
 ci:'environment',infrastructure:'environment',build_config:'environment',dependency:'environment',config:'environment',documentation:'documentation',generated:'other_change',data:'other_change',unknown:'other_change'
};
type Tokens=Record<string,number|null>;
const by=<T,>(rows:T[],key:(r:T)=>string)=>{const out=new Map<string,T[]>();for(const row of rows){const k=key(row);const a=out.get(k)??[];a.push(row);out.set(k,a)}return out};
const add=(m:Map<string,number>,key:string,amount=1)=>m.set(key,(m.get(key)??0)+amount);
const countKinds=(rows:Action[],k:string)=>rows.filter(x=>x.kind===k).length;
const distinct=(rows:WorkFile[])=>new Set(rows.map(x=>x.path));
function fileKey(r:WorkFile){return JSON.stringify([r.session_id,r.line_no,r.operation,r.path]);}
function decide(rows:Action[],files:WorkFile[],covered:boolean){
 const changeGroups=[...new Set(files.filter(f=>f.operation==='edit').map(f=>groups[f.category]??'other_change'))];
 if(changeGroups.length===1)return {type:changeGroups[0],tags:changeGroups};
 if(changeGroups.length>1)return {type:changeGroups.every(k=>k==='implementation'||k==='test_creation')?'implementation':'mixed_change',tags:changeGroups};
 const kinds=new Set(rows.map(r=>r.kind));
 if(kinds.has('edit'))return {type:'change_unknown',tags:[]};
 if(kinds.has('test'))return {type:'verification',tags:[]};
 if(rows.some(r=>r.kind==='git_detail'&&['diff','show','log','blame'].includes(r.target??'')))return {type:'review',tags:[]};
 if(kinds.has('dependency')||kinds.has('infrastructure'))return {type:'environment_operation',tags:[]};
 if(kinds.has('read')||kinds.has('search')||kinds.has('external_docs')||kinds.has('inspection')||files.some(f=>f.operation==='read')||rows.some(r=>r.kind==='work_phase'&&r.target==='investigate'))return {type:'investigation',tags:[]};
 if(rows.some(r=>r.kind==='work_phase'&&r.target!=='unknown'&&r.target!=='mixed')||rows.some(r=>['execution','database','filesystem','external_tool','build','git'].includes(r.kind)))return {type:'operation',tags:[]};
 if(rows.some(r=>r.kind==='work_phase'))return {type:'unknown',tags:[]};
 return {type:covered?'no_evidence':'uncollected',tags:[]};
}
// Lightweight classification for cross-page analysis; no diagnostics/transitions computed here.
export function classifyWorkBySession(actions:Action[],files:WorkFile[],ids:string[],covered:ReadonlySet<string>){
 const byActions=by(actions,r=>r.session_id),byFiles=by(files,r=>r.session_id);
 return new Map(ids.map(id=>[id,decide(byActions.get(id)??[],byFiles.get(id)??[],covered.has(id)).type]));
}
export function verification(rows:Action[]){
 const lines=new Map<number,Action[]>();for(const r of rows){const a=lines.get(r.line_no)??[];a.push(r);lines.set(r.line_no,a)}
 const last=new Map<string,{after:number;outcome:string}>();
 let edits=0;const runs:{line:number;family:string;source:'observed'|'static';repeat:boolean;failedEditRerun:boolean;outcome:string}[]=[];
 for(const [lineNumber,line] of [...lines].sort((a,b)=>a[0]-b[0])){
   const change=line.some(x=>x.kind==='edit'||x.kind==='edit_file');
   const source=line.some(x=>x.kind==='observed_event')?'observed':'static';
   const outcome=line.find(x=>x.kind==='work_verify_result')?.target??'unknown';
   const signatures=new Set(line.filter(x=>x.kind==='work_verify_run'&&x.target).map(x=>x.target!));
   for(const signature of signatures){
     const key=source+':'+signature;const previous=last.get(key);
     const family=signature.split(':',1)[0];
     runs.push({line:lineNumber,family,source,repeat:!!previous,failedEditRerun:!!previous&&source==='observed'&&previous.outcome==='failed'&&edits>previous.after,outcome});
     last.set(key,{after:edits+Number(change),outcome});
   }
   edits+=Number(change);
 }
 return runs;
}

export function summarizeWork(actions:Action[],filesInput:WorkFile[],agents:Agent[],tokens:Tokens,coveredIds:ReadonlySet<string>){
 const files=[...new Map(filesInput.map(r=>[fileKey(r),r])).values()];
 const byActions=by(actions,r=>r.session_id),byFiles=by(files,r=>r.session_id);
 const ids=new Set([...Object.keys(tokens),...byFiles.keys(),...actions.filter(r=>r.kind==='work_phase'||r.kind==='work_intent_hint'||r.kind==='work_verify_run').map(r=>r.session_id)]);
 const transitions=new Map<string,number>();
 const phasePatterns=[{key:'implementation',phases:['investigate','change','verify'],count:0},{key:'reverify',phases:['verify','change','verify'],count:0}];
 const intentCounts=new Map<string,number>();
 let inputRecords=0,inputMatched=0;
 const sessions=[...ids].map(id=>{
   const rows=byActions.get(id)??[],f=byFiles.get(id)??[];
   const d=decide(rows,f,coveredIds.has(id));
   const rawPhases=rows.filter(r=>r.kind==='work_phase'&&r.target).sort((a,b)=>a.line_no-b.line_no);
   const phases:string[]=[];for(const r of rawPhases){if(phases.at(-1)!==r.target)phases.push(r.target!)}
   for(let i=1;i<phases.length;i++)add(transitions,phases[i-1]+'|'+phases[i]);
   for(const p of phasePatterns)if(phases.some((_,i)=>p.phases.every((v,j)=>phases[i+j]===v)))p.count++;
   const hints=by(rows.filter(r=>r.kind==='work_intent_hint'&&r.target),r=>String(r.line_no));
   const categories=new Set<string>();
   for(const group of hints.values()){
     const h=new Set(group.map(r=>r.target!));inputRecords++;if([...h].some(k=>k!=='unclassified'))inputMatched++;
     for(const key of h){add(intentCounts,key);categories.add(key)}
   }
   const read=f.filter(r=>r.operation==='read'),edited=f.filter(r=>r.operation==='edit');
   const run=verification(rows);
   const observed=rows.some(r=>r.kind==='observed_event');
   const staticEvidence=rawPhases.some(r=>!observed)||f.some(r=>r.evidence==='static');
   return {id,...d,phases,hints:[...categories].filter(k=>k!=='unclassified'),hasHints:hints.size>0,
     source:observed?'observed':staticEvidence?'static':'none',tokens:tokens[id]??null,hasTokenRecord:Object.hasOwn(tokens,id),
     readCount:read.length,readUnique:distinct(read).size,editCount:edited.length,editUnique:distinct(edited).size,
     verifies:run,repeatRuns:run.filter(r=>r.repeat).length,failedEditReruns:run.filter(r=>r.failedEditRerun).length};
 });
 const workGroups=Object.entries(WORK_NAMES).map(([type])=>{
   const rows=sessions.filter(r=>r.type===type);
   const values=rows.flatMap(r=>r.tokens==null?[]:[r.tokens]).sort((a,b)=>a-b);
   const mid=Math.floor(values.length/2);
   return {type,count:rows.length,tokenN:values.length,total:values.length?values.reduce((a,b)=>a+b,0):null,median:values.length?(values.length%2?values[mid]:(values[mid-1]+values[mid])/2):null};
 }).filter(r=>r.count).sort((a,b)=>b.count-a.count);
 const fileTypes=Object.entries(FILE_NAMES).map(([category])=>{
   const rows=files.filter(r=>r.category===category),read=rows.filter(r=>r.operation==='read'),edit=rows.filter(r=>r.operation==='edit');
   const readWithin=new Set(read.map(r=>JSON.stringify([r.session_id,r.path]))).size;
   const editWithin=new Set(edit.map(r=>JSON.stringify([r.session_id,r.path]))).size;
   return {category,read:read.length,edit:edit.length,readUnique:distinct(read).size,editUnique:distinct(edit).size,readRepeat:read.length-readWithin,editRepeat:edit.length-editWithin};
 }).filter(r=>r.read||r.edit).sort((a,b)=>b.read+b.edit-a.read-a.edit);
 const reads=files.filter(r=>r.operation==='read'),edits=files.filter(r=>r.operation==='edit');
 const readSets=new Map([...by(reads,r=>r.session_id)].map(([id,rows])=>[id,distinct(rows)]));
 const intersects=(a:Set<string>,b:Set<string>)=>[...(a.size<=b.size?a:b)].filter(p=>(a.size<=b.size?b:a).has(p)).length;
 const parentPairs:{parent:string;child:string;common:number;childPaths:number}[]=[];
 const siblingGroups:{parent:string;children:number;sumPaths:number;sharedOccurrences:number;sharedPaths:number}[]=[];
 const children=by(agents.filter(a=>a.parent_id&&a.parent_id!==a.session_id&&readSets.has(a.session_id)),a=>a.parent_id!);
 for(const [parent,group] of children){
   const ps=readSets.get(parent),childIds=[...new Set(group.map(a=>a.session_id))];
   for(const child of childIds){
     const cs=readSets.get(child)!;if(ps)parentPairs.push({parent,child,common:intersects(ps,cs),childPaths:cs.size});
   }
   if(childIds.length>=2){
     const inventory=new Map<string,number>();let sumPaths=0;
     for(const id of childIds){const set=readSets.get(id)!;sumPaths+=set.size;for(const path of set)add(inventory,path)}
     siblingGroups.push({parent,children:childIds.length,sumPaths,sharedOccurrences:sumPaths-inventory.size,sharedPaths:[...inventory.values()].filter(x=>x>=2).length});
   }
 }
 const runs=sessions.flatMap(r=>r.verifies);
 const verifyGroups=[...by(runs,r=>r.source+'|'+r.family)].map(([key,list])=>({source:key.split('|')[0],family:key.split('|')[1],runs:list.length,repeats:list.filter(r=>r.repeat).length,failed:list.filter(r=>r.outcome==='failed').length,exitZero:list.filter(r=>r.outcome==='exit_zero').length,unknown:list.filter(r=>r.outcome==='unknown').length,failedEditReruns:list.filter(r=>r.failedEditRerun).length}));
 return {sessions,workGroups,fileTypes,reads:reads.length,edits:edits.length,readRepeat:sessions.reduce((s,r)=>s+r.readCount-r.readUnique,0),editRepeat:sessions.reduce((s,r)=>s+r.editCount-r.editUnique,0),
   outside:files.filter(f=>f.scope==='outside_cwd').length,fileSources:{observed:files.filter(f=>f.evidence==='observed').length,static:files.filter(f=>f.evidence==='static').length},
   inputRecords,inputMatched,intentCounts:[...intentCounts].sort((a,b)=>b[1]-a[1]),transitions:[...transitions].sort((a,b)=>b[1]-a[1]),phasePatterns,parentPairs,siblingGroups,verifyGroups,
   verificationRuns:runs.length,repeatRuns:runs.filter(r=>r.repeat).length,failedEditReruns:runs.filter(r=>r.failedEditRerun).length};
}
