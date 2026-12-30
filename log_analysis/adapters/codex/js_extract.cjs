// Parse only: never evaluate logged JavaScript.
const ts = require(process.env.CODEX_TS || '../../../frontend/node_modules/typescript');
const readline = require('node:readline');
function literal(n) {
 if (!n) return undefined;
 if(ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
 if(ts.isArrayLiteralExpression(n)) {const a=n.elements.map(literal);return a.every(x=>typeof x==='string')?a:undefined;}
 if(ts.isObjectLiteralExpression(n)){const o=Object.create(null);for(const p of n.properties){if(ts.isPropertyAssignment(p)&&(ts.isIdentifier(p.name)||ts.isStringLiteral(p.name)))o[p.name.text]=literal(p.initializer);}return o;}
}
function parse(code){const f=ts.createSourceFile('log.js',code,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);const out=[];if(f.parseDiagnostics.length)return out;
 function visit(n){if(ts.isCallExpression(n)){const e=n.expression;if(ts.isPropertyAccessExpression(e)&&ts.isIdentifier(e.expression)&&e.expression.text==='tools')out.push({name:e.name.text,args:literal(n.arguments[0])??{}});else if(ts.isElementAccessExpression(e)&&ts.isIdentifier(e.expression)&&e.expression.text==='tools')out.push({name:literal(e.argumentExpression)??'dynamic_tool',args:literal(n.arguments[0])??{}});else if(ts.isPropertyAccessExpression(e)&&ts.isIdentifier(e.expression)&&e.expression.text==='ALL_TOOLS')out.push({name:'tool_discovery',args:{}});}ts.forEachChild(n,visit);}visit(f);return out;}
readline.createInterface({input:process.stdin,crlfDelay:Infinity}).on('line',line=>{try{console.log(JSON.stringify(parse(JSON.parse(line))))}catch{console.log('[]')}});
