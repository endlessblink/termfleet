#!/usr/bin/env node
// Stands in for cp on a drive that has stopped answering: it never finishes.
setInterval(() => {}, 1 << 30);
