import React,{useEffect,useRef} from 'react';
import * as echarts from 'echarts';

export function chartOptions(data:any[],options:any,kind='bar',stack=false,dark=false):echarts.EChartsOption{
 const color=dark?'#d1d5db':'#475569';
 const keys=[...new Set(data.map(d=>d.key))];
 const groups=[...new Set(data.map(d=>d.group))];
 const scatter=kind==='scatter',horizontal=!!options?.horizontal;
 const overlay=kind==='bar'&&!horizontal&&!!options?.trendOverlay&&(stack||groups.length===1);
 const indexed=new Map<any,Map<any,any>>();
 for(const d of data){
  if(!indexed.has(d.group))indexed.set(d.group,new Map());
  const m=indexed.get(d.group)!;
  if(!m.has(d.key))m.set(d.key,d.value);
 }
 const barsOrLines=groups.map(g=>({
   name:g,type:kind,stack:stack?'total':undefined,barMaxWidth:40,cursor:options?.interactive?'pointer':'default',
   ...(kind==='line'?{showSymbol:keys.length<=40,symbolSize:6,connectNulls:false,lineStyle:{width:2}}:{}),
   data:scatter?data.filter(d=>d.group===g).map(d=>[d.key,d.value]):keys.map(k=>indexed.get(g)?.get(k)??null),
 }));
 const series:echarts.SeriesOption[]=barsOrLines as echarts.SeriesOption[];
 if(overlay){
  // A single series repeats the bar height; stacked bars use the complete stack total.
  // Null or absent observations must leave a gap rather than invent a total.
  const totals=keys.map(k=>{
   const values=groups.map(g=>indexed.get(g)?.get(k));
   return values.every(v=>typeof v==='number'&&Number.isFinite(v))?values.reduce((n,v)=>n+v,0):null;
  });
  const stroke=dark?'#e4e9f2':'#26364c';
  series.push({
   name:stack?'合計の推移':'使用量の推移',
   type:'line',data:totals,z:10,connectNulls:false,smooth:false,cursor:options?.interactive?'pointer':'default',
   symbol:'circle',showSymbol:keys.length<=40,symbolSize:6,
   lineStyle:{color:stroke,width:2.5},itemStyle:{color:stroke,borderColor:dark?'#1e1f20':'#fff',borderWidth:1},
  });
 }
 return {
  animation:false,
  color:['#3478d4','#e68a39','#6d65bd','#299d85','#c85e80','#638b3d','#a96cc2','#8294a8','#a66c36','#5aafc2'],
  textStyle:{color},
  tooltip:{trigger:scatter?'item':'axis',renderMode:'richText',...options?.tooltip},
  legend:{show:series.length>1,type:'scroll',bottom:0,textStyle:{color},...(overlay?{selectedMode:false}:{})},
  grid:{left:horizontal?10:42,right:32,top:38,bottom:65,containLabel:true},
  xAxis:horizontal?{
   type:'value',name:options?.unit??'件数',max:options?.xMax,minInterval:options?.xMinInterval,
   ...(options?.centerXAxisName?{nameLocation:'middle',nameGap:28}:{}),
   axisLabel:{color,formatter:options?.xAxisLabelFormatter??((v:number)=>v.toLocaleString('ja-JP',{maximumFractionDigits:1}))},
  }:{
   type:scatter?'value':'category',data:scatter?undefined:keys,
   axisLabel:{color,rotate:0,hideOverlap:true,interval:Math.max(0,Math.ceil(keys.length/10)-1),
    formatter:(v:string)=>/^\d{4}-\d{2}-\d{2} /.test(v)?v.slice(5,10)+' '+v.slice(11):/^\d{4}-\d{2}-\d{2}$/.test(v)?v.slice(5):v},
   nameLocation:'middle',nameGap:32,name:options?.axes?.bottom?.title,
  },
  yAxis:horizontal?{
   type:'category',data:keys,inverse:true,axisLabel:{color,interval:0,width:options?.categoryLabelWidth??210,overflow:'truncate'},
  }:{
   type:'value',name:options?.axes?.left?.title,nameGap:12,min:options?.yMin,max:options?.yMax,
   minInterval:options?.axes?.left?.title==='件'?1:undefined,
   axisLabel:{color,formatter:(v:number)=>Math.abs(v)>=1e6?`${v/1e6}M`:Math.abs(v)>=1e3?`${v/1e3}K`:String(v)},
   splitLine:{lineStyle:{color:dark?'#374151':'#e5e7eb'}},
  },
  series,
 };
}

export function Chart({data,options,kind='bar',stack=false,onPoint}:any){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!ref.current)return;
  const el=ref.current;
  const c=echarts.init(el);
  const labelWidth=()=>Math.max(56,Math.min(210,Math.floor(el.clientWidth*.42)));
  let categoryLabelWidth=labelWidth();
  c.setOption(chartOptions(data,{...options,interactive:!!onPoint,categoryLabelWidth},kind,stack,!!el.closest('.dark')));
  if(onPoint)c.on('click','series',event=>{
   if(typeof event.value==='number')onPoint(event.name,event.seriesName);
  });
  const ro=new ResizeObserver(()=>{
   const width=labelWidth();
   if(options?.horizontal&&width!==categoryLabelWidth){
    categoryLabelWidth=width;
    c.setOption({yAxis:{axisLabel:{width}}});
   }
   c.resize();
  });
  ro.observe(el);
  return()=>{ro.disconnect();c.dispose()};
 },[data,options,kind,stack,onPoint]);
 return <div ref={ref} style={{height:options?.height??(options?.horizontal?520:300),width:'100%'}}/>;
}
export const SimpleBarChart=(p:any)=><Chart {...p}/>;
export const StackedBarChart=(p:any)=><Chart {...p} stack/>;
export const LineChart=(p:any)=><Chart {...p} kind="line"/>;
export const ScatterChart=(p:any)=><Chart {...p} kind="scatter"/>;
