# How it works

Notes for anyone changing the code. To install and run it, see the [README](../README.md).

- Hearing: Silero (runs in the browser) decides what is a voice, so a fan or a keyboard is never sent. Captions come from one model, AssemblyAI Realtime Agent 3.7, called directly, with labels from your boards as hints. One session stays open while the microphone is on (it is billed by the time it is open) and closes when you turn it off or after five quiet minutes.
- Agent: one engine, [Pi](https://pi.dev), signed in to the account you choose in settings: **ChatGPT** (your plan, with a device code) or **OpenCode Go** (this machine's sign-in or a Go key). The AssemblyAI key is for voice only. It has the board tools and nothing else, so no shell and no files. Models an account turns out not to have are hidden until the next restart.
- Until ChatGPT or OpenCode Go is connected to Pi, a sign-in made with the older version keeps working through the Codex and OpenCode programs. Drawings then appear only once they are finished.
- Live drawing: shapes appear while the agent is still writing them (`draft` events). These sketches are never saved, never in undo and never shown to the agent. The finished layout then takes their place as one undo step.
- Layout: `src/layout.js` tries several arrangements (across, down, rows of text, question chains, sections on shelves), routes arrows around shapes, and keeps the most readable one with the fewest faults.
- Layout guard: every change ends in one check (`settle` in `src/engine.js`, geometry in `src/space.js`). Nothing overlaps, frames grow to fit, neighbours move over and arrows go round. Shapes you placed or locked are moved last, and only a little. `fix_layout` repairs a board that is already messy.
- Board map: the agent reads the board as text (`describe`): frames with what is in them, free sides, arrows, what is off screen, what changed last, what you placed and what is wrong. It says "near this, in that frame", never coordinates.
- Memory: `src/memory.js` sends the last 40 exchanges of this tab, 16 from the others, and older ones that set a rule or state a fact, up to 14,000 characters. Rules and facts are repeated right before the request (`server/prompt.js`). What was deleted stays listed, so it can come back with the same id (`restore_items`). What a background helper found is part of the conversation.
- Pauses: a sentence cut in two by a pause is put back together (`carriesOn`), and the first half is taken back if it was already drawn. Commands such as "stop" are never joined to a sentence.
- Second look: a request with several parts, a document, or a step "between" two others is compared with the real board before it counts as done (`worthChecking` and `CHECK` in `server/tools.js`). The agent fixes what is missing, or says what it could not do. The drawing is already on screen by then. Small edits skip this.
- Documents and pictures: `src/files.js` opens them in the browser. Scanned PDF pages are sent as pictures. A long document goes along in part, and the agent reads on with `read_document`. If the chosen model cannot see pictures, one that can takes that request.
- Pages: `write_page` puts a summary or task list on a card over the board (`src/Page.jsx`).
- Interruptions: drawing holds still the moment you speak. `src/interrupt.js` then decides at once: "no, ..." takes the attempt back and redoes it, "also ..." is done next, a new drawing replaces the rest, "wait" stays paused, and "okay, nice" changes nothing.
- Head start: on a short breath the agent begins with the words so far. Nothing it does reaches the board until your sentence turns out to be exactly that; otherwise the work is thrown away. At most three tries a sentence.
- Web search is optional (settings, TinyFish key, kept in `data/tinyfish-key`). A background helper searches, then answers or adds to the board while drawing goes on. It has the board and search tools only.
- Skills: `whiteboard-design` goes with every request. One more page from `skills/` is added when the words fit it (`pageFor` in `server/tools.js`): flow, architecture, data-flow, states, swimlanes, sequence, cycle, tree, matrix, schema, class-diagram, comparison, timeline, chart or mind-map. To add a page, make a folder with a `SKILL.md` and give it a pattern there. The ideas come partly from coleam00/excalidraw-diagram-skill and fabricioartur/codex-excalidraw-skill, and from the three projects listed in [`skills/CREDITS.md`](../skills/CREDITS.md).
- Two windows: every save says what that window last saw, and `src/merge.js` merges it with what the other one did. Other open windows then catch up, but never while you are dragging or typing.
- Icons: `src/icons.js` picks one from the words in a box, `scripts/icons.mjs` rebuilds the set. `node checks/forms.mjs <port>` draws and edits every form without a model.
- Thinking: off, or the least the model allows. `DEEP_EFFORT` changes it for new drawings.
- Full control: `src/native.js` runs Excalidraw's own actions, the code behind its buttons. It reaches them through an internal, so the Excalidraw version is pinned exactly. Run the checks before upgrading it.
- Commands like "zoom to 50 percent" or "close this tab" (`src/instant.js`) match locally and never wait for a model.
- Every board tab has its own chat (`src/Chat.jsx`), saved in `data/chats` and deleted with the tab. The bar shows your last words and the result, which fade after 12 seconds. The history opens with its button or by saying "history".
- Saying "goodbye" as a sentence of its own turns the microphone off. Whatever is being drawn is still finished; "stop" cancels it.
- A request ends on its last board call: the agent puts the caption there, so there is no extra trip to the model to write it.
- Slow work such as reading a repository runs in the background on OpenCode, on your Go plan. It needs Go to be connected.

## Using it
`` ` `` turns the mic on and off. Esc twice stops everything. Drag the bar by any empty part, or focus the waveform and use arrow keys.

## Logs
The server prints one JSON line per event, never your words or board contents:
- `mic`: how far the microphone got in the browser (`asked`, `given`, `sound`, `line`, `detector`, `heard`, or `failed` with the reason). `peak` is the loudest sound so far; 0 means the browser sends silence.
- `voice`: `firstWordMs`, `settleMs` (wait after you stop), `level`, `micRate`. `audioMs` should be close to `micMs`; if not, the microphone speed is wrong. `voice` is how sure the detector was (0 to 1) and `voicedMs` how much of the clip was voice; `chars: 0` with both high means the speech model missed you.
- `turn`: `firstDraftMs` (first shape on screen), `firstChangeMs`, `fromSpeechMs` (from the end of your words to the first thing on screen), `early` (began before you finished), `problems` (layout faults left), `ms`, `drawing` (crossings, arrows through shapes, hidden labels, zoom), the tools used, and `error` if it failed. `job`, `opencode_retry`, `agent_down` and `codex_refused` cover the rest.

## Checks
`npm test`, then, with [Playwright](https://playwright.dev) installed, in a browser against a running server (`node checks/forms.mjs 8820`): `checks/forms.mjs` (every kind of drawing), `checks/cases.mjs` (20 awkward layouts), `checks/random.mjs` (random actions, looking for overlaps after each), `checks/talk.mjs` (talking over a drawing), `checks/between.mjs` (a step put between two others). These use a real model, on the account you connected: `checks/understand.mjs` (does it change the right thing on a crowded board), `checks/understood.mjs` (22 conversations and 10 requests with several parts, checked piece by piece), `checks/given.mjs` (documents, pictures and written pages), `checks/lookup.mjs` (web search). `checks/look.mjs` takes pictures of the bar in every state.

Most checks open new tabs on the server they run against, so point them at a spare one: `PORT=8830 DATA_DIR=/tmp/board npm start`. A server draws one request at a time, so give checks that run side by side a server each.

## Code
- `src/engine.js` drawing, `src/layout.js` positions and arrow routes, `src/voice.js` microphone, `src/vad.js` voice detection, `src/native.js` Excalidraw actions, `src/instant.js` local commands, `src/Panel.jsx` the bar, `src/Page.jsx` written pages, `src/memory.js` what the agent remembers, `src/files.js` documents and pictures, `src/ui.jsx` shared controls on Base UI, `src/App.jsx` everything else
- `server/tools.js` the tools and instructions all agents share
- `server/pi.js` the agent and its accounts, `server/harness.js` the older Codex and OpenCode route, `server/voice.js` transcription, `server/opencode.js` background work
- `server/log.js` the event log
- `server/index.js` API, storage and the MCP endpoints

Pi keeps its sign-ins in `DATA_DIR/pi/auth.json`, readable only by the user running the app. The older Codex route keeps its own in `DATA_DIR/codex`.

The bar follows the conversation bar in ElevenLabs UI (https://github.com/elevenlabs/ui), written fresh for this app.
