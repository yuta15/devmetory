import React,{useMemo} from 'react';
import {pearson,spearman} from './statistics';
import {Button} from '@mui/material';
import {SimpleBarChart} from './charts';
import {operationName,type Action} from './behavior-analysis';
import type {Metrics} from './analysis-api';
import type {Agent} from './activity';

type BehaviorProps={
 actions:Action[];
 operations?:Metrics['operations'];
 agents:Agent[];
 covered:number;
 totals:Record<string,number>;
 diagnosticsOnly?:boolean;
 showFileList?:boolean;
 references?:React.ReactNode;
 onSelectKind?:(kind:string)=>void;
};
export function Behavior({actions,operations:summary,agents,covered,totals,diagnosticsOnly=false,showFileList=true,references,onSelectKind}:BehaviorProps){
 const data=useMemo(()=>{
  const counts=new Map<string,number>();
  const files=new Map<string,{count:number;ids:Set<string>}>();
  const pathsBySession=new Map<string,Set<string>>();
  if(!diagnosticsOnly)for(const row of actions){
   counts.set(row.kind,(counts.get(row.kind)??0)+1);
   if(row.kind!=='read_file'||!row.target)continue;
   const file=files.get(row.target)??{count:0,ids:new Set<string>()};
   file.count++;
   file.ids.add(row.session_id);
   files.set(row.target,file);
   const paths=pathsBySession.get(row.session_id)??new Set<string>();
   paths.add(row.target);
   pathsBySession.set(row.session_id,paths);
  }
  const pairs=agents.flatMap(agent=>{
   if(!agent.parent_id)return [];
   const parent=pathsBySession.get(agent.parent_id),child=pathsBySession.get(agent.session_id);
   if(!parent||!child)return [];
   const common=[...child].filter(path=>parent.has(path)).length;
   return [{id:agent.session_id,parent:agent.parent_id,common,ratio:common/child.size*100,jaccard:common/new Set([...parent,...child]).size*100}];
  });
  return {counts,files:[...files].sort((a,b)=>b[1].count-a[1].count),pairs};
 },[actions,agents,diagnosticsOnly]);
 if(diagnosticsOnly)return <Diagnostics actions={actions}/>;
 if(!actions.length)return <><section className="panel"><p>選択条件に該当する行動記録がありません。</p></section>{references}</>;
 const operations=(summary??[]).map(row=>({...row,label:operationName(row.kind)}));
 const reported=data.counts.get('tool_call')??0;
 const identified=data.counts.get('classified_tool')??0;
 const selectLabel=(label:string)=>{
  const operation=operations.find(operation=>operation.label===label);
  if(operation?.count)onSelectKind?.(operation.kind);
 };
 return <>
  <section className="panel">
   <h3>行動分析</h3>
   <p className="muted">解析済み {covered.toLocaleString()} セッション。構造化完了イベントを優先し、旧ログは静的識別。構成比の分母は複合コマンドからの複数操作と未分類を含む全操作です。</p>
   <p>外側ツール呼出の識別率 {reported?(100*identified/reported).toFixed(1)+'%':'—'}（操作を1件以上識別した呼出の割合）</p>
   <p>読込対象 {covered?data.files.length:'—'} 種類</p>
   <SimpleBarChart data={operations.map(({label,count})=>({key:label,group:'操作数',value:count}))}
    options={{horizontal:true,height:Math.max(520,operations.length*27),unit:'件数'}} onPoint={onSelectKind&&selectLabel}/>
   <details><summary>操作種別の件数からセッションを調べる</summary>
    <table><thead><tr><th>操作種別</th><th>件数</th><th>構成比</th></tr></thead><tbody>{operations.map(({kind,label,count,share})=><tr key={kind}>
     <td>{label}</td><td>{onSelectKind&&count>0?<Button size="small" aria-label={`${label}を記録したセッションを開く`} onClick={()=>onSelectKind(kind)}>{count.toLocaleString()}</Button>:count.toLocaleString()}</td><td>{(share*100).toFixed(1)}%</td>
    </tr>)}</tbody></table>
   </details>
   <p>内部ツール参照数：{(data.counts.get('inner_tool')??0).toLocaleString()}</p>
  </section>
  {references}
  <AgentOperations actions={actions}/>
  <section className="panel"><h3>構造化イベントの実行結果</h3><p>重複を除いた完了イベントのみ。記録時間は並行処理の重複を含みます。</p>
   <table><thead><tr><th>イベント</th><th>観測数</th><th>completed</th><th>failed</th><th>記録時間合計 (秒)</th></tr></thead><tbody>
    {[...new Set(actions.filter(row=>row.kind==='observed_event').map(row=>row.target))].map(target=>{
     const events=actions.filter(row=>row.target===target);
     const outcome=events.some(row=>row.kind==='observed_completed'||row.kind==='observed_failed');
     const duration=events.filter(row=>row.kind==='duration_ms');
     return <tr key={target}><td>{target}</td>{['observed_event','observed_completed','observed_failed'].map(kind=><td key={kind}>
      {kind==='observed_event'||outcome?events.filter(row=>row.kind===kind).length.toLocaleString():'—'}
     </td>)}<td>{duration.length?(duration.reduce((total,row)=>total+(row.amount??0),0)/1000).toFixed(1):'—'}</td></tr>;
    })}
   </tbody></table>
  </section>
  <Details actions={actions} totals={totals}/>
  {showFileList&&<section className="panel"><h3>読込対象の上位30件</h3>
   <table><thead><tr><th>パス</th><th>回数</th><th>セッション数</th></tr></thead><tbody>{data.files.slice(0,30).map(([path,file])=><tr key={path}>
    <td style={{overflowWrap:'anywhere'}}>{path}</td><td>{file.count.toLocaleString()}</td><td>{file.ids.size}</td>
   </tr>)}</tbody></table>
  </section>}
  <section className="panel"><h3>親子間の読込重複</h3><p>両方の読込対象が識別できた親子のみ。子の読込対象に占める共通割合とJaccard類似度。</p>
   <table><thead><tr><th>親</th><th>子</th><th>共通数</th><th>子の共通割合</th><th>Jaccard</th></tr></thead><tbody>{data.pairs.map(pair=><tr key={pair.id}>
    <td>{pair.parent.slice(0,12)}</td><td>{pair.id.slice(0,12)}</td><td>{pair.common}</td><td>{pair.ratio.toFixed(1)}%</td><td>{pair.jaccard.toFixed(1)}%</td>
   </tr>)}</tbody></table>{!data.pairs.length&&<p>比較可能な親子記録なし</p>}
  </section>
 </>;
}

