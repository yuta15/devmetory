import type {Activity,Agent} from './activity';
import type {Action} from './behavior-analysis';
import type {PromptFeature} from './similarity';
import type {WorkFile} from './work-analysis';

export type Usage={session_id:string;event_no:number;timestamp:string;input_tokens:number|null;cached_input_tokens:number|null;cache_write_input_tokens?:number|null;output_tokens:number|null;reasoning_output_tokens:number|null;total_tokens:number|null;source:string;mismatch:number};
export type UsageActivityLink={session_id:string;event_no:number;line_no:number;method:'codex_window'|'assistant_response'};

export type Snapshot={
 tokens:Usage[];activityLinksReady:boolean;usageLinks:UsageActivityLink[];activity:Activity[];agents:Agent[];
 cwds:Record<string,string>;sources:Record<string,string>;actions:Action[];behaviorIds:string[];processIds:string[];
 structuredIds?:string[];workReady:boolean;files:WorkFile[];similarityReady:boolean;prompts:PromptFeature[];
 quality:Record<string,string|number|null>[];inventory:Record<string,number>;
};
export const emptySnapshot:Snapshot={tokens:[],activityLinksReady:false,usageLinks:[],activity:[],agents:[],cwds:{},sources:{},actions:[],behaviorIds:[],processIds:[],workReady:false,files:[],similarityReady:false,prompts:[],quality:[],inventory:{}};
