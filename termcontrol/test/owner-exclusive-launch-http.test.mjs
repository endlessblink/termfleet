import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ownerReportHttpFixture} from './fixtures/owner-report-http-fixture.mjs';
import {PLAN_PROGRESS_SCOPE} from '../../scripts/lib/plan-progress-recipe.mjs';

test('attributed initial helper creation refuses an unsupported keeper without launch or invented report debt',{timeout:60000},async t=>{
 const source=process.env.TC_TEST_SOURCE_ROOT||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 await ownerReportHttpFixture(t,{source,scope:PLAN_PROGRESS_SCOPE,assertion:`S2.40: ${PLAN_PROGRESS_SCOPE}`,exclusiveProbe:true});
});
