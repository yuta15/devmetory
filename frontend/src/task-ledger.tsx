import React,{useEffect,useMemo,useState,type ReactNode} from 'react';
import {Alert,Button,Table,TableBody,TableCell,TableContainer,TableHead,TablePagination,TableRow,TextField,ToggleButton,ToggleButtonGroup} from '@mui/material';
import {loadLogEvidence,type LogEvidence,type Scope,type DashboardMetrics} from './analysis-api';
import {defaultTaskFilter,type TaskFilter,type TaskRef} from './analysis-context';
import {operationName} from './behavior-analysis';
import {Chart} from './charts';

const format=(value:number|null,digits=0)=>value===null?'不明':value.toLocaleString('ja-JP',{maximumFractionDigits:digits});
const jst=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'medium',timeStyle:'medium',hourCycle:'h23'});
const stamp=(value:number|null)=>value===null?'不明':jst.format(value);
const pageSize=10;
const periodNames={half:'半年',month:'月次',week:'週次'} as const;
type Period=keyof typeof periodNames;
type OverviewData=NonNullable<DashboardMetrics['taskOverview']>;
type SeriesPoint={key:string;group:string;value:number|null};

function Cards({items}:{items:{label:string;value:string;note?:string}[]}){
 return <dl className="ledger-cards">{items.map(({label,value,note})=><div className="panel" key={label}>
  <dt>{label}</dt><dd className="ledger-value">{value}</dd>{note&&<dd className="muted">{note}</dd>}
 </div>)}</dl>;
}

function LedgerChart({title,data,unit,kind='bar',stack=false,horizontal=false,overlay=false,period,counts,empty='対象の記録がありません。'}:{
 title:string;data:SeriesPoint[];unit:string;kind?:'bar'|'line';stack?:boolean;horizontal?:boolean;overlay?:boolean;
 period?:ReactNode;counts?:Record<string,number|string>;empty?:string;
}){
 const options=useMemo(()=>({horizontal,trendOverlay:overlay,unit,axes:{left:{title:unit}},
  height:horizontal?Math.max(220,new Set(data.map(row=>row.key)).size*25+80):310,
  tooltip:counts?{formatter:(rows:{axisValue:string;seriesName:string;value:number|null}[])=>{
   if(!Array.isArray(rows)||!rows.length)return '';
   const key=rows[0].axisValue,coverage=counts[key];
   return [key,...rows.map(row=>row.seriesName+'  '+format(row.value??null,2)),
    ...(coverage===undefined?[]:[typeof coverage==='number'?'対象 '+format(coverage)+' 件':coverage])].join('\n');
  }}:undefined,
 }),[counts,data,horizontal,overlay,unit]);
 return <section className="panel ledger-chart">
  <h2>{title}</h2>{period}
  {data.some(row=>row.value!==null)?<div role="img" aria-label={title}><Chart data={data} options={options} kind={kind} stack={stack}/></div>:
   <p className="muted">{empty}</p>}
 </section>;
}

function OverviewTrend({title,data,metric}:{title:string;data:OverviewData['trends'];metric:'usage'|'tokens'|'duration'|'reads'}){
 const [period,setPeriod]=useState<Period>('week');
 const {range,rows}=data[period];
 const series=useMemo(()=>rows.flatMap(row=>{
  if(metric==='usage')return [{key:row.key,group:'総消費',value:row.usage.total}];
  const item=row[metric];
  return [{key:row.key,group:'平均',value:item.average},
   ...('median' in item?[{key:row.key,group:'中央値',value:item.median},{key:row.key,group:'P95',value:item.p95}]:[])];
 }),[rows,metric]);
 const counts=useMemo(()=>Object.fromEntries(rows.map(row=>[row.key,metric==='usage'?
  `集計 ${format(row.usage.totalCount)} / ${format(row.usage.updates)} 使用量記録`:
  `集計 ${format(row[metric].count)} / ${format(row.completed)} 完了タスク`])),[metric,rows]);
 return <LedgerChart title={title} data={series} counts={counts} unit={metric==='duration'?'秒':metric==='reads'?'件':'トークン'}
  kind={metric==='usage'?'bar':'line'} overlay={metric==='usage'} period={<div className="ledger-period">
   <ToggleButtonGroup exclusive size="small" aria-label={title+'の表示期間'} value={period}
    onChange={(_,value:Period|null)=>{if(value)setPeriod(value)}}>
    {(Object.keys(periodNames) as Period[]).map(value=><ToggleButton key={value} value={value}>{periodNames[value]}</ToggleButton>)}
   </ToggleButtonGroup>
   <span className="muted">{range.start} 〜 {range.end}（JST）</span>
  </div>}/>;
}

