import type {DashboardMetrics,Metrics,Scope} from '../server/metrics';

export type Metadata={version:string;latest:string|null;directories:string[];sources:string[];models:string[]};
export type {DashboardMetrics,Metrics,Scope};

async function request<T>(path:string,options?:RequestInit):Promise<T>{
 const response=await fetch('./api/'+path,options);
 if(!response.ok)throw Error((await response.json()).error);
 return response.json();
}

export const loadMetadata=()=>request<Metadata>('meta');
export const loadDashboard=(version:string,scope:Scope,signal:AbortSignal)=>request<DashboardMetrics>('metrics?view=dashboard',{
 method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version,scope}),signal,
});

export type LogEvidence={
 commands:{command:string;count:number}[];count:number;page:number;prompt:string|null;unavailable:number;
};
export const loadLogEvidence=(version:string,scope:Scope,page:number,signal:AbortSignal)=>request<LogEvidence>('log-evidence',{
 method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version,scope,page}),signal,
});
