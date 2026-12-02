#!/usr/bin/env node
// A one-shot fallback must never launch an uncontained model process. The real
// native executable is available only through the fixed engine spawn adapter.
process.stderr.write('Private lifecycle requires the contained app-server.\n');
process.exitCode = 78;
