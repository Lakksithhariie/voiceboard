// One JSON line per event on standard output. Never holds what
// you said, what is on a board, or any key.
export const log = (event, fields = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }))
export const since = (t0) => Math.round(performance.now() - t0)
