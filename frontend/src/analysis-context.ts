import {previousRange,type DateRange} from './period-analysis';
import {cohortDefaults,type CohortOptions} from './similarity';
import type {SignalKind} from './activity-cost';

export const pages={overview:'概要',efficiency:'作業効率の比較',behavior:'行動分析',work:'開発プロセス',period:'期間比較',session:'セッション',quality:'データ管理'};
export type Page=keyof typeof pages;
export type Granularity='時間'|'日'|'月';
export type ExploreOptions={x:string;y:string;effort:string;tolerance:number};
export const exploreDefaults:ExploreOptions={x:'events',y:'total',effort:'',tolerance:20};
export type Bucket={key:string;unit:Granularity};
export type PeriodCohort={ids:ReadonlySet<string>;contextIds?:ReadonlySet<string>;label:string;range:DateRange};
type Inherited<T>={value:T;from:Page};
export type View={
 page:Page;
 range:DateRange;
 directory:string;
 source:string;
 model:string;
 granularity:Granularity;
 baseline:DateRange|null;
 cohortOptions:CohortOptions;
 explore:ExploreOptions;
 periodOptions:ExploreOptions;
 exploreOpen:boolean;
 overviewChoice:string;
 workChoice:string;
 workGrouping:'observed'|'intent';
 purpose?:string;
 activityComparePurpose?:string;
 activityPhase?:string;
 activityLine?:number;
 activitySignal?:SignalKind;
 bucket?:Inherited<Bucket>;
 work?:Inherited<string>;
 behavior?:Inherited<string>;
 periodCohort?:Inherited<PeriodCohort>;
 session?:string;
};
export type Navigation={view:View;trail:View[]};
export type Drill=
 | {page:'work'|'behavior';bucket:Bucket}
 | {page:'behavior'|'efficiency';work:string}
 | {page:'session';behavior:string}
 | {page:'session';session:string;activityPhase?:string;activityLine?:number}
 | {page:'work';periodCohort:PeriodCohort;activityPhase?:string;activitySignal?:SignalKind}
 | {page:'behavior'};

export function initialNavigation(directory=''):Navigation{
 return {trail:[],view:{page:'overview',range:{start:'',end:''},directory,source:'',model:'',granularity:'日',
  baseline:null,cohortOptions:cohortDefaults,explore:exploreDefaults,periodOptions:exploreDefaults,exploreOpen:false,overviewChoice:'',workChoice:'',workGrouping:'observed'}};
}

export function drill(navigation:Navigation,target:Drill):Navigation{
 const from=navigation.view.page;
 const view:View={...navigation.view,page:target.page,session:undefined,behavior:undefined,activityPhase:undefined,activityLine:undefined,activitySignal:undefined};
 if('bucket' in target)view.bucket={from,value:target.bucket};
 if('work' in target)view.work={from,value:target.work};
 if('behavior' in target)view.behavior={from,value:target.behavior};
 if('session' in target){
  view.session=target.session;
  if(view.periodCohort&&!view.periodCohort.value.ids.has(target.session))view.periodCohort=undefined;
 }
 if('activityPhase' in target)view.activityPhase=target.activityPhase;
 if('activityLine' in target)view.activityLine=target.activityLine;
 if('activitySignal' in target)view.activitySignal=target.activitySignal;
 if('periodCohort' in target){
  view.periodCohort={from,value:target.periodCohort};
  view.range=target.periodCohort.range;
 }
 return {view,trail:[...navigation.trail,navigation.view]};
}

export function goBack(navigation:Navigation):Navigation{
 const previous=navigation.trail.at(-1);
 return previous?{view:previous,trail:navigation.trail.slice(0,-1)}:navigation;
}

export function openPage(navigation:Navigation,page:Page):Navigation{
 const view=navigation.view;
 if(page===view.page)return navigation;
 // A sidebar jump starts another analysis with the common filters from the original view.
 const original=navigation.trail[0]??view;
 return {trail:[],view:{...original,page,session:undefined,activityPhase:undefined,activityLine:undefined,activitySignal:undefined,baseline:original.baseline??(page==='period'?previousRange(original.range):null)}};
}
