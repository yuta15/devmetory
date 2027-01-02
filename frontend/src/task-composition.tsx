import React,{useState} from 'react';
import {Button,ToggleButton,ToggleButtonGroup} from '@mui/material';
import {activityNames} from './activity-cost';
import type {TaskRef} from './analysis-context';
import {operationName} from './behavior-analysis';
import {StackedBarChart} from './charts';
import {fmt,pct} from './metric-panels';
import {INTENT_NAMES} from './work-analysis';
import type {Composition,TaskComposition,TaskDetail} from '../server/task-composition';

const phaseName=(phase:string)=>phase==='other'?'その他':activityNames[phase]??phase;
const processingName=(kind:string)=>kind==='other'?'その他':operationName(kind);
const hasSinglePurpose=(purpose:string)=>purpose!=='mixed'&&purpose!=='unknown';
const purposeName=(purpose:string)=>purpose==='mixed'?'複合':purpose==='unknown'?'目的不明':
 purpose==='investigation'?'調査':INTENT_NAMES[purpose]??purpose;
const dates=new Intl.DateTimeFormat('ja-JP',{
 timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',
});
const unavailableLabels={
 overlap:'タスク境界が重複',missing_end:'終了記録なし',outside:'終了が選択期間外',
};
const taskStatus=(item:TaskComposition['items'][number])=>
 item.unavailable?unavailableLabels[item.unavailable]:item.complete?'完了':'中断・失敗';

type Mode='share'|'count';
type Unit='件'|'トークン';
type Point={key:string;group:string;amount:number|null;share:number|null};
const compactNumber=new Intl.NumberFormat('ja-JP',{notation:'compact',maximumFractionDigits:1});

export function compositionChartOptions(mode:Mode,unit:Unit,height:number){
 const percentage=mode==='share';
 return {
  horizontal:true,height,unit:percentage?'割合（%）':unit,centerXAxisName:true,
  xMax:percentage?100:undefined,xMinInterval:percentage?undefined:1,
  xAxisLabelFormatter:percentage?undefined:(value:number)=>compactNumber.format(value),
  tooltip:{
   trigger:'item',
   valueFormatter:(value:unknown)=>{
    if(typeof value!=='number')return fmt(null);
    if(!percentage)return `${fmt(value)} ${unit}`;
    return value>0&&value<0.1?'0.1%未満':pct(value/100);
   },
  },
 };
}

function MixChart({label,points,mode,unit='件'}:{label:string;points:Point[];mode:Mode;unit?:Unit}){
 const data=points.flatMap(({key,group,amount,share})=>{
  const value=mode==='share'?(share===null?null:share*100):amount;
  return value!==null?[{key,group,value}]:[];
 });
 if(!data.length)return <p>{label}を表示できる記録がありません。</p>;
 if(!data.some(row=>row.value>0))return <p>{label}は 0 {unit}です。</p>;
 const lines=new Set(data.map(row=>row.key)).size;
 return <div role="img" aria-label={`${label}（${mode==='share'?'割合':'絶対数'}）`}><StackedBarChart data={data}
  options={compositionChartOptions(mode,unit,Math.max(150,lines*36+95))}/></div>;
}

function DisplayMode({mode,onChange}:{mode:Mode;onChange:(mode:Mode)=>void}){
 return <div className="analysis-links">
  <ToggleButtonGroup value={mode} exclusive size="small" aria-label="内訳グラフの表示単位"
   onChange={(_,next:Mode|null)=>{if(next!==null)onChange(next)}}>
   <ToggleButton value="share">割合</ToggleButton>
   <ToggleButton value="count">絶対数</ToggleButton>
  </ToggleButtonGroup>
 </div>;
}

function ProcessingComposition({operations,mode,purpose}:{operations:Composition['operations'];mode:Mode;purpose?:string}){
 const label=purpose?`${purposeName(purpose)}の処理`:'全対象タスクの処理';
 const points=operations.rows.map(row=>({
  key:'処理',group:processingName(row.kind),amount:row.count,share:row.share,
 }));
 return <section className="panel">
  <h3>処理内訳</h3>
  <p className="muted">{label} {fmt(operations.total)} 件（観測・静的識別）</p>
  <MixChart label={`${label}種別`} points={points} mode={mode}/>
 </section>;
}

