// Lets a check run without touching your boards: the page thinks it saves, and nothing is kept.
// It also counts finished background jobs in window.__jobs. A server draws one request at a
// time, so checks that run side by side each need a server of their own (PORT and DATA_DIR).
export async function apart(context) {
  const answer = (route, body) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  await context.route(/\/api\/(boards|board|chat|tabs)(\?|$)/, (route) => (route.request().method() === 'GET' ? answer(route, { boards: [], active: null }) : answer(route, { ok: true, merged: false })))
  await context.addInitScript(() => {
    window.__jobs = 0
    const Real = window.EventSource
    window.EventSource = class extends Real { constructor(...a) { super(...a); this.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.type === 'job' && m.done) window.__jobs++ }) } }
  })
}
