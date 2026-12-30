import React,{useMemo} from 'react';
import {SimpleBarChart,StackedBarChart} from './charts';

export type TrendPoint={key:string;group:string;value:number|null};
type Options={height?:number|string;axes?:{left?:{title?:string};bottom?:{title?:string}}};

/** The bar and the overlaid line share a zero-based scale covering the largest stack. */
export function trendAxisMax(data:TrendPoint[],stack:boolean):number|undefined{
 const totals=new Map<string,number>();
 let max=0,found=false;
 for(const {key,value} of data){
  if(value==null||!Number.isFinite(value))continue;
  found=true;
  const v=stack?(totals.get(key)??0)+value:value;
  if(stack)totals.set(key,v);
  max=Math.max(max,v);
 }
 if(!found)return undefined;
 if(max===0)return 1;
 // Five human-readable intervals, always rounding up instead of clipping data.
 const rawStep=max/5;
 const power=10**Math.floor(Math.log10(rawStep));
 const step=([1,2,2.5,5,10].find(n=>n*power>=rawStep)??10)*power;
 return Math.ceil(max/step)*step;
}

export function TrendCharts({data,options,stack=false,onPoint}:{data:TrendPoint[];options?:Options;stack?:boolean;onPoint?:(key:string)=>void}){
 const shared=useMemo(()=>({...options,yMin:0,yMax:trendAxisMax(data,stack),trendOverlay:true}),[data,options,stack]);
 const Bars=stack?StackedBarChart:SimpleBarChart;
 if(!data.length)return <p>対象データがありません</p>;
 return <div role="group" aria-label="棒グラフと折れ線グラフ">
  <Bars data={data} options={shared} onPoint={onPoint}/>
 </div>;
}