function CompositionCharts({data,showProcessing=true}:{data:Composition;showProcessing?:boolean}){
 const [mode,setMode]=useState<Mode>('share');
 const phaseOperations=data.chartPhases.map(row=>({
  key:'処理数',group:phaseName(row.phase),amount:row.operations.total,share:row.operationShare,
 }));
 const phaseTokens=data.chartPhases.map(row=>({
  key:'トークン数',group:phaseName(row.phase),amount:row.tokens,share:row.tokenShare,
 }));
 const byPhase=data.chartPhases.flatMap(phase=>phase.operations.rows.map(row=>({
  key:phaseName(phase.phase),group:processingName(row.kind),amount:row.count,share:row.share,
 })));
 return <>
  <DisplayMode mode={mode} onChange={setMode}/>
  <section className="panel">
   <h3>工程内訳</h3>
   <p className="muted">処理 {fmt(data.operations.total)} 件 · 総トークン {fmt(data.tokens)} · 総量取得 {fmt(data.known)} / {fmt(data.updates)} 更新</p>
   <p className="muted">工程や使用量の対応が不明な記録は「その他」に集計します。</p>
   {mode==='share'&&<p className="muted">処理数と取得済みトークン数は、それぞれの全体を100%とします。</p>}
   {mode==='share'?<MixChart label="工程別の処理数とトークン数" points={[...phaseOperations,...phaseTokens]} mode={mode}/>:<>
    <MixChart label="工程別の処理数" points={phaseOperations} mode={mode}/>
    <MixChart label="工程別のトークン数" points={phaseTokens} mode={mode} unit="トークン"/>
   </>}
  </section>
  {showProcessing&&<ProcessingComposition operations={data.operations} mode={mode}/>}
  <section className="panel">
   <h3>工程ごとの処理内訳</h3>
   {mode==='share'&&<p className="muted">各工程の処理数を100%とします。</p>}
   <MixChart label="工程ごとの処理種別" points={byPhase} mode={mode}/>
  </section>
 </>;
}

function PhaseAverages({data}:{data:Composition}){
 return <section className="panel">
  <h3>工程ごとの平均トークン</h3>
  <p className="muted">工程の関連トークンを全件取得できたタスクの平均。</p>
  {data.phases.length?<div className="work-table-scroll"><table className="work-table">
   <thead><tr><th>工程</th><th>平均トークン</th><th>対象タスク数</th></tr></thead>
   <tbody>{data.phases.map(row=><tr key={row.phase}><th scope="row">{phaseName(row.phase)}</th>
    <td>{fmt(row.averageTokens)}</td><td>{fmt(row.tokenTasks)}</td></tr>)}</tbody>
  </table></div>:<p>平均を集計できる記録がありません。</p>}
 </section>;
}

