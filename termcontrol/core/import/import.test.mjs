import { test } from 'node:test';
import { importThirtyNine, rejectsUnsafe } from './fixture.mjs';

test('import keeps 39 open requests with exact rows, attachments, questions and restart-safe replay', importThirtyNine);
test('malformed history fails closed and destinations outside private workspaces are refused', rejectsUnsafe);
