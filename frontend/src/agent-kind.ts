import type {Agent} from './activity';
export const agentKind=(a?:Agent)=>a?.parent_id||a?.source==='subagent'?'子エージェント':a&&['cli','vscode','exec','appServer','app_server'].includes(a.source||'')?'メインセッション':'種別不明';
