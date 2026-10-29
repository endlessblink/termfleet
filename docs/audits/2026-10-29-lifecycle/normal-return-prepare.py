import subprocess, pathlib, hashlib, json, shutil, re, os
ROOT=pathlib.Path('/media/endlessblink/data/my-projects/ai-development/devops/termfleet')
REV=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
base=pathlib.Path('/tmp/termfleet-normal-return-review')
stage=base/'artifact'; stage.mkdir(parents=True,exist_ok=True)
names=subprocess.check_output(['git','ls-tree','-r','--name-only',REV,'termcontrol/bridge','termcontrol/app','scripts','shared','package.json','package-lock.json'],cwd=ROOT,text=True).splitlines()
files=[]
for n in names:
 if not (n.endswith(('.mjs','.js','.json','.html','.css','.svg','.png','.webmanifest','.ico','.woff','.woff2','.ttf','.sh','.py','.ts','.tsx'))):continue
 if any(x in pathlib.PurePosixPath(n).parts for x in ['data','node_modules']):continue
 if re.search(r'(^|/)(\.env|session\.key|users\.json|chat\.jsonl|bot\.json)$',n):raise Exception('Unexpected state path '+n)
 raw=subprocess.check_output(['git','show',REV+':'+n],cwd=ROOT)
 p=stage/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(raw)
 files.append({'path':n,'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw),'kind':'committed-source-or-asset'})
# Copy the installed runtime package closure. This never runs package scripts or installs.
pending=['better-sqlite3','langfuse'];seen=set();packages=[]
while pending:
 name=pending.pop()
 if name in seen:continue
 seen.add(name);src=ROOT/'node_modules'/name
 if not src.is_dir():raise Exception('Missing installed package '+name)
 meta=json.loads((src/'package.json').read_text());packages.append({'name':name,'version':meta['version']})
 dst=stage/'node_modules'/name
 shutil.copytree(src,dst,dirs_exist_ok=True)
 pending+=list(meta.get('dependencies',{}))
for p in sorted((stage/'node_modules').rglob('*')):
 if p.is_file():
  raw=p.read_bytes();files.append({'path':str(p.relative_to(stage)),'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw),'kind':'installed-runtime-dependency'})
files.sort(key=lambda x:x['path'])
digest=hashlib.sha256(''.join(x['path']+'\0'+x['sha256']+'\n' for x in files).encode()).hexdigest()
manifest={'schema':'normal-return-offline-artifact-v1','revision':REV,'graph_sha256':digest,'entrypoint':'termcontrol/bridge/server.mjs','packages':sorted(packages,key=lambda x:x['name']),'files':files,'runtime_state_included':False,'activated':False}
(base/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(json.dumps({'revision':REV,'digest':digest,'files':len(files),'packages':packages,'bytes':sum(x['bytes'] for x in files)}))
