import React,{useMemo,useState} from 'react';
import {Button,MenuItem,TextField} from '@mui/material';
import {activityCoverage,activityNames,activityTotals,overlapSignals,parentOverlap,signalTotals,uncachedInput,
 type ActivitySession,type Observation,type Signal,type SignalKind} from './activity-cost';
import {median} from './statistics';
import {FILE_NAMES,INTENT_NAMES} from './work-analysis';
import type {Snapshot} from './snapshot';

const n=(value:number|null)=>value===null?'—':value.toLocaleString('ja-JP',{maximumFractionDigits:2});
const ratio=(value:number,total:number)=>total?`${n(value)} / ${n(total)}（${n(100*value/total)}%）`:'—';
const phaseName=(phase:string)=>activityNames[phase]??phase;
const purposeName=(purpose:string)=>purpose==='missing'?'指示の出典不明・記録なし':INTENT_NAMES[purpose]??purpose;
const purposeOptions=[...Object.keys(INTENT_NAMES),'missing'];
const emptySessions:ActivitySession[]=[];
const emptySignals:ReadonlyMap<string,Signal[]>=new Map();
const formatter=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const outcomeNames={failed:'失敗記録',exit_zero:'終了コード 0',modified:'ファイル変更完了',completed:'完了記録',unknown:'結果不明'};
const operations:Record<string,string>={
 read:'ファイル読込',search:'検索',external_docs:'資料参照',edit:'編集',test:'検証コマンド',build:'ビルド',
 git:'Git',inspection:'情報取得',execution:'コマンド実行',database:'DB 操作',filesystem:'ファイル操作',
 dependency:'依存関係操作',infrastructure:'環境操作',external_tool:'外部ツール',agent:'エージェント連携',
 tool_control:'ツール制御',other:'操作不明',
};
const agentOps:Record<string,string>={spawn:'起動・委譲',wait:'待機',message:'連絡',followup:'追加依頼',status:'状態確認',
 resume:'再開',interrupt:'中断',close:'終了',unknown:'種別不明'};
export const signalDetails:Record<SignalKind,{name:string;fact:string;review:string}>={
 reread:{name:'ファイルの再読込',fact:'間に同じパスの変更記録がない反復参照',review:'読込範囲と用途を行ごとに確認する'},
 guidance:{name:'ルール・設計資料の再取得',fact:'同一のルール、スキル、設計資料などを再参照',review:'指示やスキルに共通の参照先を集約できるか確認する'},
 git:{name:'Git 状態・差分の再確認',fact:'変更系の操作記録を挟まずに同じ起点ディレクトリで Git 状態や差分を反復確認',review:'確認の間に作業ツリーが変わったか確認する'},
 command:{name:'コマンドの再実行',fact:'作業ディレクトリと正規化したコマンド表現が一致',review:'入力や状態が変わったか確認する'},
 retry:{name:'失敗後の再試行',fact:'失敗記録の後に同じコマンドを実行',review:'繰り返し発生するエラーと実行環境を確認する'},
 rework:{name:'変更を挟む再試行',fact:'失敗の後に変更操作を挟んで同じコマンドを実行',review:'失敗を早く検出できる検証手順があるか確認する'},
 context:{name:'連続した情報収集',fact:'同じ工程で読込・検索を含む操作が8行連続',review:'取得範囲を目的や作業分担で絞れるか確認する'},
 delegation:{name:'委譲・調整の操作',fact:'エージェントの起動、待機、連絡などを記録',review:'親子の担当工程と重複を照らし合わせて委譲の粒度を確認する'},
 overlap:{name:'エージェント間の共通参照',fact:'直接の親子または同じ親を持つエージェントが同一パスを参照',review:'両者に必要な参照か、調査結果を共有できるか確認する'},
};
type Navigate=(session:string,phase?:string,line?:number)=>void;
type PurposeMap=ReadonlyMap<string,string[]>;

