import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Alert,Autocomplete,Button,CssBaseline,IconButton,MenuItem,SvgIcon,TextField,ThemeProvider,Tooltip,createTheme} from '@mui/material';
import {defaultTaskFilter,pages,primaryPages,type DashboardPage,type Granularity,type TaskFilter,type TaskRef} from './analysis-context';
import {day} from './analysis-scope';
import {loadDashboard,loadMetadata,type DashboardMetrics,type Metadata,type Scope} from './analysis-api';
import {DateField} from './date-field';
import {OperationLedger,TaskLedgerDetail,TaskList,TaskOverview} from './task-ledger';
import './style.scss';

const sourceLabels:Record<string,string>={codex:'Codex','claude-code':'Claude Code'};
const units:Granularity[]=['時間','日','週','月'];
const emptyOptions={directories:[],sources:[],models:[]};
const emptyChoice={select:{displayEmpty:true},inputLabel:{shrink:true}};
const HeaderIcon=({name}: {name:'sun'|'moon'|'refresh'})=><SvgIcon fontSize="small">{name==='sun'?<><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2m10-10 2-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></>:name==='moon'?<path d="M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z"/>:<path d="M17.65 6.35A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.76-4.24L13 11h9V2z"/>}</SvgIcon>;

function App(){
 const [page,setPage]=useState<DashboardPage>('overview');
 const [task,setTask]=useState<TaskRef>();
 const [taskFilter,setTaskFilter]=useState<TaskFilter>(defaultTaskFilter);
 const [directory,setDirectory]=useState(()=>localStorage.getItem('directory')??'');
 const [source,setSource]=useState('');
 const [model,setModel]=useState('');
 const [range,setRange]=useState({start:'',end:''});
 const [granularity,setGranularity]=useState<Granularity>('日');
 const [metadata,setMetadata]=useState<Metadata>();
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [measurement,setMeasurement]=useState<{key:string;version:string;value:DashboardMetrics}>();
 const [metricsError,setMetricsError]=useState<{key:string;message:string}>();
 const [dark,setDark]=useState(false);
 const cache=useRef(new Map<string,DashboardMetrics>());
 const initialized=useRef(false);
 const heading=useRef<HTMLHeadingElement>(null);
 const nextScroll=useRef<number>(),listScroll=useRef(0);
 const theme=useMemo(()=>createTheme({palette:{mode:dark?'dark':'light',primary:{main:dark?'#aecbfa':'#1a73e8'}},
  shape:{borderRadius:12},typography:{fontFamily:'Roboto, Noto Sans JP, system-ui, sans-serif',fontSize:14,button:{textTransform:'none'}}}),[dark]);

 const load=useCallback(async()=>{
  setLoading(true);setError('');setMetricsError(undefined);setMeasurement(undefined);setMetadata(undefined);
  cache.current.clear();
  try{
   const data=await loadMetadata();
   if(!initialized.current&&data.latest){
    initialized.current=true;
    const latest=Date.parse(data.latest);
    setRange({start:day(new Date(latest-6*86400000).toISOString()),end:day(data.latest)});
   }
   setMetadata(data);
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

 const invalidRange=Boolean(range.start&&range.end&&range.start>range.end);
 const scope=useMemo<Scope>(()=>({page,range,directory,source,model,unit:page==='behavior'?granularity:'日',
  task:page==='task'?task:undefined,taskFilter:page==='tasks'?taskFilter:undefined}),
 [page,range,directory,source,model,granularity,task,taskFilter]);
 const key=metadata&&!invalidRange?JSON.stringify([metadata.version,scope]):undefined;
 const metrics=key?(measurement?.key===key?measurement.value:cache.current.get(key)):undefined;
 const activeMetricsError=!metrics&&key&&metricsError?.key===key?metricsError.message:undefined;
 const evidenceQuery=useMemo(()=>metadata&&(page==='task'||page==='behavior')?{version:metadata.version,scope}:undefined,[metadata,scope,page]);

 useEffect(()=>{
  if(!metadata||!key||cache.current.has(key))return;
  const controller=new AbortController();
  loadDashboard(metadata.version,scope,controller.signal).then(value=>{
   if(controller.signal.aborted)return;
   if(cache.current.size>=8)cache.current.delete(cache.current.keys().next().value!);
   cache.current.set(key,value);
   setMeasurement({key,version:metadata.version,value});
  }).catch(error=>{
   if(!controller.signal.aborted)setMetricsError({key,message:String(error)});
  });
  return ()=>controller.abort();
 },[metadata,scope,key]);

 function changeFilter(update:()=>void){
  update();
  setTaskFilter(current=>current.page===0?current:{...current,page:0});
 }
 function openTask(ref:TaskRef){
  listScroll.current=window.scrollY;
  nextScroll.current=0;
  setTask(ref);
  setPage('task');
 }
 function backToTasks(){
  nextScroll.current=listScroll.current;
  setTask(undefined);
  setPage('tasks');
 }

 const options=metadata??emptyOptions;
 const sourceVisible=options.sources.length>1||!!source;
 const waiting=Boolean(metadata&&!metrics&&!activeMetricsError&&!invalidRange);
 const taskList=metrics?.taskList??(waiting&&measurement?.version===metadata?.version?measurement?.value.taskList:undefined);
 return <ThemeProvider theme={theme}><CssBaseline/><div className={dark?'dark':'light'}>
  <header><b>Codex Analytics</b><div className="header-actions">
   <Tooltip title={dark?'ライトモードに切り替え':'ダークモードに切り替え'}>
    <IconButton aria-label={dark?'ライトモードに切り替え':'ダークモードに切り替え'} onClick={()=>setDark(value=>!value)}>
     <HeaderIcon name={dark?'sun':'moon'}/>
    </IconButton>
   </Tooltip>
   <Tooltip title="再読み込み"><span><IconButton aria-label="再読み込み" disabled={loading} onClick={load}>
    <HeaderIcon name="refresh"/>
   </IconButton></span></Tooltip>
  </div></header>
  <aside aria-label="分析画面">{primaryPages.map(item=>{
   const selected=page===item||(page==='task'&&item==='tasks');
   return <button key={item} aria-current={selected?'page':undefined} className={selected?'active':''}
    onClick={()=>{if(page!==item){nextScroll.current=0;setTask(undefined);setPage(item)}}}>{pages[item]}</button>;
  })}</aside>
  <main className={page==='tasks'?'task-list-page':undefined}>
   {page==='task'&&<Button className="analysis-back" size="small" onClick={backToTasks}>← タスク一覧に戻る</Button>}
   <h1 ref={heading} tabIndex={-1}>{pages[page]}</h1>
   {page!=='task'&&<>
    <div className={'filters analysis-base-filters'+(sourceVisible?' has-source':'')}>
     <Autocomplete size="small" options={options.directories.includes(directory)||!directory?options.directories:[directory,...options.directories]}
      value={directory||null} onChange={(_,value)=>changeFilter(()=>{
       const directory=value??'';
       setDirectory(directory);localStorage.setItem('directory',directory);
      })}
      renderInput={props=><TextField {...props} label="対象ディレクトリ（配下を含む）" placeholder="すべて"/>}/>
     {sourceVisible&&<TextField select fullWidth size="small" id="agent-source" label="収集元エージェント" slotProps={emptyChoice}
      value={source} onChange={e=>changeFilter(()=>setSource(e.target.value))}>
      <MenuItem value="">すべて</MenuItem>
      {source&&!options.sources.includes(source)&&<MenuItem value={source}>{sourceLabels[source]??source}（対象なし）</MenuItem>}
      {options.sources.map(id=><MenuItem key={id} value={id}>{sourceLabels[id]??id}</MenuItem>)}
     </TextField>}
     <TextField select fullWidth size="small" id="session-model" label="セッションのモデル" slotProps={emptyChoice}
      value={model} onChange={e=>changeFilter(()=>setModel(e.target.value))}>
      <MenuItem value="">すべて</MenuItem>
      {model&&!options.models.includes(model)&&<MenuItem value={model}>{model}（対象なし）</MenuItem>}
      {options.models.map(id=><MenuItem key={id} value={id}>{id}</MenuItem>)}
     </TextField>
    </div>
    <div className={'filters analysis-date-filters'+(page==='behavior'?' has-unit':'')} role="group"
     aria-label={page==='tasks'?'タスク開始日の範囲（JST）':'集計期間（JST）'}>
     <DateField id="start" labelText={page==='tasks'?'開始日（下限）':'開始日'} value={range.start}
      onChange={e=>changeFilter(()=>setRange({...range,start:e.target.value}))}/>
     <DateField id="end" labelText={page==='tasks'?'開始日（上限）':'終了日'} value={range.end}
      onChange={e=>changeFilter(()=>setRange({...range,end:e.target.value}))}/>
     {page==='behavior'&&<TextField select fullWidth size="small" id="gran" label="集計単位" value={granularity}
      onChange={e=>setGranularity(e.target.value as Granularity)}>
      {units.map(unit=><MenuItem key={unit} value={unit}>{unit}</MenuItem>)}
     </TextField>}
    </div>
   </>}
   {error&&<Alert severity="error">読み込みエラー　{error}</Alert>}
   {activeMetricsError&&<Alert severity="error">{activeMetricsError}</Alert>}
   {invalidRange?<Alert severity="info">日付の上限は下限以降を選択してください。</Alert>:
    loading?<p role="status">読み込み中…</p>:<>
     {waiting&&page!=='tasks'&&<p role="status">集計中…</p>}
     {page==='overview'&&metrics?.taskOverview&&<TaskOverview data={metrics.taskOverview}/>}
     {page==='tasks'&&<TaskList data={taskList} busy={waiting} filter={taskFilter} onFilter={setTaskFilter} onTask={openTask}/>}
     {page==='task'&&metrics&&(metrics.taskLedger?
      <TaskLedgerDetail data={metrics.taskLedger} query={evidenceQuery}/>:
      <Alert severity="info">対象のタスクを確認できません。</Alert>)}
     {page==='behavior'&&metrics?.operationLedger&&
      <OperationLedger key={key} data={metrics.operationLedger} query={evidenceQuery} unit={granularity}/>}
    </>}
  </main>
 </div></ThemeProvider>;
}

createRoot(document.getElementById('root')!).render(<App/>);
