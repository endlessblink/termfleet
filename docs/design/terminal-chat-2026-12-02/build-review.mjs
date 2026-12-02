import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {viewHref} from '../../../termcontrol/bridge/question-view.mjs';
const root=new URL('./',import.meta.url);
const app=`https://control.in-theflow.com${viewHref(fileURLToPath(new URL('actual-ui.html',root)))}`;
const evidence=[];
async function picture(name,alt){
 const data=await fs.readFile(new URL(name,root));
 evidence.push({file:name,sha256:crypto.createHash('sha256').update(data).digest('hex')});
 return `<img src="data:image/png;base64,${data.toString('base64')}" alt="${alt}" loading="eager" decoding="sync">`;
}
let pairs='';
for(const [lang,label] of [['he','Hebrew · right to left'],['en','English · left to right']]){
 pairs+=`<section><h2>${label}</h2><p>Quieter list: names and native icons for idle terminals; status stays visible when work is active or waiting.</p><p><a href="${app}?lang=${lang}" target="_blank" rel="noopener">Try this version in the actual interface</a></p><div class="pair"><figure><figcaption>Desktop · 1440 pixels</figcaption>${await picture(`actual-${lang}-1440-chat.png`,`${label} desktop chat`)}</figure><figure><figcaption>Phone · terminal list</figcaption>${await picture(`actual-${lang}-390-list.png`,`${label} phone terminal list`)}</figure></div><details><summary>Phone conversation · unchanged</summary><figure class="phone-list">${await picture(`actual-${lang}-390-chat.png`,`${label} phone chat`)}</figure></details></section>`;
}
const font=await fs.readFile(new URL('rubik-latin-400-normal.woff2',root));
await fs.writeFile(new URL('actual-ui-review.html',root),`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'"><title>Terminal chat · desktop and phone review</title><style>@font-face{font-family:Rubik;src:url(data:font/woff2;base64,${font.toString('base64')})}*{box-sizing:border-box}body{margin:0;padding:28px;background:#131312;color:#f2eee9;font:16px/1.6 Rubik,sans-serif}main{max-width:1600px;margin:auto}h1{font-size:24px;font-weight:400;margin:0}h2{font-size:20px;font-weight:400}p{max-width:75ch;color:#b0a89f}a{color:#d97757}section{margin-top:36px;border-top:1px solid #292623;padding-top:16px}.pair{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:24px;align-items:start}figure{margin:0;min-width:0}figcaption{margin-bottom:10px;color:#b0a89f;font-size:14px}img{display:block;width:100%;height:auto;border:1px solid #292623;border-radius:10px}summary{cursor:pointer;padding:18px 0}.phone-list{max-width:390px}a:focus-visible,summary:focus-visible{outline:2px solid #d97757;outline-offset:4px}@media(max-width:850px){body{padding:16px}.pair{grid-template-columns:1fr}.pair figure:nth-child(2){max-width:390px}}</style></head><body><main><h1>Terminal chat · desktop and phone</h1><p>One candidate using the actual application, terminal icons, colours and controls. The same populated conversation is shown on both screens. These are sample conversations; nothing is sent to your terminals.</p><p>The proposal keeps list tools together, gives replies a readable width and puts the phone title beside its terminal icon. Production has not changed.</p>${pairs}</main></body></html>`);
await fs.writeFile(new URL('review-evidence.json',root),JSON.stringify({scope:'Paired screenshots from actual application with preview-only candidate CSS',evidence},null,2));
console.log('Built paired desktop and phone review, in Hebrew and English.');