function Details({actions,totals}:{actions:Action[],totals:Record<string,number>}){
 const d=useMemo(()=>{const by=new Map<string,Action[]>();for(const a of actions){if(!by.has(a.session_id))by.set(a.session_id,[]);by.get(a.session_id)!.push(a)}
 const sessions=[...by].map(([id,rows])=>{const r=rows.filter(a=>a.kind==='read_file'&&a.target),unique=new Set(r.map(a=>a.target));const first=rows.filter(a=>a.kind==='edit').sort((a,b)=>a.line_no-b.line_no)[0];const before=first?rows.filter(a=>a.line_no<first.line_no):[];return {id,reads:rows.filter(a=>a.kind==='read').length,searches:rows.filter(a=>a.kind==='search').length,total:totals[id],paths:r.length,unique:unique.size,first:first?.line_no,beforeRead:before.filter(a=>a.kind==='read').length,beforeSearch:before.filter(a=>a.kind==='search').length}});
 const rank=(kind:string)=>{const m=new Map<string,number>();for(const a of actions)if(a.kind===kind&&a.target)m.set(a.target,(m.get(a.target)??0)+1);return [...m].sort((a,b)=>b[1]-a[1])};return {sessions,git:rank('git_detail'),unknown:rank('unknown_detail'),global:new Set(actions.filter(a=>a.kind==='read_file').map(a=>a.target)).size}},[actions,totals]);
 const paths=d.sessions.reduce((s,a)=>s+a.paths,0),unique=d.sessions.reduce((s,a)=>s+a.unique,0);const pct=(n:number,b:number)=>b?(100*n/b).toFixed(1)+'%':'—';const valid=d.sessions.filter(a=>Number.isFinite(a.total));const fmt=(n:number|null)=>n==null?'—':n.toFixed(3);
 return <><section className="panel"><h3>Git操作の内訳</h3><SimpleBarChart data={d.git.map(([key,value])=>({key,value,group:'Git操作'}))} options={{horizontal:true,height:Math.max(240,d.git.length*30)+'px',axes:{left:{title:'件数'},bottom:{}}}}/></section><section className="panel"><h3>読込重複の分解</h3><p>セッション内再出現率：{pct(paths-unique,paths)}（{paths-unique} / {paths}）</p><p>セッション間のパス再出現率：{pct(unique-d.global,unique)}（{unique-d.global} / {unique}）</p><p className="muted">各セッション内のユニークパスを分母にしたセッション間指標。親子間も含むため、下部の親子比較とは独立ではありません。</p></section><section className="panel"><h3>初回変更前の行動</h3><p className="muted">選択期間内の初回変更記録より前のログ行のみ。同一ログ行の並列・複合操作は順序不明として除外。</p><table><thead><tr><th>セッション</th><th>読込</th><th>検索</th></tr></thead><tbody>{d.sessions.filter(a=>a.first!=null).map(a=><tr key={a.id}><td>{a.id.slice(0,12)}</td><td>{a.beforeRead}</td><td>{a.beforeSearch}</td></tr>)}</tbody></table></section><section className="panel"><h3>行動と総トークンの相関</h3><p>セッション単位、選択期間の使用量記録分。相関は因果を示しません。</p><table><thead><tr><th>指標</th><th>n</th><th>Pearson</th><th>Spearman</th></tr></thead><tbody>{(['reads','searches'] as const).map(k=><tr key={k}><td>{k==='reads'?'読込':'検索'}</td><td>{valid.length}</td><td>{fmt(pearson(valid.map(a=>a[k]),valid.map(a=>a.total)))}</td><td>{fmt(spearman(valid.map(a=>a[k]),valid.map(a=>a.total)))}</td></tr>)}</tbody></table></section></>;
}

