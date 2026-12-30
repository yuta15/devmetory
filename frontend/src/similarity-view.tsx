import React,{useMemo,useState} from 'react';
import {TextField,MenuItem,Button,FormControlLabel,Checkbox} from '@mui/material';
import {buildIndex,compareWork,findPeers,efficiency,defaults,cohortDefaults,type PromptFeature,type SessionRecord,type PhaseRow,type MatchMode,type MetricKey,type CohortOptions,type CaseComparison} from './similarity';
import {WORK_NAMES} from './work-analysis';
import {PercentField} from './number-field';

const labels:Record<MetricKey,string>={total:'総トークン',uncached:'非キャッシュ入力',output:'出力トークン',users:'追加指示',reads:'読込',searches:'検索',edits:'変更',tests:'検証'};
const fmt=(v:number|null|undefined)=>v==null?'—':v.toLocaleString('ja-JP',{maximumFractionDigits:1});
const pct=(v:number)=>v.toLocaleString('ja-JP',{maximumFractionDigits:1})+'%';
const ratio=(v:number|null)=>v==null?'—':fmt(v)+' 倍';
const workName=(v:string)=>WORK_NAMES[v]??v;
function Empty({title,children}:{title:string;children:React.ReactNode}){return <div className="analysis-empty" role="status"><strong>{title}</strong><div>{children}</div></div>}
function Stat({label,value,sub}:{label:string;value:string;sub:string}){return <div className="metric sim-metric"><span>{label}</span><b>{value}</b><small>{sub}</small></div>}
function MetricPairs({items,onSelect,metric}:{items:CaseComparison[];onSelect:(id:string)=>void;metric:MetricKey}){
 return <div className="work-table-scroll"><table className="work-table comparison-cases"><thead><tr>{['作業・日付',labels[metric]+'（実測）','近い作業の中央値','差','中央値比','比較件数','詳細'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{items.map(c=><tr key={c.row.id}><td><strong>{workName(c.row.work)}</strong><small className="work-evidence">{c.row.date||'日付不明'} · {c.row.model}</small></td><td>{fmt(c.observed)}</td><td>{fmt(c.baseline)}</td><td>{c.difference>=0?'+':''}{fmt(c.difference)}</td><td className="emphasis">{ratio(c.ratio)}</td><td>{c.peers.length}</td><td><Button variant="text" size="small" onClick={()=>onSelect(c.row.id)} aria-label={`${c.row.date||''} ${workName(c.row.work)} の記録を開く`}>詳細</Button></td></tr>)}</tbody></table></div>
}
export function SimilarityView({rows,actions,prompts,ready,onSelect,options,onOptions,scoped=false}:{rows:SessionRecord[];actions:PhaseRow[];prompts:PromptFeature[];ready:boolean;onSelect:(id:string)=>void;options:CohortOptions;onOptions:(value:CohortOptions)=>void;scoped?:boolean}){
 const [advanced,setAdvanced]=useState(false);
 const index=useMemo(()=>buildIndex(rows,actions,prompts),[rows,actions,prompts]);
 const update=<K extends keyof CohortOptions>(k:K,v:CohortOptions[K])=>onOptions({...options,[k]:v});
 const result=useMemo(()=>compareWork(index,options),[index,options]);
 const choices=useMemo(()=>[...new Set(index.rows.map(r=>r.work))].sort((a,b)=>workName(a).localeCompare(workName(b),'ja')),[index]);
 const categoryStillAvailable=!options.category||choices.includes(options.category);
 const hasComparisons=result.cases.length>0;
 const unit=['total','uncached','output'].includes(options.metric)?'tokens':'件';
 return <>
 <section className="panel analysis-condition">
  <h3>比較する作業</h3>
  <p className="muted intro">同じ種類・近い規模の作業と比べ、消費や操作が大きい記録を自動で見つけます。</p>
  <div className="analysis-grid primary-controls">
   {!scoped&&<TextField select fullWidth size="small" label="作業内容" value={options.category} onChange={e=>update('category',e.target.value)}>
    <MenuItem value="">すべての作業</MenuItem>
    {!categoryStillAvailable&&<MenuItem value={options.category}>{workName(options.category)}（期間内なし）</MenuItem>}
    {choices.map(v=><MenuItem key={v} value={v}>{workName(v)}</MenuItem>)}
   </TextField>}
   <TextField select fullWidth size="small" label="確認する指標" value={options.metric} onChange={e=>update('metric',e.target.value as MetricKey)}>
    {Object.entries(labels).map(([k,v])=><MenuItem value={k} key={k}>{v}</MenuItem>)}
   </TextField>
  </div>
  <p className="condition-summary">同じ作業分類 · {options.matchModel?'同モデル・推論レベル':'モデル横断'} · {options.matchRole?'同じ役割':'役割横断'} · {options.tolerance<0?'規模制限なし':`更新記録数 ±${pct(options.tolerance*100)}`}</p>
  <details className="advanced-controls" open={advanced} onToggle={e=>setAdvanced(e.currentTarget.open)}>
   <summary>比較条件を調整</summary>
   <div className="analysis-grid three-cols">
    <TextField select fullWidth size="small" label="近い作業の選び方" value={options.mode} onChange={e=>update('mode',e.target.value as MatchMode)}>
     <MenuItem value="category">作業分類と規模（標準）</MenuItem>
     <MenuItem value="behavior">操作の流れも近い</MenuItem>
     <MenuItem value="prompt" disabled={!ready}>依頼文も近い</MenuItem>
     <MenuItem value="combined" disabled={!ready}>依頼文と操作の両方が近い</MenuItem>
    </TextField>
    <PercentField label="近さの下限" value={Math.round(options.threshold*100*100)/100} onChange={v=>update('threshold',v/100)} disabled={options.mode==='category'} helperText={options.mode==='category'?'標準では使用しません':'高いほど厳しく比較します'}/>
    <PercentField label="作業規模の許容差" value={options.tolerance<0?50:Math.round(options.tolerance*100*100)/100} onChange={v=>update('tolerance',v/100)} max={1000} disabled={options.tolerance<0} helperText="更新記録数の差（±）"/>
   </div>
   <div className="sim-checks">
    <FormControlLabel control={<Checkbox size="small" checked={options.matchModel} onChange={e=>update('matchModel',e.target.checked)}/>} label="モデル・推論レベルを揃える"/>
    <FormControlLabel control={<Checkbox size="small" checked={options.matchRole} onChange={e=>update('matchRole',e.target.checked)}/>} label="エージェントの役割を揃える"/>
    <FormControlLabel control={<Checkbox size="small" checked={options.tolerance<0} onChange={e=>update('tolerance',e.target.checked?-1:.5)}/>} label="規模に制限を設けない"/>
    <Button size="small" onClick={()=>onOptions({...cohortDefaults,category:options.category,metric:options.metric})}>標準に戻す</Button>
   </div>
   <p className="muted">近さは指示文の単語・操作の順序から算出する指標で、正解確率ではありません。両方を選んだ場合は指示65%、行動35%。</p>
  </details>
 </section>
 <div className="metrics cohort-metrics">
  <Stat label="対象の作業" value={fmt(result.selected)+' 件'} sub="期間内に記録全体が収まる作業"/>
  <Stat label="比較できた作業" value={fmt(result.cases.length)+' 件'} sub="別の近い作業が3件以上ある"/>
  <Stat label="中央値の1.5倍以上" value={fmt(result.high.length)+' 件'} sub={result.ratioN?`${pct(result.high.length/result.ratioN*100)}（倍率を計算できた ${result.ratioN} 件中）`:'倍率を計算できる比較なし'}/>
 </div>
 {!hasComparisons?<section className="panel"><Empty title={result.selected?'比較に必要な記録が足りません':'この期間・作業分類に対象がありません'}>
  <p>{result.selected?'近い作業が3件以上ある場合に比較結果を表示します。比較条件を広げるか、対象期間を広げてください。':'作業内容または期間を変更してください。'}</p>
  {result.selected>0&&<Button variant="outlined" size="small" onClick={()=>setAdvanced(true)}>比較条件を調整</Button>}
 </Empty></section>:<>
 <section className="panel">
  <h3>近い作業の中央値の1.5倍以上だった割合</h3>
  <p className="muted">各記録の {labels[options.metric]} を、条件が近い別の作業（3〜20件）の中央値と比較します。中央値の1.5倍以上の割合を作業分類ごとに表示します。</p>
  <div className="cohort-chart">
   <div className="cohort-chart-head"><span>作業内容</span><span>1.5倍以上の割合</span><span>該当 / 比較可能</span></div>
   {result.byWork.map(g=><div className="cohort-chart-row" key={g.work}><div>{workName(g.work)}<small>{g.matched} / {g.total} 件比較</small></div><div className="cohort-meter"><div className="cohort-track" role="img" aria-label={g.ratioN?pct(g.high/g.ratioN*100):'算出不可'}>{g.ratioN>0&&<div style={{width:`${g.high/g.ratioN*100}%`}}/>}</div><strong>{g.ratioN?pct(g.high/g.ratioN*100):'—'}</strong></div><span>{g.ratioN?`${g.high} / ${g.ratioN}`:'—'}</span></div>)}
  </div>
  <p className="analysis-note">割合が高い分類から、読込・検索・追加指示などの差を調べると、改善候補を探せます。値が大きいことだけで非効率とは判断できません。</p>
 </section>
 <section className="panel">
  <h3>{labels[options.metric]}が特に大きかった作業</h3>
  <p className="muted">基準の中央値に対して1.5倍以上の記録を倍率順に最大10件表示します。実測と基準の差は {unit} 単位です。</p>
  {result.high.length?<MetricPairs items={result.high.slice(0,10)} metric={options.metric} onSelect={onSelect}/>:<Empty title="1.5倍以上の記録はありません">現在の比較条件で倍率を算出できた作業が対象です。</Empty>}
  {result.zero.length>0&&<><h4>基準値が0の作業（倍率なし）</h4><MetricPairs items={result.zero.slice(0,5)} metric={options.metric} onSelect={onSelect}/></>}
 </section>
 </>}
 <details className="panel coverage-details"><summary>比較対象に含まれなかった記録</summary><dl className="coverage-list">{Object.entries({'期間の外にも記録がある':rows.length-index.rows.length,'作業分類が不明':result.excluded.unclassified,'指標の記録なし':result.excluded.missingMetric,'条件の近い作業が3件未満':result.excluded.fewCandidates,'依頼文・操作情報が不足':result.excluded.missingFeatures,'近さの下限を満たす作業が3件未満':result.excluded.lowSimilarity}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v} 件</dd></div>)}</dl><p className="muted">内部の集計単位はセッションです。複数の作業を含む可能性があり、子エージェントの使用量を親に合算していません。</p></details>
 </>;
}

// Individual peer inspection belongs in the Session tab, not the work overview.
export function SessionComparison({row,rows,actions,prompts}:{row:SessionRecord;rows:SessionRecord[];actions:PhaseRow[];prompts:PromptFeature[]}){
 const index=useMemo(()=>buildIndex(rows,actions,prompts),[rows,actions,prompts]);
 const result=useMemo(()=>findPeers(index,row.id,{...defaults,mode:'behavior',threshold:.45,matchWork:true}),[index,row.id]);
 if(!row.complete)return <Empty title="期間内の記録が一部です">期間を広げてから比較してください。</Empty>;
 if(result.matches.length<3)return <Empty title="近い作業が3件未満です">同じ作業分類・役割・モデルで、行動が近い作業との比較に必要な記録がありません。</Empty>;
 const peers=result.matches.slice(0,20);
 return <><p className="muted">同じ作業分類・役割・モデルで行動が近い {peers.length} 件の中央値（規模±50%、行動類似度45%以上）と比較します。</p><div className="work-table-scroll"><table className="work-table"><thead><tr><th>指標</th><th>選択した記録</th><th>近い作業の中央値</th><th>比較件数</th><th>差（%）</th></tr></thead><tbody>{efficiency(row,peers.map(p=>p.row)).map(m=><tr key={m.field}><td>{labels[m.field]}</td><td>{fmt(m.target)}</td><td>{fmt(m.median)}</td><td>{m.n}</td><td>{m.delta==null?'—':(m.delta>=0?'+':'')+pct(m.delta)}</td></tr>)}</tbody></table></div></>
}
