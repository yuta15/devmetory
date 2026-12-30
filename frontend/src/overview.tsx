import React,{useMemo} from 'react';
import {Autocomplete,Button,Paper,TextField,createFilterOptions} from '@mui/material';
import {StackedBarChart,SimpleBarChart} from './charts';
import {TrendCharts,type TrendPoint} from './trend-charts';
import {knownTotal,sum,type Records,type SnapshotIndex} from './analysis-data';
import type {Usage} from './snapshot';
import type {Bucket,Granularity} from './analysis-context';

const filterBuckets=createFilterOptions<string>({limit:100});
const fmt=(n:number)=>new Intl.NumberFormat('ja-JP',{maximumFractionDigits:1,notation:n>=10000?'compact':'standard'}).format(n);
function Stat({label,value,sub}:{label:string;value:string|number;sub:string}){
 return <Paper elevation={0} className="metric"><span>{label}</span><b>{value}</b><small>{sub}</small></Paper>;
}

type Props={records:Records;index:SnapshotIndex;buckets:Map<string,Usage[]>;bucketKey:(time:string)=>string;unit:Granularity;
 choice:string;onChoice:(value:string)=>void;onDrill:(page:'work'|'behavior',bucket:Bucket)=>void};
export function Overview({records,index,buckets,bucketKey,unit,choice,onChoice,onDrill}:Props){
 const data=useMemo(()=>{
  const known=records.tokens.filter(row=>row.input_tokens!=null&&row.cached_input_tokens!=null);
  const total=knownTotal(records.tokens,'total_tokens');
  const mainWithUsage=new Set(records.tokens.filter(row=>index.main.has(row.session_id)).map(row=>row.session_id));
  const covered=[...mainWithUsage].filter(id=>index.firstUser.has(id)).length;
  const instructions=new Map<string,{first:number;additional:number}>();
  let additional=0;
  for(const row of records.activity){
   if(row.kind!=='user_message'||!index.main.has(row.session_id))continue;
   const key=bucketKey(row.timestamp);
   const count=instructions.get(key)??{first:0,additional:0};
   if(index.firstUser.get(row.session_id)===row.line_no)count.first++;
   else{
    count.additional++;
    if(mainWithUsage.has(row.session_id))additional++;
   }
   instructions.set(key,count);
  }
  const usage:TrendPoint[]=[],output:TrendPoint[]=[],cache:TrendPoint[]=[];
  const validBuckets:string[]=[];
  for(const [key,rows] of buckets){
   const value=rows.length?knownTotal(rows,'total_tokens'):0;
   if(rows.length&&value!==null)validBuckets.push(key);
   usage.push({key,group:'総使用量',value});
   output.push({key,group:'出力',value:rows.length?knownTotal(rows,'output_tokens'):0});
   const complete=rows.filter(row=>row.input_tokens!=null&&row.cached_input_tokens!=null);
   const cached=rows.length?knownTotal(complete,'cached_input_tokens'):0;
   cache.push({key,group:'キャッシュ済み',value:cached},{key,group:'非キャッシュ',value:cached===null?null:Math.max(0,sum(complete,'input_tokens')-cached)});
  }
  const userSeries=[...new Set([...buckets.keys(),...instructions.keys()])].sort().flatMap(key=>[
   {key,group:'初回指示',value:instructions.get(key)?.first??0},{key,group:'追加指示',value:instructions.get(key)?.additional??0},
  ]);
  return {known,total,mainWithUsage,covered,additional,hasInstructions:instructions.size>0,usage,output,cache,validBuckets,userSeries};
 },[records,index,buckets,bucketKey]);
 const selected=data.validBuckets.includes(choice)?choice:'';
 const pick=(key:string)=>{if(data.validBuckets.includes(key))onChoice(key)};
 const input=sum(data.known,'input_tokens'),cached=sum(data.known,'cached_input_tokens');
 return <>
  <div className="metrics">
   <Stat label="総トークン使用量" value={data.total===null?'—':fmt(data.total)} sub={data.total===null?'総使用量の記録なし':`${data.total.toLocaleString()} tokens（記録分）`}/>
   <Stat label="メインセッション数" value={data.mainWithUsage.size} sub="期間内に使用量記録があるメイン"/>
   <Stat label="追加指示 / セッション" value={data.covered?(data.additional/data.covered).toFixed(1):'—'} sub={`指示記録あり ${data.covered} / ${data.mainWithUsage.size} メイン`}/>
   <Stat label="非キャッシュ入力" value={data.known.length?fmt(input-cached):'—'} sub={data.known.length?`内訳判明分 / キャッシュ率 ${input?(cached/input*100).toFixed(1)+'%':'—'}`:'内訳の記録なし'}/>
  </div>
  <section className="panel"><h3>利用量の推移</h3><p className="muted">期間別の総トークン使用量（記録分）。区間を選んで作業や行動を調べられます。</p>
   <TrendCharts data={records.tokens.length?data.usage:[]} options={{height:290,axes:{left:{title:'トークン'}}}} onPoint={data.validBuckets.length?pick:undefined}/>
   {data.validBuckets.length>0&&<div className="analysis-links">
    <Autocomplete size="small" options={data.validBuckets} value={selected||null} onChange={(_,key)=>onChoice(key??'')}
     filterOptions={filterBuckets}
     renderInput={props=><TextField {...props} label="掘り下げる集計区間（JST）"/>}/>
    <Button size="small" disabled={!selected} onClick={()=>onDrill('work',{key:selected,unit})}>開発プロセスを調べる</Button>
    <Button size="small" disabled={!selected} onClick={()=>onDrill('behavior',{key:selected,unit})}>行動を調べる</Button>
   </div>}
  </section>
  <section className="panel"><h3>ユーザーの操作量</h3>
   <p className="muted">識別済みメインセッションの指示記録。棒は初回指示と追加指示、線は合計件数です。</p>
   {data.hasInstructions?<TrendCharts data={data.userSeries} options={{height:290,axes:{left:{title:'件'}}}} stack/>:<p>選択期間に明示的な指示記録がありません。取得状況はデータ管理で確認できます。</p>}
  </section>
  <details><summary>入力・出力・キャッシュの内訳</summary>
   <section className="panel"><h3>入力トークン使用量</h3><p className="muted">内訳が判明している記録分。</p>{records.tokens.length?<StackedBarChart data={data.cache} options={{height:290,axes:{left:{title:'トークン'}}}}/>:<p>対象データがありません</p>}</section>
   <section className="panel"><h3>出力トークン</h3><p className="muted">推論は出力の内数。</p>{records.tokens.length?<SimpleBarChart data={data.output} options={{height:290,axes:{left:{title:'トークン'}}}}/>:<p>対象データがありません</p>}</section>
  </details>
 </>;
}