export function TaskOverview({data}:{data:OverviewData}){
 const {usage,completed,averageTokens,averageDuration,tokenTasks,trends}=data;
 return <>
  <Cards items={[
   {label:'完了タスク数',value:format(completed)+' 件'},
   {label:'総消費トークン',value:format(usage.total),note:`集計 ${format(usage.totalCount)} / ${format(usage.updates)} 使用量記録`},
   {label:'総入力 / 総出力トークン',value:format(usage.input)+' / '+format(usage.output),
    note:`入力 ${format(usage.inputCount)} 件 / 出力 ${format(usage.outputCount)} 件（記録全 ${format(usage.updates)} 件）`},
   {label:'タスクあたりの平均消費トークン',value:format(averageTokens,1),note:`集計 ${format(tokenTasks)} / ${format(completed)} 完了タスク`},
   {label:'タスクあたりの平均実行時間',value:averageDuration===null?'不明':format(averageDuration,2)+' 秒',note:`完了タスク ${format(completed)} 件`},
  ]}/>
  <p className="muted">カードは選択期間、各グラフは終了日を基準とします。使用量は記録日時、タスクの統計は開始日で集計します。</p>
  <div className="ledger-grid">
   <OverviewTrend title="総消費トークン推移" data={trends} metric="usage"/>
   <OverviewTrend title="タスクあたりの消費トークン" data={trends} metric="tokens"/>
   <OverviewTrend title="タスクあたりの実行時間" data={trends} metric="duration"/>
   <OverviewTrend title="タスクあたりの平均ファイル読込回数" data={trends} metric="reads"/>
  </div>
 </>;
}

function DataTable({title,headers,rows,count,page,onPage,empty='対象の記録がありません。',busy=false,idColumns=false}:{
 title:string;headers:string[];rows:{key:string;cells:ReactNode[]}[];count:number;page:number;
 onPage:(page:number)=>void;empty?:string;busy?:boolean;idColumns?:boolean;
}){
 const align=(index:number)=>idColumns||index===0?'left':'right';
 return <section className="panel ledger-results" aria-busy={busy||undefined}>
  <h2>{title}</h2>
  <TableContainer className="ledger-table"><Table size="small" aria-label={title} className={idColumns?'ledger-id-table':undefined}>
   <TableHead><TableRow>{headers.map((label,i)=><TableCell key={label} align={align(i)}>{label}</TableCell>)}</TableRow></TableHead>
   <TableBody>{rows.length?rows.map(({key,cells})=><TableRow key={key}>
    {cells.map((cell,i)=><TableCell key={i} align={align(i)}>{cell}</TableCell>)}
   </TableRow>):<TableRow><TableCell colSpan={headers.length}>{empty}</TableCell></TableRow>}</TableBody>
  </Table></TableContainer>
  <TablePagination component="div" className="ledger-pagination" count={count} page={page} rowsPerPage={pageSize}
   rowsPerPageOptions={[pageSize]} disabled={busy} onPageChange={(_,next)=>onPage(next)}
   labelDisplayedRows={({from,to,count})=>`${format(from)}–${format(to)} / ${format(count)} 件`}
   getItemAriaLabel={type=>type==='previous'?'前の10件':'次の10件'}/>
 </section>;
}

