import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {viewHref} from '../../../termcontrol/bridge/question-view.mjs';
import crypto from 'node:crypto';
const root=new URL('./',import.meta.url);
const options=[['soft','A · Soft rows','Gentler text, smaller native icons and balanced spacing.'],['compact','B · Compact rows','A quieter navigation list with smaller icons and more conversations in view.'],['airy','C · Airy rows','More space, with the status on a separate line beneath the name and icon.']];
const receipts=[];
async function picture(file,alt){const data=await fs.readFile(new URL(file,root));receipts.push({file,sha256:crypto.createHash('sha256').update(data).digest('hex')});return `<img alt="${alt}" src="data:image/png;base64,${data.toString('base64')}" loading="eager">`;}
let sections='';
for(const [id,title,description] of options){
 const app=`https://control.in-theflow.com${viewHref(fileURLToPath(new URL(`option-${id}.html`,root)))}`;
 let pairs='';
 for(const [lang,label] of [['he','Hebrew / right to left'],['en','English / left to right']]){
  const content=`<p>${label} · <a href="${app}?lang=${lang}" target="_blank" rel="noopener">Try ${title}</a></p><div class="pair"><figure><figcaption>Desktop · same chat, revised list</figcaption>${await picture(`${id}-${lang}-1440-chat.png`,`${title}, ${label}, desktop`)}</figure><figure><figcaption>Phone · revised list</figcaption>${await picture(`${id}-${lang}-390-list.png`,`${title}, ${label}, phone list`)}</figure></div><details><summary>Phone chat · unchanged</summary><figure class="phone">${await picture(`${id}-${lang}-390-chat.png`,`${title}, ${label}, phone chat`)}</figure></details>`;
  pairs+=lang==='he'?content:`<details><summary>English desktop and phone</summary>${content}</details>`;
 }
 sections+=`<section id="${id}"><h2>${title}</h2><p>${description}</p>${pairs}</section>`;
}
const font=await fs.readFile(new URL('rubik-latin-400-normal.woff2',root));
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'"><title>Three quieter terminal lists</title><style>@font-face{font-family:Rubik;src:url(data:font/woff2;base64,${font.toString('base64')})}*{box-sizing:border-box}html{scroll-padding-top:76px}body{margin:0;background:#131312;color:#f2eee9;font:15px/1.6 Rubik,sans-serif}main{max-width:1640px;margin:auto;padding:28px}h1{font-size:26px;font-weight:400;margin:8px 0}h2{font-size:22px;font-weight:400;margin:0}p{max-width:78ch;color:#b0a89f}a{color:#d97757}nav{position:sticky;top:0;z-index:2;display:flex;flex-wrap:wrap;gap:8px;padding:12px 28px;background:#131312;border-bottom:1px solid #292623}nav a{display:block;padding:8px 16px;border:1px solid #292623;border-radius:8px;text-decoration:none;color:#f2eee9}nav a:hover,nav a:focus-visible{background:#292623}section{padding:28px 0;margin-top:20px;border-top:1px solid #292623;scroll-margin-top:12px}.pair{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:24px;align-items:start}figure{margin:0;min-width:0}figcaption{font-size:13px;color:#b0a89f;margin-bottom:10px}img{display:block;width:100%;height:auto;border:1px solid #292623;border-radius:10px}summary{cursor:pointer;padding:16px 0;color:#b0a89f}.phone{max-width:390px}a:focus-visible,summary:focus-visible{outline:2px solid #d97757;outline-offset:4px}@media(max-width:850px){main{padding:16px}nav{padding:8px 16px}nav a{padding:8px 10px}.pair{grid-template-columns:1fr}.pair figure:last-child{max-width:390px}}</style></head><body><nav aria-label="Compare designs">${options.map(([id,title])=>`<a href="#${id}">${title}</a>`).join('')}</nav><main><h1>Three quieter terminal lists</h1><p>The actual interface and native terminal icons in every option. Softer text and clear space between the alert symbol and its label. The chat design stays the same.</p><p>Each option includes desktop and phone, in Hebrew and English. Sample conversations only; nothing is sent to your terminals. Choose A, B or C after comparing.</p>${sections}</main></body></html>`;
await fs.writeFile(new URL('three-options.html',root),html);
await fs.writeFile(new URL('comparison-evidence.json',root),JSON.stringify({productionChanged:false,receipts},null,2));
console.log(`https://control.in-theflow.com${viewHref(fileURLToPath(new URL('three-options.html',root)))}`);