function Diagnostics({actions}:{actions:Action[]}){const counts=new Map<string,number>();for(const a of actions)if(a.kind==='unknown_detail'&&a.target)counts.set(a.target,(counts.get(a.target)??0)+1);return <><ClassificationCoverage actions={actions}/><AgentOperations actions={actions}/><section className="panel"><h3>未分類ツールの内訳</h3><table><thead><tr><th>ツール名</th><th>件数</th></tr></thead><tbody>{[...new Set(actions.filter(e=>e.kind==='unclassified_tool').map(e=>e.target))].map(n=><tr key={n}><td>{n}</td><td>{actions.filter(e=>e.kind==='unclassified_tool'&&e.target===n).length}</td></tr>)}</tbody></table></section><section className="panel"><h3>未分類の診断</h3><table><thead><tr><th>コマンド・理由</th><th>件数</th></tr></thead><tbody>{[...counts].sort((a,b)=>b[1]-a[1]).map(([k,v])=><tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table></section></>}
const operationLabels:Record<string,string>={spawn:'起動',message:'通信・入力',wait:'待機',followup:'追加タスク',resume:'再開',status:'状態確認',interrupt:'中断',close:'終了',unknown:'未特定'};
function AgentOperations({actions}:{actions:Action[]}){
 const data=useMemo(()=>{const m=new Map<string,number>();for(const a of actions){if(a.target)m.set(a.kind+':'+a.target,(m.get(a.kind+':'+a.target)??0)+1)}return m},[actions]);
 const types=['agent_request','agent_inner_reference','agent_observed'];
 const count=(k:string,v:string)=>data.get(k+':'+v)??0;
 const present=(k:string)=>actions.some(a=>a.kind===k);
 const raw=(kind:string)=>[...data].filter(([k])=>k.startsWith(kind+':')).map(([k,v])=>[k.slice(kind.length+1),v] as const).sort((a,b)=>b[1]-a[1]);
 return <section className="panel"><h3>エージェント操作</h3><p className="muted">直接呼出、ラッパー内の静的参照、構造化完了イベントは異なる計測単位です。足し合わせません。記録のない列は「—」。</p><table><thead><tr><th>操作</th><th>直接呼出</th><th>内部参照</th><th>完了イベント</th></tr></thead><tbody>{Object.entries(operationLabels).map(([key,label])=><tr key={key}><td>{label}</td>{types.map(k=><td key={k}>{present(k)?count(k,key).toLocaleString():'—'}</td>)}</tr>)}</tbody></table><details><summary>元ログの種別（分類の確認用）</summary>{[['collab_tool','CollabAgentToolCall.tool'],['agent_lifecycle','SubAgentActivity.kind']].map(([kind,label])=><div key={kind}><h4>{label}</h4><table><thead><tr><th>記録値</th><th>件数</th></tr></thead><tbody>{raw(kind).map(([key,value])=><tr key={key}><td>{key}</td><td>{value.toLocaleString()}</td></tr>)}</tbody></table>{!raw(kind).length&&<p>記録なし</p>}</div>)}</details></section>;
}
function ClassificationCoverage({actions}:{actions:Action[]}){
 const m=new Map<string,number>();
 for(const a of actions)if(a.kind==='command_classification'&&a.target)m.set(a.target,(m.get(a.target)??0)+1);
 const total=[...m.values()].reduce((s,n)=>s+n,0);
 return <section className="panel"><h3>完了コマンドの分類状況</h3><p className="muted">CommandExecution 単位の識別状況。外側ツール呼出の識別率とは別の指標で、分類の正答率ではありません。</p>{total?<table><thead><tr><th>分類状況</th><th>件数</th><th>割合</th></tr></thead><tbody>{[['classified','全操作を識別'],['partial','一部のみ識別'],['unknown','未分類']].map(([key,label])=><tr key={key}><td>{label}</td><td>{(m.get(key)??0).toLocaleString()}</td><td>{(100*(m.get(key)??0)/total).toFixed(1)}%</td></tr>)}</tbody></table>:<p>対象の完了コマンド記録なし</p>}</section>;
}
