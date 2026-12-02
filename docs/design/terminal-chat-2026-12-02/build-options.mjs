import fs from 'node:fs/promises';
import crypto from 'node:crypto';
const root=new URL('./',import.meta.url);
const base=await fs.readFile(new URL('actual-ui.html',root),'utf8');
const shared=await fs.readFile(new URL('options-common.css',root),'utf8');
const proof={baseSha256:crypto.createHash('sha256').update(base).digest('hex'),productionChanged:false,options:[]};
for(const name of ['soft','compact','airy']){
 const css=await fs.readFile(new URL(`option-${name}.css`,root),'utf8');
 const html=base.replace('</body>',()=>`<style>${shared}\n${css}</style></body>`);
 await fs.writeFile(new URL(`option-${name}.html`,root),html);
 proof.options.push({name,sha256:crypto.createHash('sha256').update(html).digest('hex')});
}
await fs.writeFile(new URL('options-provenance.json',root),JSON.stringify(proof,null,2));
console.log('Built three CSS-only alternatives from the same actual app and conversations.');
