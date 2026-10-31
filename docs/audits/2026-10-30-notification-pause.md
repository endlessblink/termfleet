# TF-163: waiting notifications respect the current pause

Status: verifying. This is source and isolated fixture evidence, not proof of actual phone or desktop notification delivery.

Issue review: registry check/list passed before creation; TF-143 covers automatic admission, TF-161 covers passive receipts, and TF-156 covers question projection. This separate gap is the effectful waiting notifier invoked outside that admission barrier.

Three RED controls reproduced paused cold seen-file creation, retained seen-state mutation/effects, and the missing production-server pause predicate. The existing unpaused real-question/quiet-diagnostic control passed. After correction, the agent ran 13/13 checks across `waiting-pause.test.mjs`, `waiting.test.mjs`, and `helper-continuation-diagnostics-integration.test.mjs`. The parent independently ran 12 focused checks with a different selection; these counts are distinct runs, not additive evidence. Logs: `/tmp/termfleet-waiting-pause-red.txt` and `/tmp/termfleet-waiting-pause-green.txt`. Syntax and diff checks passed.

`createWaitingNotifier` now checks default-true `canNotify` before loading, changing, or saving seen state and before either notification effect. The server passes `() => !automatic.paused`. Private tests preserve cold and existing state while paused, retain the exact pending question for one notification after resume, preserve already-seen questions during paused empty refreshes, and keep continuation diagnostics quiet. The production initializer is exercised with the real private pause barrier and notifier; it is an expression fixture, not whole-server notification delivery.

Independent review: `automatic.paused` also includes draining, retained uncertainty, unreadable storage/marker, and startup pause. There is no asynchronous yield from admission check through effect invocation, so a same-process pause callback cannot interleave there. A notification already started before pause can still finish: its asynchronous push/desktop promise is not registered with the automatic drain and is not cancelled. This patch suppresses new admissions; it does not establish general notification quiescence, delivery success, retry, or exactly-once transport. Existing first-run baseline suppression remains unchanged. Keep the explicit notification-disable setting through the scoped correction; frozen/installed readback is a separate gate.

No live service, configuration, provider, phone push, desktop notification, or private host transcript was used by this scoped test work.
