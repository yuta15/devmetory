import {previousRange,type DateRange} from './period-analysis';
import {cohortDefaults,type CohortOptions} from './similarity';
import type {SignalKind} from './activity-cost';

export const axes={usage:'利用量',work:'作業',behavior:'操作分析',period:'変化'} as const;
export const pages={overview:'トップ',tasks:'タスク一覧',...axes,session:'個別記録',task:'タスク詳細',quality:'データ管理'};
export type Axis=keyof typeof axes;
export const primaryPages=['overview','tasks','behavior'] as const;
export type DashboardPage=typeof primaryPages[number]|'task';
export type Page=keyof typeof pages;
export type Granularity='時間'|'日'|'週'|'月';
export type ExploreOptions={x:string;y:string;effort:string;tolerance:number};
export const exploreDefaults:ExploreOptions={x:'events',y:'total',effort:'',tolerance:20};
export type TaskRef={id:string;line:number};
export type TaskFilter={session:string;taskId:string;min:number|null;max:number|null;page:number;startAt:string;endAt:string};
export const defaultTaskFilter:TaskFilter={session:'',taskId:'',page:0,min:null,max:null,startAt:'',endAt:''};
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
 compareOpen:boolean;
 workDetailsOpen:boolean;
 overviewChoice:string;
 workChoice:string;
 filePath:string;
 workGrouping:'observed'|'intent';
 purpose?:string;
 activityComparePurpose?:string;
 activityPhase?:string;
 activityLine?:number;
 activitySignal?:SignalKind;
 bucket?:Inherited<Bucket>;
 work?:Inherited<string>;
 behavior?:Inherited<string>;
 reference?:Inherited<string>;
 periodCohort?:Inherited<PeriodCohort>;
 session?:string;
 task?:TaskRef;
 taskListPage?:number;
 ledgerFilter?:TaskFilter;
 taskPurpose?:string;
};
export type Navigation={view:View;trail:View[]};
export type Drill=
 | {page:'work'|'behavior';bucket:Bucket}
 | {page:'behavior'|'work';work:string}
 | {page:'session';reference:string;session:string;activityLine:number}
 | {page:'session';behavior:string}
 | {page:'task';task:TaskRef}
 | {page:'session';session:string;activityPhase?:string;activityLine?:number}
 | {page:'work'|'behavior';periodCohort:PeriodCohort;filePath?:string;activityPhase?:string;activitySignal?:SignalKind}
 | {page:'behavior'|'session'|'quality'};

export function initialNavigation(directory=''):Navigation{
 return {trail:[],view:{page:'overview',range:{start:'',end:''},directory,source:'',model:'',granularity:'日',
  baseline:null,cohortOptions:cohortDefaults,explore:exploreDefaults,periodOptions:exploreDefaults,exploreOpen:false,compareOpen:false,workDetailsOpen:false,overviewChoice:'',workChoice:'',filePath:'',workGrouping:'observed'}};
}

export function drill(navigation:Navigation,target:Drill):Navigation{
 const from=navigation.view.page;
 const view:View={...navigation.view,page:target.page,session:undefined,task:target.page==='task'?target.task:undefined,behavior:undefined,reference:undefined,activityPhase:undefined,activityLine:undefined,activitySignal:undefined};
 if(target.page==='work'){view.taskListPage=undefined;view.taskPurpose=undefined}
 if('bucket' in target)view.bucket={from,value:target.bucket};
 if('work' in target){
  view.work={from,value:target.work};
  if(target.page==='work')view.compareOpen=true;
 }
 if('behavior' in target)view.behavior={from,value:target.behavior};
 if('reference' in target)view.reference={from,value:target.reference};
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
  if(target.page==='behavior')view.filePath=target.filePath??'';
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
 return {trail:[],view:{...original,page,session:undefined,task:undefined,taskListPage:undefined,taskPurpose:undefined,activityPhase:undefined,activityLine:undefined,activitySignal:undefined,baseline:original.baseline??(page==='period'?previousRange(original.range):null)}};
}
