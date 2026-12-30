import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Alert,Autocomplete,Button,Chip,CssBaseline,IconButton,MenuItem,SvgIcon,TextField,ThemeProvider,Tooltip,createTheme} from '@mui/material';
import {DateField} from './date-field';
import {Behavior} from './behavior';
import {behaviorNames} from './behavior-analysis';
import {Explore} from './explore';
import {WorkView} from './work-view';
import {ActivityCosts,ActivityPeriod,ActivityTimeline,signalDetails} from './activity-cost-view';
import {activityNames,activitySessions,indexActivity,overlapSignals} from './activity-cost';
import {workName} from './work-analysis';
import {SimilarityView} from './similarity-view';
import {PeriodControls} from './period-controls';
import {SessionSummary} from './session-summary';
import {previousRange,periodStatus} from './period-analysis';
import {WorkCharts} from './work-charts';
import {LineChart} from './charts';
import {drill,goBack,initialNavigation,openPage,pages,type Drill,type Page,type View} from './analysis-context';
import {actionCounts,day,memberIds,timeKey,timeWindow} from './analysis-scope';
import {group,groupRecords,indexSnapshot,knownTotal,selectRecords,summarizeSessions} from './analysis-data';
import {emptySnapshot,loadSnapshot} from './snapshot';
import {Overview} from './overview';
import './style.scss';

const sourceLabels:Record<string,string>={'codex':'Codex','claude-code':'Claude Code'};
const pageKeys=Object.keys(pages) as Page[];
const emptyRange={start:'',end:''};
const noSessions:ReturnType<typeof summarizeSessions>=[];
const noActivitySessions:ReturnType<typeof activitySessions>=[];
const number=(value:number)=>value.toLocaleString('ja-JP');

const HeaderIcon=({name}: {name:'sun'|'moon'|'refresh'})=><SvgIcon fontSize="small">{name==='sun'?<><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></>:name==='moon'?<path d="M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z"/>:<path d="M17.65 6.35A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.76-4.24L13 11h9V2z"/>}</SvgIcon>;