export function TaskList({data,filter,onFilter,onTask,busy=false}:{
 data:DashboardMetrics['taskList']|undefined;filter:TaskFilter|undefined;onFilter:(filter:TaskFilter)=>void;
 onTask:(task:TaskRef)=>void;busy?:boolean;
}){
 const applied=filter??defaultTaskFilter;
 const [session,setSession]=useState(applied.session),[taskId,setTaskId]=useState(applied.taskId);
 const [min,setMin]=useState(applied.min?.toString()??''),[max,setMax]=useState(applied.max?.toString()??'');
 const [startAt,setStartAt]=useState(applied.startAt),[endAt,setEndAt]=useState(applied.endAt);
 const invalidTime=Boolean(startAt&&endAt&&endAt<startAt);
 const lower=min===''?null:Number(min),upper=max===''?null:Number(max);
 const invalid=[lower,upper].some(value=>value!==null&&(!Number.isSafeInteger(value)||value<0))||
  (lower!==null&&upper!==null&&lower>upper);
 return <>
  <form className="filters ledger-filters" aria-label="タスクの絞り込み" onSubmit={event=>{
   event.preventDefault();
   if(!invalid&&!invalidTime)onFilter({session,taskId,min:lower,max:upper,startAt,endAt,page:0});
  }}>
   <div className="ledger-filter-fields">
    <TextField id="task-id" size="small" fullWidth label="タスクID" value={taskId} onChange={event=>setTaskId(event.target.value)}/>
    <TextField id="task-session-id" size="small" fullWidth label="セッションID" value={session} onChange={event=>setSession(event.target.value)}/>
    <TextField id="task-token-min" size="small" fullWidth type="number" label="消費トークン下限" value={min} slotProps={{inputLabel:{shrink:true}}}
     onChange={event=>setMin(event.target.value)}/>
    <TextField id="task-token-max" size="small" fullWidth type="number" label="消費トークン上限" value={max} slotProps={{inputLabel:{shrink:true}}}
     onChange={event=>setMax(event.target.value)}/>
    <TextField id="task-start-min" className="ledger-datetime" size="small" fullWidth type="datetime-local"
     label="開始日時の下限（JST）" value={startAt} slotProps={{inputLabel:{shrink:true}}}
     onChange={event=>setStartAt(event.target.value)}/>
    <TextField id="task-start-max" className="ledger-datetime" size="small" fullWidth type="datetime-local"
     label="開始日時の上限（JST）" value={endAt} slotProps={{inputLabel:{shrink:true}}}
     onChange={event=>setEndAt(event.target.value)}/>
   </div>
   {invalid&&<Alert severity="info">トークン範囲は0以上の整数で、上限を下限以上に指定してください。</Alert>}
   {invalidTime&&<Alert severity="info">開始日時の上限は下限以降を指定してください。</Alert>}
   <div className="ledger-filter-actions">
    <Button type="submit" variant="outlined" disabled={invalid||invalidTime||busy}>絞り込む</Button>
   </div>
  </form>
  <p className="muted">開始日の範囲と開始日時の範囲は、どちらも JST で適用します。境界を記録した Codex のメインセッションを表示します。</p>
  <DataTable title="タスク検索結果" headers={['タスクID','セッションID']} idColumns busy={busy}
   empty={busy?'集計中…':'対象の記録がありません。'} rows={(data?.items??[]).map(row=>({
   key:JSON.stringify([row.id,row.line]),cells:[
    <Button size="small" className="ledger-task-id" disabled={busy} onClick={()=>onTask({id:row.id,line:row.line})}>{row.taskId}</Button>,
    <code>{row.sessionId}</code>,
   ],
  }))} count={data?.count??0} page={data?.page??0} onPage={page=>onFilter({...applied,page})}/>
 </>;
}

type EvidenceQuery={version:string;scope:Scope};
function useEvidence(query:EvidenceQuery|undefined,page:number){
 const [result,setResult]=useState<{query:EvidenceQuery;page:number;data?:LogEvidence;error?:boolean}>();
 useEffect(()=>{
  if(!query)return;
  const controller=new AbortController();
  loadLogEvidence(query.version,query.scope,page,controller.signal).then(data=>{
   if(!controller.signal.aborted)setResult({query,page,data});
  }).catch(()=>{
   if(!controller.signal.aborted)setResult({query,page,error:true});
  });
  return ()=>controller.abort();
 },[query,page]);
 return result?.query===query&&result?.page===page?result:undefined;
}
function Commands({evidence,onPage}:{evidence:ReturnType<typeof useEvidence>;onPage:(page:number)=>void}){
 const data=evidence?.data;
 return <>
  <DataTable title="コマンド実行一覧" headers={['コマンド','実行回数']}
   rows={(data?.commands??[]).map(row=>({key:row.command,cells:[<code>{row.command}</code>,format(row.count)]}))}
   count={data?.count??0} page={data?.page??0} onPage={onPage}
   empty={evidence?.error?'元ログを読み込めませんでした。':data?'取得できるコマンド実行記録がありません。':'元ログを確認中…'}/>
  {!!data?.unavailable&&<p className="muted">公開時点と同じ元ログを確認できないセッション {format(data.unavailable)} 件の本文を省いています。</p>}
 </>;
}

