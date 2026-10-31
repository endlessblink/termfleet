import test from 'node:test';
import assert from 'node:assert/strict';
import {reportsDelivery,testingHandoffProblem} from '../bridge/bot-testing.mjs';
const actual='הדיווח הקודם שלי התיישן: הסוכן המזוהה דיווח שהתיקון הותקן, ובדקתי שבעותק המותקן אכן קיים קוד לשמירה להיום ללא שעה ולאישור לאחר קריאה חוזרת. הבדיקות השמורות משתמשות בנתונים מבודדים; אין בכך הוכחה שמשימה אישית שלך נשמרה בשיחה בפועל. מהירות השיחה וחסמי Gmail ופתיחת עוזר עדיין לא הוכחו כפתורים, ובסבב הזה לא הצלחתי לאמת מחדש את התהליך החי או לפתוח את קישור Desk בדפדפן.';
const mode={attributedObservations:true};
test('exact real partial audit is observable without turning reported installation into a checked delivery',()=>{
 assert.equal(reportsDelivery(actual),true,'default strict callers retain original proof gate');
 assert.equal(reportsDelivery(actual,mode),false,'explicit third-party report is not an independent delivery announcement');
});
test('attribution cannot swallow an independent delivery, even on the same sentence',()=>{
 for(const text of [
  'הסוכן המזוהה דיווח שהתיקון הותקן, התיקון מוכן לבדיקה.',
  'הסוכן המזוהה דיווח שהתיקון הותקן; תיקנתי את השמירה.',
  'The agent reported that the fix is ready, my fix is ready.',
  'The agent reported that it was deployed. The update is ready.',
  'The fix is ready. The agent reported that it was deployed.',
  'בדקתי שהתיקון הותקן.', 'תיקנתי את השמירה. הבדיקות מבודדות.',
  'The agent task is ready.', 'The fix is ready but this audit is partial.', 'The fix is ready, live behavior is unverified.',
  'The fix is ready but live behavior is unverified.',
  'The fix is ready and tests remain unverified.',
  'The agent reported that the fix was deployed, my fix is ready although live behavior is unverified.',
  'my fix is ready despite unverified live behavior.',
  'הסוכן המזוהה דיווח שהתיקון הותקן, התיקון מוכן לבדיקה והבדיקה החיה טרם הושלמה.',
  'הסוכן המזוהה דיווח שהתיקון הותקן ותיקנתי את הבחירה.',
  'The agent reported that the fix is ready and my fix is ready.',
 ])assert.equal(reportsDelivery(text,mode),true,text);
});
test('only explicitly enabled host mode treats agent attribution as observation; mandatory ready handoff stays protected',()=>{
 const text='The agent reported that the fix was deployed, I inspected the code; live behavior remains unverified.';
 assert.equal(reportsDelivery(text),true);assert.equal(reportsDelivery(text,{attributedObservations:'true'}),true);assert.equal(reportsDelivery(text,mode),false);
 assert.match(testingHandoffProblem(actual,{botId:'abc123abc123',markedReady:true,...mode}),/Try:/);
 assert.match(testingHandoffProblem('The fix is ready.',{botId:'abc123abc123',...mode}),/Try:/);
});

test('negative readiness remains negative in observational mode',()=>{for(const text of ['The fix is not ready.','The fix is not yet ready.','The fix will be ready.','The fix has never actually been fixed.','The build is pending.','התיקון לא הותקן.','לא תיקנתי את השמירה.'])assert.equal(reportsDelivery(text,mode),false,text);});

const datedActual='לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון השמירה להיום ללא שעה הותקן; בבדיקה הקודמת שלי נמצא הקוד המתאים בעותק המותקן, אך התהליך החי לא אומת עצמאית. אין ראיה שמשימה אישית שלך נשמרה בשיחה בפועל. מהירות השיחה, הגישה דרך Gmail ופתיחת עוזר עדיין נותרו ללא אימות מלא.';
test('exact dated agent-result installation observation is not an independently verified delivery',()=>{
 assert.equal(reportsDelivery(datedActual),true);assert.equal(reportsDelivery(datedActual,mode),false);
 assert.match(testingHandoffProblem(datedActual,{botId:'abc123abc123',markedReady:true}),/Try:/);
});
test('dated attribution removes only its installation proposition and keeps independent delivery suffixes',()=>{
 for(const text of [
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון השמירה הותקן והתיקון שלי מוכן לבדיקה.',
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון השמירה הותקן, תיקנתי את Gmail.',
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון השמירה הותקן; The fix is ready although live proof remains unverified.',
  'התיקון מוכן לבדיקה. '+datedActual,
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון השמירה מוכן לבדיקה והותקן.',
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון ready הותקן.',
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון ready-to-test הותקן.',
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון fixed-now הותקן.',
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון my-ready הותקן.',
  'לפי תוצאת הסוכן d1b76525 מ־12:03, תיקון תוקן-עכשיו הותקן.',
 ])assert.equal(reportsDelivery(text,mode),true,text);
});