function App(){
 const [navigation,setNavigation]=useState(()=>initialNavigation(localStorage.getItem('directory')??''));
 const {view,trail}=navigation;
 const {page,source,model,directory,range,granularity,bucket,work,behavior,periodCohort,session}=view;
 const {purpose='',activityComparePurpose='',activityPhase,activityLine,activitySignal}=view;
 const change=(patch:Partial<View>)=>setNavigation(current=>({...current,view:{...current.view,...patch}}));
 const choosePurpose=(purpose:string)=>change({purpose,activityPhase:undefined,activitySignal:undefined});
 const [legacyWorkOpen,setLegacyWorkOpen]=useState(false);
 const [snapshot,setSnapshot]=useState(emptySnapshot);
 const [dark,setDark]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const initialized=useRef(false),heading=useRef<HTMLHeadingElement>(null),scrollTrail=useRef<number[]>([]),nextScroll=useRef<number>();
 const theme=useMemo(()=>createTheme({palette:{mode:dark?'dark':'light',primary:{main:dark?'#aecbfa':'#1a73e8'}},shape:{borderRadius:12},typography:{fontFamily:'Roboto, Noto Sans JP, system-ui, sans-serif',fontSize:14,button:{textTransform:'none'}}}),[dark]);
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const data=await loadSnapshot();
   setSnapshot(data);
   if(!initialized.current){
    const latest=data.tokens.at(-1)?.timestamp??[data.activity.at(-1)?.timestamp??'',data.actions.at(-1)?.timestamp??''].sort().at(-1);
    if(latest){
     initialized.current=true;
     const range={start:day(new Date(Date.parse(latest)-6*86400000).toISOString()),end:day(latest)};
     setNavigation(current=>({...current,view:{...current.view,range}}));
    }
   }
  }catch(error){setError(String(error))}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{load()},[load]);
 useEffect(()=>{
  if(nextScroll.current===undefined)return;
  heading.current?.focus({preventScroll:true});
  window.scrollTo(0,nextScroll.current);
  nextScroll.current=undefined;
 },[page]);

 function follow(target:Drill){
  scrollTrail.current.push(window.scrollY);nextScroll.current=0;
  setNavigation(current=>drill(current,target));
 }
 function back(){
  nextScroll.current=scrollTrail.current.pop()??0;
  setNavigation(goBack);
 }
 function jump(target:Page){
  if(target===page)return;
  scrollTrail.current=[];nextScroll.current=0;
  setNavigation(current=>openPage(current,target));
 }

 const index=useMemo(()=>indexSnapshot(snapshot),[snapshot]);
 const activityIndex=useMemo(()=>indexActivity(snapshot),[snapshot]);
 const options=useMemo(()=>{
  const directories=new Set<string>();
  for(const path of Object.values(snapshot.cwds)){
   if(!path)continue;
   directories.add(path);
   const parts=path.split('/');
   for(let count=4;count<parts.length;count++)directories.add(parts.slice(0,count).join('/'));
  }
  return {directories:[...directories].sort(),sources:[...new Set(index.ids.map(id=>snapshot.sources[id]??'codex'))].sort(),models:[...new Set(index.model.values())].sort()};
 },[snapshot,index]);
 const members=useMemo(()=>memberIds(index.ids,{directory,source,model,work,periodCohort},snapshot.sources,snapshot.cwds,index.model,index.work,index.intent),[index,snapshot,directory,source,model,work,periodCohort]);
 const activeWindow=useMemo(()=>timeWindow(range,bucket?.value),[range,bucket]);
 const records=useMemo(()=>selectRecords(snapshot,members,activeWindow),[snapshot,members,activeWindow]);
 const grouped=useMemo(()=>groupRecords(records),[records]);
 const usageRows=useMemo(()=>summarizeSessions(grouped,grouped.tokens.keys(),snapshot,index,activeWindow),[grouped,snapshot,index,activeWindow]);
 const eligibleRows=useMemo(()=>usageRows.filter(row=>row.complete),[usageRows]);
 const observedSessions=useMemo(()=>new Set([...grouped.tokens.keys(),...grouped.activity.keys(),...grouped.actions.keys(),...records.files.map(row=>row.session_id)]),[grouped,records.files]);
 const agents=useMemo(()=>snapshot.agents.filter(row=>members.has(row.session_id)),[snapshot,members]);
 const prompts=useMemo(()=>snapshot.prompts.filter(row=>members.has(row.session_id)),[snapshot,members]);
 const covered=useMemo(()=>[...grouped.actions.keys()].filter(id=>index.behavior.has(id)).length,[grouped,index]);
 const workTokens=useMemo(()=>Object.fromEntries([...grouped.tokens].map(([id,rows])=>[id,knownTotal(rows,'total_tokens')])),[grouped.tokens]);
 const behaviorTotals=useMemo(()=>Object.fromEntries(Object.entries(workTokens).flatMap(([id,total])=>total===null?[]:[[id,total]])),[workTokens]);

 const bucketKey=useCallback((timestamp:string)=>timeKey(timestamp,granularity),[granularity]);
 const timeline=page==='overview'||(page==='work'&&legacyWorkOpen);
 const buckets=useMemo(()=>{
  if(!timeline)return new Map<string,typeof records.tokens>();
  const result=group(records.tokens,row=>bucketKey(row.timestamp));
  const step=granularity==='時間'?3600000:86400000;
  for(let cursor=activeWindow.start,i=0;Number.isFinite(cursor)&&Number.isFinite(activeWindow.end)&&cursor<activeWindow.end&&i<100000;cursor+=step,i++){
   const key=bucketKey(new Date(cursor).toISOString());
   if(!result.has(key))result.set(key,[]);
  }
  return new Map([...result].sort(([a],[b])=>a.localeCompare(b)));
 },[timeline,records.tokens,bucketKey,activeWindow,granularity]);
 const bucketKeys=useMemo(()=>[...buckets.keys()],[buckets]);

 const sessionPage=page==='session';
 const counts=useMemo(()=>behavior?actionCounts(records.actions,behavior.value):null,[behavior,records.actions]);
 const sessions=useMemo(()=>{
  if(!sessionPage)return noSessions;
  const extra=[...observedSessions].filter(id=>!grouped.tokens.has(id));
  return [...usageRows,...summarizeSessions(grouped,extra,snapshot,index,activeWindow)]
   .filter(row=>!counts||counts.has(row.id))
   .sort((a,b)=>(counts?.get(b.id)??0)-(counts?.get(a.id)??0)||(b.total??-1)-(a.total??-1)||a.id.localeCompare(b.id));
 },[sessionPage,observedSessions,grouped,usageRows,snapshot,index,activeWindow,counts]);
 const currentSession=sessions.find(row=>row.id===session);
 const sessionTokens=useMemo(()=>session?grouped.tokens.get(session)??[]:[],[grouped.tokens,session]);
 const showInput=useMemo(()=>sessionTokens.flatMap((row,i)=>row.input_tokens===null?[]:[{key:String(i+1),group:'入力',value:row.input_tokens}]),[sessionTokens]);

 const periodA=useMemo(()=>view.baseline??previousRange(range)??emptyRange,[view.baseline,range]);
 const periodPage=page==='period';
 const comparison=useMemo(()=>{
  if(!periodPage||periodStatus(periodA,range)!=='valid')return null;
  const baselineWindow=timeWindow(periodA);
  const baseline=groupRecords(selectRecords(snapshot,members,baselineWindow));
  const summaries=summarizeSessions(baseline,baseline.tokens.keys(),snapshot,index,baselineWindow);
  const rowsA=summaries.filter(row=>row.complete);
  return {rowsA,rowsB:eligibleRows,excludedA:summaries.length-rowsA.length,excludedB:usageRows.length-eligibleRows.length};
 },[periodPage,periodA,range,snapshot,members,index,usageRows,eligibleRows]);
 const processMembers=useMemo(()=>periodCohort?memberIds(index.ids,{directory,source,model,work},snapshot.sources,snapshot.cwds,index.model,index.work,index.intent):members,
  [periodCohort,index,directory,source,model,work,snapshot,members]);
 const relatedActivity=useMemo(()=>page==='work'?activitySessions(activityIndex,
  periodCohort?.value.contextIds?[...processMembers].filter(id=>periodCohort.value.contextIds!.has(id)):processMembers,activeWindow):noActivitySessions,
  [page,activityIndex,processMembers,periodCohort,activeWindow]);
 const workActivity=useMemo(()=>periodCohort?relatedActivity.filter(row=>members.has(row.id)):relatedActivity,
  [relatedActivity,members,periodCohort]);
 const selectedActivity=useMemo(()=>purpose?workActivity.filter(row=>index.processPurposes.get(row.id)?.includes(purpose)):workActivity,
  [purpose,index,workActivity]);
 const sessionActivity=useMemo(()=>sessionPage&&session?activitySessions(activityIndex,[session],activeWindow)[0]:undefined,
  [sessionPage,session,activityIndex,activeWindow]);
 const processIds=useMemo(()=>new Set(snapshot.processIds),[snapshot.processIds]);
 const activityComparison=useMemo(()=>{
  if(!comparison)return null;
  const scope=(window:typeof activeWindow)=>{
   const complete=[...members].filter(id=>{
    const bounds=index.bounds.get(id);
    return bounds&&bounds.start>=window.start&&bounds.end<window.end&&
     (!view.periodOptions.effort||index.effort.get(id)===view.periodOptions.effort);
   });
   return activitySessions(activityIndex,complete,window);
  };
  const a=scope(timeWindow(periodA)),b=scope(activeWindow);
  const matching=(sessions:typeof a)=>purpose?sessions.filter(row=>index.processPurposes.get(row.id)?.includes(purpose)):sessions;
  return {a:matching(a),b:matching(b),relatedA:overlapSignals(a,agents),relatedB:overlapSignals(b,agents),
   contextA:new Set(a.map(row=>row.id)),contextB:new Set(b.map(row=>row.id))};
 },[comparison,activityIndex,index,purpose,view.periodOptions.effort,periodA,activeWindow,members,agents]);
 const previous=trail.at(-1);
 const showEmptyChoice={select:{displayEmpty:true},inputLabel:{shrink:true}};
 const sourceVisible=options.sources.length>1||!!source;
 const granularityVisible=timeline;
 const inherited=[
  bucket&&{from:bucket.from,label:`区間 ${bucket.value.key}（JST）`,clear:()=>change({bucket:undefined})},
  work&&{from:work.from,label:`${work.value.startsWith('intent:')?'初回指示の目的候補':'作業分類'} ${workName(work.value)}`,clear:()=>change({work:undefined})},
  periodCohort&&{from:periodCohort.from,label:`${periodCohort.value.label} · 比較時 ${number(periodCohort.value.ids.size)} 件`,clear:()=>change({periodCohort:undefined})},
  behavior&&{from:behavior.from,label:`操作 ${behaviorNames[behavior.value]??behavior.value}`,clear:()=>change({behavior:undefined})},
 ];
 return <ThemeProvider theme={theme}><CssBaseline/><div className={dark?'dark':'light'}>
  <header><b>Codex Analytics</b><span>LOCAL / Asia・Tokyo</span><div className="header-actions">
   <Tooltip title={dark?'ライトモードに切り替え':'ダークモードに切り替え'}><IconButton aria-label={dark?'ライトモードに切り替え':'ダークモードに切り替え'} onClick={()=>setDark(!dark)}><HeaderIcon name={dark?'sun':'moon'}/></IconButton></Tooltip>
   <Tooltip title="再読み込み"><span><IconButton aria-label="再読み込み" disabled={loading} onClick={load}><HeaderIcon name="refresh"/></IconButton></span></Tooltip>
  </div></header>
  <aside aria-label="分析画面">{pageKeys.map(key=><button key={key} aria-current={page===key?'page':undefined} className={page===key?'active':''} onClick={()=>jump(key)}>{pages[key]}</button>)}</aside>
  <main>
   {previous&&<Button className="analysis-back" size="small" onClick={back}>← {pages[previous.page]}に戻る</Button>}
   <h1 ref={heading} tabIndex={-1}>{pages[page]}</h1>
   <div className={'filters analysis-base-filters'+(sourceVisible?' has-source':'')}>
    <Autocomplete size="small" options={options.directories.includes(directory)||!directory?options.directories:[directory,...options.directories]} value={directory||null}
     onChange={(_,value)=>{const directory=value??'';change({directory});if(!trail.length)localStorage.setItem('directory',directory)}}
     renderInput={props=><TextField {...props} label="対象ディレクトリ（配下を含む）" placeholder="すべて"/>}/>
    {sourceVisible&&<TextField select fullWidth size="small" id="agent-source" label="収集元エージェント" slotProps={showEmptyChoice} value={source} onChange={e=>change({source:e.target.value})}>
     <MenuItem value="">すべて</MenuItem>{source&&!options.sources.includes(source)&&<MenuItem value={source}>{sourceLabels[source]??source}（対象なし）</MenuItem>}
     {options.sources.map(id=><MenuItem key={id} value={id}>{sourceLabels[id]??id}</MenuItem>)}
    </TextField>}
    <TextField select fullWidth size="small" id="session-model" label="セッションのモデル" slotProps={showEmptyChoice} value={model} onChange={e=>change({model:e.target.value})}>
     <MenuItem value="">すべて</MenuItem>{model&&!options.models.includes(model)&&<MenuItem value={model}>{model}（対象なし）</MenuItem>}
     {options.models.map(id=><MenuItem key={id} value={id}>{id}</MenuItem>)}
    </TextField>
   </div>
   {periodPage?<PeriodControls a={periodA} b={range} onA={baseline=>change({baseline})} onB={range=>change({range})}/>:
    <div className="filters analysis-date-filters">
     <DateField id="start" labelText="開始日" value={range.start} onChange={e=>change({range:{...range,start:e.target.value}})}/>
     <DateField id="end" labelText="終了日" value={range.end} onChange={e=>change({range:{...range,end:e.target.value}})}/>
     {granularityVisible&&<TextField select fullWidth size="small" id="gran" label="集計単位" value={granularity} onChange={e=>change({granularity:e.target.value as View['granularity'],overviewChoice:''})}>
      {['時間','日','月'].map(unit=><MenuItem key={unit} value={unit}>{unit}</MenuItem>)}
     </TextField>}
    </div>}
   {inherited.some(Boolean)&&<div className="analysis-scope" aria-label="引き継いだ分析条件">
    {inherited.map(condition=>condition&&<Chip key={condition.label} size="small" variant="outlined" label={`${condition.label} ／ ${pages[condition.from]}から`}
     aria-label={`${condition.label}（${pages[condition.from]}から）を解除`} onDelete={condition.clear}/>)}
    {periodCohort&&page==='work'&&<Button size="small" onClick={()=>follow({page:'behavior'})}>同じ比較対象の行動を調べる</Button>}
   </div>}
   {error&&<Alert severity="error">読み込みエラー　{error}</Alert>}
   {loading?<p role="status">読み込み中…</p>:<>
    {!periodPage&&<p className="muted status" role="status">{sessionPage?`対象セッション ${number(sessions.length)} 件`:`使用量記録 ${number(records.tokens.length)} 件 · 観測セッション ${number(observedSessions.size)} 件`}</p>}
    {page==='overview'&&<Overview records={records} index={index} buckets={buckets} bucketKey={bucketKey} unit={granularity} choice={view.overviewChoice} onChoice={overviewChoice=>change({overviewChoice})} onDrill={(page,bucket)=>follow({page,bucket})}/>}
    {page==='work'&&<>
     <ActivityCosts sessions={selectedActivity} all={relatedActivity} comparisonScope={workActivity} agents={snapshot.agents}
      purposes={index.processPurposes} purpose={purpose} comparePurpose={activityComparePurpose}
      phase={activityPhase} signal={activitySignal} ready={selectedActivity.every(row=>processIds.has(row.id))}
      onPurpose={choosePurpose} onPhase={activityPhase=>change({activityPhase})} onSignal={activitySignal=>change({activitySignal})}
      onComparePurpose={activityComparePurpose=>change({activityComparePurpose})}
      onSession={(session,activityPhase,activityLine)=>follow({page:'session',session,activityPhase,activityLine})}/>
     <details className="panel" open={legacyWorkOpen} onToggle={event=>setLegacyWorkOpen(event.currentTarget.open)}>
      <summary>補足 · 参照・検証の繰り返しと従来のセッション分析</summary>
      {legacyWorkOpen&&<>
       <p className="muted">共通条件で集計した作業記録とセッション全体の使用量を表示します。</p>
       <WorkView actions={records.actions} files={records.files} agents={agents} tokens={workTokens} covered={index.behavior} ready={snapshot.workReady}/>
       <WorkCharts rows={usageRows} tokens={records.tokens} actions={records.actions} workById={index.work} bucket={bucketKey} bucketKeys={bucketKeys}
        intentById={index.intent} grouping={view.workGrouping} onGrouping={workGrouping=>change({workGrouping,workChoice:''})} choice={view.workChoice} onChoice={workChoice=>change({workChoice})} onDrill={(page,work)=>follow({page,work})}/>
      </>}
     </details>
    </>}
    {page==='behavior'&&<Behavior totals={behaviorTotals} actions={records.actions} agents={agents} covered={covered} onSelectKind={behavior=>follow({page:'session',behavior})}/>}
    {page==='efficiency'&&<>
     <SimilarityView rows={usageRows} actions={records.actions} prompts={prompts} ready={snapshot.similarityReady}
      options={work?{...view.cohortOptions,category:''}:view.cohortOptions} onOptions={cohortOptions=>change({cohortOptions})} scoped={!!work} onSelect={session=>follow({page:'session',session})}/>
     <details className="panel" open={view.exploreOpen} onToggle={e=>{if(e.currentTarget.open!==view.exploreOpen)change({exploreOpen:e.currentTarget.open})}}>
      <summary>補足：処理規模・指標の相関／外れ値分析</summary>
      {view.exploreOpen&&<Explore rows={eligibleRows} other={noSessions} mode="explore" options={view.explore} onOptions={explore=>change({explore})} onSelect={session=>follow({page:'session',session})}/>}
     </details>
    </>}
    {periodPage&&comparison&&<Explore mode="compare" rows={comparison.rowsA} other={comparison.rowsB} options={view.periodOptions} onOptions={periodOptions=>change({periodOptions})}
     periods={{a:periodA,b:range,excludedA:comparison.excludedA,excludedB:comparison.excludedB}} onCohort={periodCohort=>follow({page:'work',periodCohort})}/>}
    {periodPage&&activityComparison&&<ActivityPeriod {...activityComparison} purpose={purpose} onPurpose={choosePurpose}
     onCohort={(side,phase,ids)=>follow({page:'work',activityPhase:phase,periodCohort:{
      ids,label:`期間 ${side} · ${activityNames[phase]??phase}`,range:side==='A'?periodA:range,
     }})} onSignal={(side,activitySignal,ids)=>follow({page:'work',activitySignal,periodCohort:{
      ids,contextIds:side==='A'?activityComparison.contextA:activityComparison.contextB,
      label:`期間 ${side} · ${signalDetails[activitySignal].name}`,range:side==='A'?periodA:range,
     }})}/>}
    {sessionPage&&<>
     <section className="panel"><h3>セッション検索</h3><Autocomplete options={sessions} value={currentSession??null} isOptionEqualToValue={(a,b)=>a.id===b.id}
      getOptionLabel={row=>`${row.id} / ${row.model} / ${row.total===null?'使用量不明':`${number(row.total)} tokens`}${counts?` / ${number(counts.get(row.id)??0)} 件`:''}`}
      onChange={(_,row)=>change({session:row?.id,activityPhase:undefined,activityLine:undefined})} noOptionsText="条件に該当するセッションがありません"
      filterOptions={(rows,{inputValue})=>{const term=inputValue.trim().toLowerCase();return rows.filter(row=>`${row.id} ${row.model} ${row.total??''} ${row.total===null?'':number(row.total)}`.toLowerCase().includes(term)).slice(0,100)}}
      slotProps={{listbox:{style:{maxHeight:320}}}} renderInput={props=><TextField {...props} label="ID・モデル・使用量で検索"/>}/>
      {counts&&<p className="muted">選んだ操作の記録件数順です。詳細には選択期間内の操作全体を表示します。</p>}
      {session&&!currentSession&&<p role="status">選択条件に対象セッションがありません。</p>}
     </section>
     {currentSession&&<SessionSummary key={currentSession.id} row={currentSession} rows={usageRows} actions={records.actions} prompts={prompts}/>}
     {currentSession&&<ActivityTimeline key={currentSession.id} session={sessionActivity} purposes={index.purposes.get(currentSession.id)??[]}
      delegatedPurpose={index.processPurposeOwners.get(currentSession.id)!==currentSession.id?index.processPurposes.get(currentSession.id):undefined}
      phase={activityPhase} line={activityLine} reference={activityLine===undefined?undefined:activityIndex.get(currentSession.id)?.observations.find(row=>row.line===activityLine)}
      onPhase={activityPhase=>change({activityPhase,activityLine:undefined})}/>}
     {currentSession&&<section className="panel"><h3>セッション内の入力推移</h3><p className="muted">更新イベント順の入力トークン。イベント間隔は均等ではありません。</p>
      {showInput.length?<LineChart data={showInput} options={{height:290,axes:{left:{title:'トークン'}}}}/>:<p>選択範囲に入力トークンの記録がありません。</p>}
     </section>}
    </>}
    {page==='quality'&&<>
     <section className="panel"><h3>収集時の品質検証（収集範囲）</h3>
      {snapshot.inventory.initial_human_prompt_sessions!=null&&<p>初回人間指示の記録：{number(snapshot.inventory.initial_human_prompt_sessions)} セッション ／ 特徴量あり：{number(snapshot.inventory.nonempty_prompt_sessions??0)} セッション（全DB、精度は実ログの手動ラベルで評価）</p>}
      {snapshot.inventory.canonical_structured_events!=null&&<p>構造化イベント集計対象：{number(snapshot.inventory.canonical_structured_events)} 件 ／ 重複コピー除外：{number(snapshot.inventory.duplicate_structured_copies??0)} 件（全DB）</p>}
      {snapshot.quality.length?<div className="work-table-scroll"><table><thead><tr><th>検証</th><th>期待値</th><th>実測値</th><th>状態</th></tr></thead><tbody>{snapshot.quality.map(row=><tr key={String(row.name)}><td>{row.name}</td><td>{row.expected}</td><td>{row.actual}</td><td>{row.status}</td></tr>)}</tbody></table></div>:<p>未検証</p>}
     </section>
     <Behavior diagnosticsOnly totals={{}} actions={records.actions} agents={agents} covered={covered}/>
     <section className="panel"><h3>指示記録の取得状況</h3>
      <p className="muted">構造化 UserMessage：{number(records.actions.filter(row=>row.kind==='observed_event'&&row.target==='UserMessage').length)} 件。転送内容も含み得るため、人間の指示件数とは別に扱います。</p>
      <p>明示的な人間の指示記録：{number(records.activity.filter(row=>row.kind==='user_message').length)} 件 ／ user role の代替記録：{number(records.activity.filter(row=>row.kind==='user_message_fallback').length)} 件 ／ 子への指示転送候補：{number(records.activity.filter(row=>row.kind==='user_message_child').length)} 件</p>
     </section>
     <section className="panel"><h3>データ品質</h3><table><thead><tr><th>指標</th><th>件数</th></tr></thead><tbody>{[
      ['入力欠損',records.tokens.filter(row=>row.input_tokens===null).length],['キャッシュ欠損',records.tokens.filter(row=>row.cached_input_tokens===null).length],
      ['推論欠損',records.tokens.filter(row=>row.reasoning_output_tokens===null).length],['累積差分と直近値の不一致',records.tokens.filter(row=>row.mismatch).length],
      ['リセット検出',records.tokens.filter(row=>row.source==='reset/last').length],
     ].map(([label,value])=><tr key={label}><td>{label}</td><td>{value}</td></tr>)}</tbody></table><p>欠損はゼロと区別します。合計は記録された値のみです。</p></section>
    </>}
   </>}
  </main>
 </div></ThemeProvider>;
}

createRoot(document.getElementById('root')!).render(<App/>);