type OperationsData=NonNullable<DashboardMetrics['operationLedger']>;
type DetailData=NonNullable<DashboardMetrics['taskLedger']>;
function FileTable({files,edit=false,coverage=true}:{files:DetailData['files'];edit?:boolean;coverage?:boolean}){
 const [page,setPage]=useState(0);
 const current=Math.min(page,Math.max(0,Math.ceil(files.length/pageSize)-1));
 return <>
  <DataTable title={edit?'ファイル操作一覧':'読込ファイル一覧'} headers={['ファイルパス','読込回数','読込データ量',...(edit?['変更回数']:[])]}
   rows={files.slice(current*pageSize,(current+1)*pageSize).map(row=>({
    key:row.path,cells:[<code>{row.path}</code>,format(row.reads),
     row.reads===0?'—':row.bytes===null?'不明':`${format(row.bytes)} B${row.measured<row.reads?`（${format(row.measured)}/${format(row.reads)} 件）`:''}`,
     ...(edit?[format(row.edits)]:[])],
   }))} count={files.length} page={current} onPage={setPage}
   empty={coverage?'対象のファイル記録がありません。':'ファイル操作の取得範囲を確認できません。'}/>
  <p className="muted">読込データ量は、単一ファイルに対応付けられたログ出力の UTF-8 バイト数です。</p>
 </>;
}
function OperationChart({rows}:{rows:DetailData['operations']}){
 const data=useMemo(()=>rows.map(row=>({key:operationName(row.kind),group:'実行回数',value:row.count})),[rows]);
 return <LedgerChart title="操作別実行回数" data={data} unit="回" horizontal/>;
}

export function TaskLedgerDetail({data,query}:{data:DetailData;query:EvidenceQuery|undefined}){
 const [commandsPage,setCommandsPage]=useState(0);
 const evidence=useEvidence(query,commandsPage);
 const requests=useMemo(()=>data.inputs.map((value,index)=>({key:String(index+1),group:'入力',value})),[data.inputs]);
 return <>
  <section className="panel">
   <h2>基本情報</h2>
   <dl className="ledger-info">
    <dt>タスクID</dt><dd><code>{data.taskId}</code></dd>
    <dt>セッションID</dt><dd><code>{data.sessionId}</code></dd>
    <dt>開始日時（JST）</dt><dd>{stamp(data.start)}</dd>
    <dt>終了日時（JST）</dt><dd>{stamp(data.end)}</dd>
    <dt>状態</dt><dd>{data.complete?'完了':data.end===null?'終了記録なし':'中断'}</dd>
    <dt>ユーザー指示</dt><dd className="ledger-instruction">{evidence?.data?.prompt??(evidence?.error?'元ログを読み込めませんでした。':
     evidence?.data?'取得できる開始時のユーザー指示がありません。':'元ログを確認中…')}</dd>
   </dl>
  </section>
  {data.overlap&&<Alert severity="info">複数のタスク境界が重なり、使用量や操作の帰属を確認できません。</Alert>}
  <Cards items={[
   {label:'総消費トークン',value:format(data.total)},
   {label:'入力 / 出力トークン',value:format(data.input)+' / '+format(data.output)},
   {label:'キャッシュ読込トークン',value:format(data.cached)},
   {label:'実行時間',value:data.duration===null?'不明':format(data.duration,2)+' 秒'},
   {label:'モデル呼び出し回数',value:format(data.calls),note:'使用量が記録された更新数'},
   {label:'ファイル読込回数',value:format(data.reads)},
   {label:'ユニーク読込ファイル数',value:format(data.unique)},
  ]}/>
  <div className="ledger-grid">
   <OperationChart rows={data.operations}/>
   <LedgerChart title="リクエスト単位の入力トークン推移" data={requests} unit="トークン" kind="line"/>
  </div>
  <FileTable files={data.files} coverage={data.reads!==null}/>
  <Commands evidence={evidence} onPage={setCommandsPage}/>
 </>;
}
export function OperationLedger({data,query,unit}:{data:OperationsData;query:EvidenceQuery|undefined;unit:string}){
 const [commandsPage,setCommandsPage]=useState(0);
 const evidence=useEvidence(query,commandsPage);
 const trend=useMemo(()=>data.trend.map(row=>({...row,group:operationName(row.group)})),[data.trend]);
 return <>
  <p className="muted">実行ログから識別した操作を分類別に集計します。ファイルパスにはコマンドから静的に推定した対象も含まれます。Claude Code はログ上のツール呼び出しを含みます。</p>
  <div className="ledger-grid">
   <OperationChart rows={data.operations}/>
   <LedgerChart title={`操作別実行回数の推移（${unit}単位）`} data={trend} unit="回" stack/>
  </div>
  <Commands evidence={evidence} onPage={setCommandsPage}/>
  <FileTable files={data.files} edit coverage={data.fileCoverage}/>
 </>;
}
