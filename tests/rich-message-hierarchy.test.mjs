import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { reportRows } from '../termcontrol/app/report-rows.mjs';

test('reportRows does not flatten structured Markdown replies with headings or 3+ prose lines', () => {
  const structuredAudit = [
    '### נקודות לטיפול',
    '- **הודעות קודמות נשמטות:** עד 29 הודעות בלבד.',
    '- **קריאת אתר מעכבת שמירה:** אתר איטי נועל שמירה.',
    '',
    '### המלצה והצעד הבא',
    'לטפל קודם ברציפות השיחה.',
    '',
    'לא בוצע: בדיקות הדגמה.',
    'הבא: להשלים בדיקות מבודדות.',
  ].join('\n');

  assert.equal(reportRows(structuredAudit), null);

  const html = fs.readFileSync(path.join(process.cwd(), 'termcontrol/app/index.html'), 'utf8');
  assert.match(html, /rich-sec/);
  assert.match(html, /body\.msg-style-a/);
});
