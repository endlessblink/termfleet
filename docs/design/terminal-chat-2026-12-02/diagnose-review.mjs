import {chromium} from 'playwright';
import {viewHref} from '../../../termcontrol/bridge/question-view.mjs';
import {fileURLToPath} from 'node:url';
const url=`https://control.in-theflow.com${viewHref(fileURLToPath(new URL('actual-ui-review.html',import.meta.url)))}`;
const b=await chromium.launch({headless:true});
try{
 const p=await b.newPage({viewport:{width:1440,height:1000}});
 p.on('console',m=>{if(m.type()==='error')console.log('error',m.text().slice(0,500))});
 const response=await p.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
 console.log('status',response.status(),'CSP',response.headers()['content-security-policy']);
 console.log(await p.evaluate(()=>({title:document.title,text:document.body.innerText.slice(0,700),size:document.documentElement.outerHTML.length,images:[...document.images].map(i=>({loading:i.loading,complete:i.complete,width:i.naturalWidth})),body:getComputedStyle(document.body).display})));
 await p.screenshot({path:new URL('review-delivery.png',import.meta.url).pathname});
 await p.locator('.pair').first().screenshot({path:new URL('review-pair.png',import.meta.url).pathname});
}finally{await b.close()}
