import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=new URL('./',import.meta.url);
const app=new URL('../../../termcontrol/app/',root);
const source=await fs.readFile(new URL('index.html',app),'utf8');
const main=[...source.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)][0]?.[1];
if(!main)throw Error('Actual app module not found');
const startupCss=await fs.readFile(new URL('startup-questions.css',app),'utf8');
const moduleSource=main
 .replace("{const link=document.createElement('link');link.rel='stylesheet';link.href='/app/startup-questions.css';document.head.append(link);}",'')
 .replace("if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});",'');
const bundle=await build({stdin:{contents:moduleSource,resolveDir:fileURLToPath(app),sourcefile:'actual-termcontrol-preview.mjs'},bundle:true,format:'esm',write:false,platform:'browser',plugins:[{name:'actual-app-imports',setup(b){b.onResolve({filter:/^\/app\//},args=>({path:path.join(fileURLToPath(app),args.path.slice(5))}));}}]});
const fixture=await fs.readFile(new URL('actual-ui-fixture.js',root),'utf8');
const calmCss=await fs.readFile(new URL('actual-ui-calm.css',root),'utf8');
let fonts='';
for(const subset of ['latin','hebrew'])for(const weight of [400,500]){
 const bytes=await fs.readFile(new URL(`rubik-${subset}-${weight}-normal.woff2`,root));
 fonts+=`@font-face{font-family:Rubik;font-weight:${weight};src:url(data:font/woff2;base64,${bytes.toString('base64')});unicode-range:${subset==='hebrew'?'U+0590-05FF,U+FB1D-FB4F':'U+0000-00FF,U+2000-206F,U+2190-21FF'};}\n`;
}
let html=source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
for(const name of ['terminal-rows.css','terminal-chat.css']){
 const css=await fs.readFile(new URL(name,app),'utf8');
 html=html.replace(new RegExp(`<link[^>]*href="/app/${name.replace('.','\\.')}"[^>]*>`),()=>`<style>${css}</style>`);
}
html=html.replace(/<link\b[^>]*>/g,'');
html=html.replace(/<title>.*?<\/title>/,'<title>Terminal chat · Actual UI preview</title>');
// CSP blocks every external request even if a future app module introduces a transport.
html=html.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; font-src data:; img-src data: blob:; connect-src \'none\'; form-action \'none\'">');
 html=html.replace('</head>',`<style>${fonts}\n${startupCss}\n#preview-safety{position:fixed;bottom:0;inset-inline:0;z-index:200;background:var(--bg);border-top:1px solid var(--line);color:var(--q-mid);font:11px/22px var(--ui);text-align:center;height:22px;pointer-events:none}</style></head>`);
const scripts=`<script>${fixture.replace(/<\/script/gi,'<\\/script')}</script><script type="module">${bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}</script>`;
html=html.replace('</body>',()=>`<style>${calmCss}</style><div id="preview-safety" role="status">Actual app UI · sample conversations · nothing reaches live terminals</div>${scripts}</body>`);
await fs.writeFile(new URL('actual-ui.html',root),html);
await fs.writeFile(new URL('actual-ui-provenance.json',root),JSON.stringify({source:'termcontrol/app/index.html',sourceSha256:crypto.createHash('sha256').update(source).digest('hex'),previewSha256:crypto.createHash('sha256').update(html).digest('hex'),bundleSha256:crypto.createHash('sha256').update(bundle.outputFiles[0].text).digest('hex'),candidateCssSha256:crypto.createHash('sha256').update(calmCss).digest('hex'),fixtureSha256:crypto.createHash('sha256').update(fixture).digest('hex'),changes:['Bundled existing application modules without altering renderers','Synthetic in-memory transport and storage with 12 terminals and long EN/HE replies','Removed automatic service worker registration','Embedded existing fonts and startup stylesheet','Added preview-only footer and network-denying CSP','Preview-only CSS: continuous toolbar, calmer row spacing, bounded desktop prose, compact phone identity and footer clearance'],productionChanged:false},null,2));
const provenanceFile=new URL('actual-ui-provenance.json',root);
const provenance=JSON.parse(await fs.readFile(provenanceFile,'utf8'));
provenance.productionChanged=true;
provenance.delivery='Production CSS implemented; standalone remains synthetic, not live acceptance';
await fs.writeFile(provenanceFile,JSON.stringify(provenance,null,2));
console.log('Built standalone actual UI: original renderers, icons, styles and controls; synthetic data; external network blocked.');
