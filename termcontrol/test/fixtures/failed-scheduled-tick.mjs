// 16 Nov: one tick of a five-minute check failed inside the running bridge. This fires exactly one failing tick of a
// scheduled check on the given barrier, the way the bridge's own timer does, without waiting for a real timer.
export function failOneScheduledTick(barrier, label) {
  let tick;
  barrier.schedule(() => { throw new Error('x'); }, { label, ms: 1, set: fn => (tick = fn, {}), clear() {}, onError() {} });
  return tick();
}