export function TaskCompositionPanel({data,onTask,onPage,onPurpose}:{data:TaskComposition;onTask:(target:TaskRef)=>void;onPage:(page:number)=>void;onPurpose:(purpose:string)=>void}){
 const [mode,setMode]=useState<Mode>('share');
 const selected=data.purposes.find(row=>row.purpose===data.selectedPurpose);
 const classified=data.purposes.reduce((count,row)=>count+(hasSinglePurpose(row.purpose)?row.tasks:0),0);
 const purposePoints=data.purposes.map(row=>({
  key:'全タスク',group:purposeName(row.purpose),amount:row.tasks,share:row.share,
 }));
 return <>
  <section className="panel">
   <h3>タスク主目的別の内訳</h3>
   <p className="muted">開始時の指示から主目的を推定します。目的を選ぶと処理内訳とタスク一覧を絞り込みます。</p>
   {purposePoints.length?<>
    <p className="muted">複合・目的不明を含む全 {fmt(data.count)} タスクを100%とします。主目的が一つに絞れたのは {fmt(classified)} タスクです。</p>
    <MixChart label="全タスクに占める主目的別の構成比" points={purposePoints} mode="share"/>
    <div className="work-table-scroll"><table className="work-table">
    <thead><tr><th>主目的</th><th>タスク数</th><th>全タスクでの構成比</th><th>単一目的内の構成比</th><th>記録済み総トークン</th><th>総量を取得した更新</th></tr></thead>
    <tbody>{data.purposes.map(row=><tr key={row.purpose}>
     <th scope="row"><Button size="small" aria-pressed={data.selectedPurpose===row.purpose}
      onClick={()=>onPurpose(data.selectedPurpose===row.purpose?'':row.purpose)}>{purposeName(row.purpose)}</Button></th>
     <td>{fmt(row.tasks)}</td><td>{pct(row.share)}</td>
     <td>{pct(classified&&hasSinglePurpose(row.purpose)?row.tasks/classified:null)}</td><td>{fmt(row.tokens)}</td>
     <td>{row.updates?`${fmt(row.known)} / ${fmt(row.updates)}`:'—'}</td>
    </tr>)}</tbody>
    </table></div>
   </>:<p>選択期間に開始を確認できるタスクがありません。</p>}
  </section>
  {data.selectedPurpose&&<div className="analysis-links">
   <span>表示中の主目的 {purposeName(data.selectedPurpose)}</span>
   <Button size="small" onClick={()=>onPurpose('')}>すべての主目的を表示</Button>
  </div>}
  <DisplayMode mode={mode} onChange={setMode}/>
  <ProcessingComposition operations={data.processing} mode={mode} purpose={data.selectedPurpose}/>
  <p className="muted">処理・使用量の集計対象 {fmt(selected?.eligible??(data.selectedPurpose?0:data.eligible))} / {fmt(selected?.tasks??(data.selectedPurpose?0:data.count))} タスク（開始・終了が期間内、境界の重複なし、中断を含む）</p>
  <section className="panel">
   <h3>各タスクの内訳</h3>
   {data.items.length?<>
    <div className="work-table-scroll"><table className="work-table">
     <thead><tr><th>開始日時（JST）</th><th>主目的</th><th>作業ディレクトリ</th><th>観測状態</th></tr></thead>
     <tbody>{data.items.map(item=><tr key={JSON.stringify([item.id,item.line])}>
      <th scope="row"><Button size="small" onClick={()=>onTask({id:item.id,line:item.line})}
       aria-label={`${dates.format(item.start)} のタスク（${item.id.slice(0,8)}、ログ行 ${item.line}）の詳細`}>
       {dates.format(item.start)}
      </Button><small className="activity-subvalue">{item.id.slice(0,8)} · #{item.line}</small></th>
      <td>{purposeName(item.purpose)}</td><td>{item.cwd||'不明'}</td><td>{taskStatus(item)}</td>
     </tr>)}</tbody>
    </table></div>
    {data.pages>1&&<div className="analysis-links" aria-label="タスク一覧のページ">
     <Button size="small" disabled={data.page===0} onClick={()=>onPage(data.page-1)}>前へ</Button>
     <span role="status">{fmt(data.page+1)} / {fmt(data.pages)} ページ</span>
     <Button size="small" disabled={data.page+1>=data.pages} onClick={()=>onPage(data.page+1)}>次へ</Button>
    </div>}
   </>:<p>選択条件に該当するタスクがありません。</p>}
  </section>
  <details className="panel">
   <summary>全対象タスクの工程内訳</summary>
   <p className="muted">集計対象 {fmt(data.eligible)} / {fmt(data.count)} タスク</p>
   <CompositionCharts data={data.composition} showProcessing={false}/>
   <PhaseAverages data={data.composition}/>
  </details>
 </>;
}

export function TaskDetailPage({task}:{task:TaskDetail|null}){
 if(!task)return <p role="status">選択条件にタスクがありません。</p>;
 return <>
  <section className="panel">
   <p><time dateTime={new Date(task.start).toISOString()}>{dates.format(task.start)}（JST）</time> · {taskStatus(task)} · 主目的 {purposeName(task.purpose)}</p>
   <p className="muted">{task.cwd||'作業ディレクトリ不明'} · {task.id.slice(0,8)} · ログ行 {task.line}</p>
  </section>
  {task.data?<CompositionCharts data={task.data}/>:<p>このタスクは内訳の集計対象外です（{taskStatus(task)}）。</p>}
 </>;
}