export function PurposeFilter({value,onChange,id,label='初回指示から推定した目的',empty='すべての目的',exclude}:{
 value:string;onChange:(value:string)=>void;id:string;label?:string;empty?:string;exclude?:string;
}){
 return <TextField className="activity-control" select id={id} label={label} size="small" value={value}
  onChange={e=>onChange(e.target.value)} slotProps={{select:{displayEmpty:true},inputLabel:{shrink:true}}}>
  <MenuItem value="">{empty}</MenuItem>
  {purposeOptions.filter(key=>key!==exclude).map(key=><MenuItem key={key} value={key}>{purposeName(key)}</MenuItem>)}
 </TextField>;
}

function Table({heads,children,label}:{heads:string[];children:React.ReactNode;label:string}){
 return <div className="work-table-scroll" role="region" aria-label={label} tabIndex={0}>
  <table className="activity-table"><thead><tr>{heads.map(head=><th key={head} scope="col">{head}</th>)}</tr></thead><tbody>{children}</tbody></table>
 </div>;
}

function Coverage({totals}:{totals:ReturnType<typeof activityTotals>}){
 const {known,assigned,missing,tokenSum,assignedTokens,classified,operations,context}=activityCoverage(totals);
 return <p className="muted">記録済み総量 {known?n(tokenSum)+' tokens':'—'} · 単一工程に関連付いた総量 {ratio(assignedTokens,tokenSum)}
  <br/>使用量更新 {ratio(assigned,known)} 件（総量欠損 {n(missing)} 件） · 工程を推定した操作 {ratio(classified,operations)} 件（文脈を使用 {n(context)} 件）</p>;
}

