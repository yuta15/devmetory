import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToString} from 'react-dom/server';
import * as echarts from 'echarts';
const server=await createServer({server:{middlewareMode:true},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
const h=React.createElement;
const render=component=>renderToString(component).replace(/<!--.*?-->/g,'');
try{
 const {SimilarityView}=await server.ssrLoadModule('/src/similarity-view.tsx');
 const {SessionSummary}=await server.ssrLoadModule('/src/session-summary.tsx');
 const {PeriodControls}=await server.ssrLoadModule('/src/period-controls.tsx');
 const {TrendCharts,trendAxisMax}=await server.ssrLoadModule('/src/trend-charts.tsx');
 const {chartOptions}=await server.ssrLoadModule('/src/charts.tsx');
 const {Explore}=await server.ssrLoadModule('/src/explore.tsx');
 const {PercentField}=await server.ssrLoadModule('/src/number-field.tsx');
 const {WorkView}=await server.ssrLoadModule('/src/work-view.tsx');
 const row=(id,total)=>({id,total,model:'m',effort:'low',role:'main',events:10,uncached:10,output:2,users:1,reads:4,searches:1,edits:2,tests:1,work:'design',complete:true,date:'2026-12-29'});
 const rows=[row('a',100),row('b',120),row('c',110),row('d',500)];
 const html=render(h(SimilarityView,{rows,actions:[],prompts:[],ready:true,onSelect:()=>{}}));
 assert.ok(html.includes('比較する作業')&&html.includes('総トークンが特に大きかった作業'));
 assert.ok(!html.includes('基準セッション（ID'));
 const empty=render(h(SimilarityView,{rows:rows.slice(0,1),actions:[],prompts:[],ready:true,onSelect:()=>{}}));
 assert.ok(empty.includes('比較に必要な記録が足りません')&&!empty.includes('近い作業の中央値の1.5倍以上だった割合'));
 const session=render(h(SessionSummary,{row:rows[0],rows,actions:[],prompts:[]}));
 assert.ok(session.includes('session-kpis')&&session.includes('操作の内訳')&&session.includes('近い作業と比較する'));
 const work=render(h(WorkView,{actions:[],files:[],agents:[],tokens:{a:100},covered:new Set(['a']),ready:true}));
 assert.ok(!work.includes('セッション別の根拠')&&!work.includes('work-sessions'));
 const a={start:'2026-12-20',end:'2026-12-23'},b={start:'2026-12-24',end:'2026-12-27'};
 const controls=render(h(PeriodControls,{a,b:a,onA:()=>{},onB:()=>{}}));assert.ok(controls.includes('AとBが同じ期間です'));
 const period=render(h(Explore,{rows:[row('a',100)],other:[row('b',300)],mode:'compare',periods:{a,b,excludedA:0,excludedB:0}}));
 assert.ok(period.includes('A 基準期間')&&period.includes('B 比較期間')&&period.includes('2026/12/20')&&period.includes('2026/12/24')&&period.includes('+200%'));
 const validControls=render(h(PeriodControls,{a,b,onA:()=>{},onB:()=>{},directory:h('div',null,'対象ディレクトリ')}));
 assert.ok(validControls.includes('filters period-filters')&&validControls.includes('対象ディレクトリ')&&validControls.includes('A 基準期間')&&validControls.includes('B 比較期間'));
 assert.ok(!validControls.includes('period-picker')&&!period.includes('period-legend')&&!period.includes('period-value-a'));
 const trendData=[{key:'2026-12-29',group:'初回指示',value:3},{key:'2026-12-29',group:'追加指示',value:6},{key:'2026-12-30',group:'初回指示',value:2},{key:'2026-12-30',group:'追加指示',value:null}];
 const trend=render(h(TrendCharts,{data:trendData,stack:true,options:{height:290,axes:{left:{title:'件'}}}}));
 assert.ok(trend.includes('aria-label="棒グラフと折れ線グラフ"'));
 assert.equal((trend.match(/height:290px/g)??[]).length,1);
 assert.equal(trendAxisMax(trendData,true),10);
 assert.equal(trendAxisMax(trendData,false),6);
 assert.equal(trendAxisMax([{key:'x',group:'g',value:0}],false),1);
 assert.equal(trendAxisMax([{key:'x',group:'g',value:null}],false),undefined);
 assert.ok(trendAxisMax([{key:'x',group:'g',value:120000001}],false)>=120000001);
 assert.ok(render(h(TrendCharts,{data:[trendData[0]]})).includes('折れ線グラフ'));
 assert.ok(render(h(TrendCharts,{data:[]})).includes('対象データがありません'));
 const options={yMin:0,yMax:trendAxisMax(trendData,true),axes:{left:{title:'件'}},trendOverlay:true};
 const tokenData=[{key:'2026-12-28',group:'総使用量',value:100},{key:'2026-12-29',group:'総使用量',value:240},{key:'2026-12-30',group:'総使用量',value:null},{key:'2026-12-31',group:'総使用量',value:80}];
 const tokenOptions={...options,yMax:trendAxisMax(tokenData,false),axes:{left:{title:'トークン'}}};
 for(const dark of [false,true]){
  const stacked=chartOptions(trendData,options,'bar',true,dark);
  assert.equal(stacked.yAxis.min,0);
  assert.equal(stacked.yAxis.max,10);
  assert.deepEqual(stacked.xAxis.data,['2026-12-29','2026-12-30']);
  assert.ok(stacked.series.slice(0,2).every(s=>s.type==='bar'&&s.stack==='total'));
  assert.deepEqual(stacked.series[0].data,[3,2]);
  assert.deepEqual(stacked.series[1].data,[6,null]);
  const total=stacked.series[2];
  assert.equal(total.type,'line');
  assert.deepEqual(total.data,[9,null]);
  assert.ok(!total.stack&&!total.connectNulls&&!total.smooth&&total.z>2);
  assert.equal(stacked.legend.selectedMode,false);
  const tokens=chartOptions(tokenData,tokenOptions,'bar',false,dark);
  assert.equal(tokens.series.length,2);
  assert.equal(tokens.series[0].type,'bar');
  assert.equal(tokens.series[1].type,'line');
  assert.deepEqual(tokens.series[1].data,tokens.series[0].data);
  assert.ok(!tokens.series[1].connectNulls&&tokens.series[1].z>2);
  const regular=chartOptions(tokenData,{axes:{left:{title:'トークン'}}},'bar',false,dark);
  assert.equal(regular.series.length,1);
  for(const [config,barIndex,lineIndex] of [[stacked,1,2],[tokens,0,1]]){
   const chart=echarts.init(null,null,{renderer:'svg',ssr:true,width:800,height:290});
   try{
    chart.setOption(config);
    const svg=chart.renderToSVGString();
    assert.ok(svg.includes('<svg')&&svg.includes('の推移'));
    const bar=chart.getModel().getSeriesByIndex(barIndex).getData().getItemLayout(0);
    const line=chart.getModel().getSeriesByIndex(lineIndex).getData().getLayout('points');
    assert.ok(Math.abs(bar.x+bar.width/2-line[0])<0.01);
    assert.ok(Math.abs(Math.min(bar.y,bar.y+bar.height)-line[1])<0.01);
   }finally{chart.dispose()}
  }
 }
 const n=render(h(PercentField,{label:'許容差',value:25,onChange:()=>{}}));assert.ok(n.includes('type="number"')&&n.includes('inputMode="decimal"')&&n.includes('value="25"'));
 console.log('UI render tests passed (work matching, period filters and table, bar/line overlays, shared axis and alignment, numeric entry, session summary).');
}finally{await server.close()}