function Evidence({signal,id,onSession}:{signal:Signal;id:string;onSession:Navigate}){
 const {anchor,kind,references,targets}=signal;
 return <>
  <span>{signalDetails[kind].fact}</span>
  {targets.length>0&&<details><summary>対象 {n(targets.length)} 件</summary><ul>{targets.map(target=>
   <li key={target}>{kind==='delegation'?agentOps[target]??target:target}</li>)}</ul></details>}
  <div className="activity-refs">
   <Button size="small" onClick={()=>onSession(id,undefined,anchor.line)}>該当操作 #{anchor.line}</Button>
   {anchor.resultLine!==anchor.line&&<small>結果の記録 #{anchor.resultLine}</small>}
   {references.map(ref=>ref.id===id?
    <Button key={ref.line} size="small" onClick={()=>onSession(id,undefined,ref.line)}>先行操作 #{ref.line}</Button>:
    <Button key={ref.id+':'+ref.line} size="small" onClick={()=>onSession(ref.id,undefined,ref.line)}>{ref.id} #{ref.line}</Button>)}
  </div>
 </>;
}

function Bottlenecks({sessions,related,signal,onSignal,onSession}:{
 sessions:ActivitySession[];related:ReadonlyMap<string,Signal[]>;signal?:SignalKind;
 onSignal:(signal?:SignalKind)=>void;onSession:Navigate;
}){
 const totals=useMemo(()=>signalTotals(sessions,related),[sessions,related]);
 const [limit,setLimit]=useState(12);
 const focus=totals.find(row=>row.kind===signal);
 const cases=useMemo(()=>focus?sessions.flatMap(session=>[...session.signals,...(related.get(session.id)??[])]
  .filter(item=>item.kind===signal).map(item=>({id:session.id,item})))
  .sort((a,b)=>Date.parse(b.item.anchor.timestamp)-Date.parse(a.item.anchor.timestamp)):[],[focus,sessions,related,signal]);
 return <section className="panel">
  <h3>改善候補と関連コスト</h3>
  <p className="muted">反復や待機の記録から調べる候補を示します。関連コストは該当操作だけに対応する使用量更新と、計測できた処理時間です。候補の種類をまたぐ同じ操作・使用量があるため、行同士の合計はできません。</p>
  {totals.length?<Table label="改善候補の発生と関連コスト" heads={['候補の種類','発生回数','セッション','関連トークン','処理時間（秒）']}>
   {totals.map(row=><tr key={row.kind} className={row===focus?'activity-selected':undefined}>
    <th scope="row">{signalDetails[row.kind].name}</th>
    <td><Button size="small" aria-expanded={row===focus} aria-label={`${signalDetails[row.kind].name}の根拠を表示（${row.count}件）`}
     onClick={()=>{setLimit(12);onSignal(row===focus?undefined:row.kind)}}>{n(row.count)} 件</Button></td>
    <td>{n(row.ids.size)}</td><td>{n(row.tokens)}{row.eligible>0&&<small className="activity-subvalue">集計できた対応更新 {ratio(row.updates,row.eligible)} 件</small>}</td>
    <td>{n(row.duration===null?null:row.duration/1000)}{row.timed>0&&<small className="activity-subvalue">{n(row.timed)} 行</small>}</td>
   </tr>)}
  </Table>:<p className="empty">選択範囲に改善候補の記録がありません。</p>}
  {focus&&<div className="activity-results">
   <h4>{signalDetails[focus.kind].name}の根拠</h4>
   <p className="muted">{signalDetails[focus.kind].review}。</p>
   <Table label="改善候補の該当操作" heads={['セッション・時刻（JST）','工程の推定','観測した根拠']}>
    {cases.slice(0,limit).map(({id,item})=><tr key={id+':'+item.anchor.line}>
     <th scope="row">{id}<small className="activity-subvalue">{formatter.format(new Date(item.anchor.timestamp))}</small></th>
     <td>{phaseName(item.anchor.phase)}</td><td><Evidence id={id} signal={item} onSession={onSession}/></td>
    </tr>)}
   </Table>
   {cases.length>limit&&<Button size="small" onClick={()=>setLimit(limit+12)}>さらに表示</Button>}
  </div>}
 </section>;
}

export function ActivityCosts({sessions,all,comparisonScope=all,agents,purposes,purpose,comparePurpose='',phase,signal,ready,onPurpose,onComparePurpose,onPhase,onSignal,onSession}:{
 sessions:ActivitySession[];all:ActivitySession[];comparisonScope?:ActivitySession[];agents:Snapshot['agents'];purposes?:PurposeMap;
 purpose:string;comparePurpose?:string;phase?:string;signal?:SignalKind;ready:boolean;
 onPurpose:(purpose:string)=>void;onPhase:(phase?:string)=>void;onSignal:(signal?:SignalKind)=>void;onSession:Navigate;
 onComparePurpose?:(purpose:string)=>void;
}){
 const totals=useMemo(()=>activityTotals(sessions),[sessions]);
 const selected=useMemo(()=>new Set(sessions.map(row=>row.id)),[sessions]);
 const pairs=useMemo(()=>parentOverlap(all,agents,selected),[all,agents,selected]);
 const related=useMemo(()=>overlapSignals(all,agents),[all,agents]);
 const focus=totals.find(row=>row.phase===phase);
 const [limit,setLimit]=useState(15);
 const [pairLimit,setPairLimit]=useState(10);
 const otherPurpose=comparePurpose===purpose?'':comparePurpose;
 const matching=useMemo(()=>purpose&&otherPurpose?comparisonScope.filter(row=>purposes?.get(row.id)?.includes(otherPurpose)):emptySessions,
  [comparisonScope,purposes,purpose,otherPurpose]);
 const other=useMemo(()=>activityTotals(matching),[matching]);
 const byPhase=new Map(other.map(row=>[row.phase,row]));
 const ranked=useMemo(()=>[...(focus?.sessions??[])].sort((a,b)=>
  (focus?.tokenSessions.get(b)??-1)-(focus?.tokenSessions.get(a)??-1)||a.localeCompare(b)),[focus]);
 const tokenSum=activityCoverage(totals).tokenSum;
 return <>
  <section className="panel">
   <h3>目的別の工程コスト</h3>
   <div className="activity-filters">
    <PurposeFilter value={purpose} onChange={onPurpose} id="work-purpose"/>
    {purpose&&purposes&&onComparePurpose&&<PurposeFilter value={otherPurpose} onChange={onComparePurpose} id="compare-work-purpose" label="比較する目的" empty="比較なし" exclude={purpose}/>}
   </div>
   <p className="muted">目的は初回の明示指示から推定します。子に指示の記録がない場合は、親の目的に子の記録も含めます。複数候補のあるセッションは両方の目的に含まれ得ます。</p>
   {!ready&&<p className="analysis-note">工程分析の根拠を追加するには元ログを再収集してください。既存の操作記録からも工程候補を表示します。</p>}
   <Coverage totals={totals}/>
   {purpose&&otherPurpose&&<><strong>比較対象 · {purposeName(otherPurpose)}</strong><Coverage totals={other}/></>}
   {totals.length||other.length?<Table label="工程別の使用量と処理時間" heads={['作業工程（推定）','関連する総トークン','入力・出力（tokens）','計測時間（秒）','セッション',...(purpose&&otherPurpose?[`比較 · ${purposeName(otherPurpose)}`]:[])]}>
    {[...totals,...other.filter(row=>purpose&&otherPurpose&&!totals.some(item=>item.phase===row.phase)).map(row=>({
     ...row,tokens:null,known:0,missing:0,duration:null,timed:0,sessions:new Set<string>(),
    }))].map(row=>{
     const counterpart=byPhase.get(row.phase);
     const updates=row.known+row.missing;
     return <tr key={row.phase} className={row===focus?'activity-selected':undefined}>
      <th scope="row">{phaseName(row.phase)}</th>
      <td>{n(row.tokens)}{row.tokens!==null&&tokenSum>0&&<progress aria-label="記録された総トークンに占める割合" max={tokenSum} value={row.tokens}/>}
       {row.missing>0&&<small className="activity-subvalue">総量欠損 {n(row.missing)} 件</small>}</td>
      <td>{updates>0?<details><summary>内訳</summary>
       <small className="activity-subvalue">キャッシュ読出 {n(row.cached.value)} · {ratio(row.cached.known,updates)} 件</small>
       <small className="activity-subvalue">読出以外の入力 {n(row.uncached.value)} · {ratio(row.uncached.known,updates)} 件</small>
       <small className="activity-subvalue">うちキャッシュ書込 {n(row.cacheWrite.value)} · {ratio(row.cacheWrite.known,updates)} 件</small>
       <small className="activity-subvalue">出力 {n(row.output.value)} · {ratio(row.output.known,updates)} 件</small>
      </details>:'—'}</td>
      <td>{n(row.duration===null?null:row.duration/1000)}{row.observed+row.calls>0&&<small className="activity-subvalue">計測 {ratio(row.timed,row.observed+row.calls)} 件</small>}</td>
      <td>{row.sessions.size?<Button size="small" aria-expanded={row===focus} aria-label={`${phaseName(row.phase)}のセッションを表示（${row.sessions.size}件）`}
       onClick={()=>{setLimit(15);onPhase(row===focus?undefined:row.phase)}}>{n(row.sessions.size)} 件</Button>:'—'}</td>
      {purpose&&otherPurpose&&<td>{n(counterpart?.tokens??null)} tokens
       <small className="activity-subvalue">{n(counterpart?.duration!=null?counterpart.duration/1000:null)} 秒 · {n(counterpart?.sessions.size??0)} セッション</small></td>}
     </tr>;
    })}
   </Table>:<p className="empty">選択範囲に工程や使用量を調べられる記録がありません。</p>}
   <p className="muted">処理時間は計測できたツール時間の合計で、並行処理が重なることがあります。使用量更新は対応する工程に一度だけ集計します。入力の読出以外には、記録元によってキャッシュ書込も含まれます。</p>
   {focus&&<div className="activity-results">
    <h4>{phaseName(focus.phase)}を記録したセッション</h4>
    <ul className="activity-session-list">{ranked.slice(0,limit).map(id=><li key={id}>
     <Button size="small" onClick={()=>onSession(id,focus.phase)}>{id}</Button>
     <span>{focus.tokenSessions.has(id)?n(focus.tokenSessions.get(id)!)+ ' tokens':'使用量不明'} · {n(focus.timeSessions.has(id)?focus.timeSessions.get(id)!/1000:null)} 秒</span>
    </li>)}</ul>
    {limit<ranked.length&&<Button size="small" onClick={()=>setLimit(limit+15)}>さらに表示</Button>}
   </div>}
  </section>
  <Bottlenecks sessions={sessions} related={related} signal={signal} onSignal={onSignal} onSession={onSession}/>
  {pairs.length>0&&<section className="panel">
   <h3>親子エージェントの分担と共通作業</h3>
   <p className="muted">同じ分析範囲にいる直接の親子を比較します。使用量は各セッションの記録分です。委譲や待機の操作に関連する使用量は改善候補で確認できます。</p>
   <Table label="親子の担当工程と重複候補" heads={['親セッション','子セッション','共通の読込パス / 子のパス','共通の検証 / 子の検証']}>
    {pairs.slice(0,pairLimit).map(row=><tr key={row.child}>
     <td><Button size="small" onClick={()=>onSession(row.parent)}>{row.parent}</Button>
      <small className="activity-subvalue">{n(row.parentTokens)} tokens · {row.parentPhases.map(phaseName).join('、')||'工程不明'}</small></td>
     <td><Button size="small" onClick={()=>onSession(row.child)}>{row.child}</Button>
      <small className="activity-subvalue">{row.role&&`${row.role} · `}{n(row.childTokens)} tokens · {row.childPhases.map(phaseName).join('、')||'工程不明'}</small></td>
     <td>{row.reads===null?'—':`${n(row.reads)} / ${n(row.childReads)}`}{row.sharedPaths.length>0&&
      <details><summary>共通パス</summary><ul>{row.sharedPaths.map(path=><li key={path}>{path}</li>)}</ul></details>}</td>
     <td>{row.checks===null?'—':`${n(row.checks)} / ${n(row.childChecks)}`}</td>
    </tr>)}
   </Table>
   {pairLimit<pairs.length&&<Button size="small" onClick={()=>setPairLimit(pairLimit+10)}>さらに表示</Button>}
  </section>}
 </>;
}

function inference(row:Observation){
 const basis=row.basis;
 if(basis.kind==='cue')return `メッセージの手がかり #${basis.line}`;
 if(basis.kind==='nearby')return `直前の工程から推定 #${basis.line}`;
 if(basis.kind==='retry')return `検証失敗と再実行の間の変更 · 失敗 #${basis.line}`;
 if(basis.kind==='between')return `前後で同じ工程を推定 #${basis.before}、#${basis.after}`;
 return basis.kind==='operation'?'操作の種類から推定':'工程を推定する根拠が不足';
}

export function ActivityTimeline({session,purposes,delegatedPurpose,phase,line,reference,onPhase}:{
 session?:ActivitySession;purposes:string[];delegatedPurpose?:string[];phase?:string;line?:number;reference?:Observation;onPhase:(phase?:string)=>void;
}){
 const [limit,setLimit]=useState(30);
 const {phases,inWindow,transitions}=useMemo(()=>{
  const observations=session?.observations??[],markers=session?.markers??[];
  const stages=[...observations,...markers].sort((a,b)=>a.line-b.line);
  return {
   phases:[...new Set([...stages,...(session?.usage??[])].map(row=>row.phase))],
   inWindow:new Set(observations.map(row=>row.line)),
   transitions:stages.filter((row,index)=>row.phase!==stages[index-1]?.phase),
  };
 },[session]);
 const active=phase&&phases.includes(phase)?phase:undefined;
 const timeline=useMemo(()=>{
  const matches=(row:{phase:string})=>!active||row.phase===active;
  const usage=(session?.usage??[]).filter(matches),markers=(session?.markers??[]).filter(matches);
  const observations=new Map((session?.observations??[]).filter(matches).map(row=>[row.line,row]));
  for(const entry of usage)for(const row of entry.evidence)observations.set(row.line,row);
  if(reference)observations.set(reference.line,reference);
  return [
   ...[...observations.values()].map(row=>({line:row.line,timestamp:row.timestamp,observation:row,usage:null,marker:null})),
   ...usage.map(row=>({line:row.row.event_no,timestamp:row.row.timestamp,observation:null,usage:row,marker:null})),
   ...markers.map(row=>({line:row.line,timestamp:row.timestamp,observation:null,usage:null,marker:row})),
  ].sort((a,b)=>a.line-b.line);
 },[session,active,reference]);
 const anchor=timeline.findIndex(row=>row.line===line&&row.observation);
 const start=anchor<0?0:Math.max(0,anchor-5);
 return <section className="panel">
  <h3>工程の推移と操作の根拠</h3>
  <p>目的候補（初回指示から推定） · {purposes.map(purposeName).join('、')||purposeName('missing')}</p>
  {delegatedPurpose&&!delegatedPurpose.includes('missing')&&<p className="muted">集計に使う親セッションの目的 · {delegatedPurpose.map(purposeName).join('、')}</p>}
  {transitions.length>0&&<p className="activity-transitions"><strong>工程の推移</strong> {transitions.slice(0,12).map(row=>
   <span key={row.line}>{phaseName(row.phase)} <small>#{row.line}</small></span>)}{transitions.length>12&&<small>ほか {n(transitions.length-12)} 区間</small>}</p>}
  {phases.length>0&&<TextField className="activity-control" select id="timeline-phase" size="small" label="表示する工程" value={active??''}
   onChange={e=>{setLimit(30);onPhase(e.target.value||undefined)}} slotProps={{select:{displayEmpty:true},inputLabel:{shrink:true}}}>
   <MenuItem value="">すべての工程</MenuItem>{phases.map(key=><MenuItem key={key} value={key}>{phaseName(key)}</MenuItem>)}
  </TextField>}
  {line!==undefined&&anchor<0&&<p className="muted">操作 #{line} は表示範囲外です。</p>}
  {start>0&&<Button size="small" onClick={()=>onPhase(active)}>先頭から表示</Button>}
  {timeline.length?<Table label="工程、操作、対象と使用量の根拠" heads={['ログ行・時刻（JST）','工程と操作・使用量','根拠・対象・結果']}>
   {timeline.slice(start,start+limit).map(({line:rowLine,timestamp,observation:row,usage:entry,marker})=><tr key={rowLine+':'+(row?'activity':marker?'marker':'usage')} className={row&&rowLine===line?'activity-selected':undefined}>
    <th scope="row">#{rowLine} · {formatter.format(new Date(timestamp))}</th>
    <td>{row?<>{phaseName(row.phase)}<small className="activity-subvalue">{row.kinds.map(kind=>operations[kind]??kind).join('、')||'操作種別不明'} · {row.operation||'ツール名不明'}</small>
     {!inWindow.has(row.line)&&<small className="activity-subvalue">関連する根拠（期間外）</small>}</>:
     marker?<>{phaseName(marker.phase)} · 工程の手がかり</>:<>{phaseName(entry!.phase)} · {entry!.row.total_tokens===null?'使用量不明':n(entry!.row.total_tokens)+' tokens'}
      <small className="activity-subvalue">入力読出 {n(entry!.row.cached_input_tokens)} · 他入力 {n(uncachedInput(entry!.row))} · 出力 {n(entry!.row.output_tokens)}</small></>}</td>
    <td>{row?<>{row.observed?'構造化記録':'外側呼出'} · {outcomeNames[row.outcome]}
     {row.exitCode!==null&&row.outcome==='failed'&&`（終了コード ${row.exitCode}）`}
     {row.resultLine!==row.line&&` · 結果 #${row.resultLine}`}
     {row.duration!==null&&` · ${n(row.duration/1000)} 秒`}
     <small className="activity-subvalue">{inference(row)}</small>
     {row.git.length>0&&<small className="activity-subvalue">Git · {row.git.join('、')}</small>}
     {row.workdir&&<small className="activity-subvalue">起点ディレクトリ · {row.workdir}</small>}
     {row.coordination.length>0&&<small className="activity-subvalue">{row.coordination.map(op=>agentOps[op]??op).join('、')}</small>}
     {row.agentTargets.length>0&&<small className="activity-subvalue">対象エージェント · {row.agentTargets.join('、')}</small>}
     {row.files.length>0&&<details open={rowLine===line||undefined}><summary>対象パス {n(row.files.length)} 件</summary>
      <ul>{row.files.map(file=><li key={file.operation+file.path}>{file.operation==='read'?'参照':'変更'} · {file.path} · {FILE_NAMES[file.category]??file.category} · {row.operation==='CommandExecution'||file.evidence==='static'?'静的識別':'構造化記録'}</li>)}</ul>
     </details>}</>:marker?'メッセージの語句から推定':<>
      {entry!.method==='codex_window'?'ログ順から関連付け（推定）':entry!.method==='assistant_response'?'応答 ID で関連付け':'関連付けに必要な根拠が不足'}
      {entry!.phase==='unknown_use'&&<small className="activity-subvalue">対応先に工程を識別できない操作を含みます</small>}
      {entry!.evidence.length>0&&<small className="activity-subvalue">操作の根拠 {entry!.evidence.map(row=>'#'+row.line).join('、')}</small>}
     </>}</td>
   </tr>)}
  </Table>:<p className="empty">選択範囲に工程や使用量を調べられる記録がありません。</p>}
  {start+limit<timeline.length&&<Button size="small" onClick={()=>setLimit(limit+30)}>さらに表示</Button>}
 </section>;
}

function periodMeasures(totals:ReturnType<typeof activityTotals>,sessions:ActivitySession[]){
 const partial=new Set(sessions.filter(row=>row.usage.some(entry=>entry.row.total_tokens===null)).map(row=>row.id));
 return new Map(totals.map(row=>{
  const values=[...row.tokenSessions].filter(([id])=>!partial.has(id));
  const times=[...row.timeSessions.values()];
  return [row.phase,{value:values.length?median(values.map(([,v])=>v)):null,ids:new Set(values.map(([id])=>id)),
   duration:times.length?median(times)/1000:null,timeIds:new Set(row.timeSessions.keys())}];
 }));
}

export function ActivityPeriod({a=emptySessions,b=emptySessions,relatedA=emptySignals,relatedB=emptySignals,purpose,onPurpose,onCohort,onSignal}:{
 a?:ActivitySession[];b?:ActivitySession[];relatedA?:ReadonlyMap<string,Signal[]>;relatedB?:ReadonlyMap<string,Signal[]>;
 purpose:string;onPurpose:(purpose:string)=>void;
 onCohort:(side:'A'|'B',phase:string,ids:ReadonlySet<string>)=>void;
 onSignal?:(side:'A'|'B',kind:SignalKind,ids:ReadonlySet<string>)=>void;
}){
 const totalsA=useMemo(()=>activityTotals(a),[a]),totalsB=useMemo(()=>activityTotals(b),[b]);
 const left=useMemo(()=>periodMeasures(totalsA,a),[totalsA,a]),right=useMemo(()=>periodMeasures(totalsB,b),[totalsB,b]);
 const phases=[...new Set([...left.keys(),...right.keys()])];
 const signalsA=useMemo(()=>signalTotals(a,relatedA),[a,relatedA]),signalsB=useMemo(()=>signalTotals(b,relatedB),[b,relatedB]);
 const kinds=[...new Set([...signalsA,...signalsB].map(row=>row.kind))];
 const denominatorA=a.filter(row=>row.observations.length).length,denominatorB=b.filter(row=>row.observations.length).length;
 return <section className="panel">
  <h3>工程コストと改善候補の期間比較</h3>
  <PurposeFilter value={purpose} onChange={onPurpose} id="period-purpose"/>
  <p className="muted">各期間に全観測範囲が収まるセッションを使います。トークンの中央値は総量欠損のないセッション、時間の中央値は該当工程の計測があるセッションが対象です。</p>
  <div className="activity-period-coverage"><div><strong>A 基準期間</strong><Coverage totals={totalsA}/></div><div><strong>B 比較期間</strong><Coverage totals={totalsB}/></div></div>
  {phases.length?<Table label="期間ごとの工程コスト" heads={['工程（推定）','A トークン中央値 / 件数','B トークン中央値 / 件数','差 B−A（tokens）','A 時間中央値（秒）/ 件数','B 時間中央値（秒）/ 件数']}>
   {phases.map(phase=>{
    const before=left.get(phase),after=right.get(phase);
    const tokens=(side:'A'|'B',row:typeof before)=><>{n(row?.value??null)} / {row?.ids.size?<Button size="small" aria-label={`期間 ${side}の${phaseName(phase)}を調べる（${row.ids.size}件）`}
     onClick={()=>onCohort(side,phase,row.ids)}>{n(row.ids.size)}</Button>:'—'}</>;
    const time=(side:'A'|'B',row:typeof before)=><>{n(row?.duration??null)} / {row?.timeIds.size?<Button size="small"
     aria-label={`期間 ${side}の${phaseName(phase)}で時間を計測したセッション（${row.timeIds.size}件）`}
     onClick={()=>onCohort(side,phase,row.timeIds)}>{n(row.timeIds.size)}</Button>:'—'}</>;
    return <tr key={phase}><th scope="row">{phaseName(phase)}</th><td>{tokens('A',before)}</td><td>{tokens('B',after)}</td>
     <td>{n(before?.value!=null&&after?.value!=null?after.value-before.value:null)}</td>
     <td>{time('A',before)}</td><td>{time('B',after)}</td></tr>;
   })}
  </Table>:<p className="empty">比較できる工程・使用量の記録がありません。</p>}
  {kinds.length>0&&<>
   <h4>改善候補の観測頻度</h4>
   <p className="muted">分母は操作を記録したセッション数です。ソースや捕捉率の違いが、頻度と関連コストに影響します。</p>
   <Table label="期間ごとの改善候補" heads={['改善候補','A 発生セッション / 分母','B 発生セッション / 分母','A 関連トークン','B 関連トークン']}>
    {kinds.map(kind=>{
     const before=signalsA.find(row=>row.kind===kind),after=signalsB.find(row=>row.kind===kind);
     const frequency=(side:'A'|'B',row:typeof before,denominator:number)=>row?.ids.size&&onSignal?
      <Button size="small" onClick={()=>onSignal(side,kind,row.ids)}>{ratio(row.ids.size,denominator)}</Button>:ratio(0,denominator);
     return <tr key={kind}><th scope="row">{signalDetails[kind].name}</th>
      <td>{frequency('A',before,denominatorA)}{before&&<small className="activity-subvalue">発生 {n(before.count)} 回</small>}</td>
      <td>{frequency('B',after,denominatorB)}{after&&<small className="activity-subvalue">発生 {n(after.count)} 回</small>}</td>
      <td>{n(before?.tokens??null)}</td><td>{n(after?.tokens??null)}</td></tr>;
    })}
   </Table>
  </>}
 </section>;
}
