# Voiceboard

Talk to an [Excalidraw](https://github.com/excalidraw/excalidraw) whiteboard. Say what you want, and an agent draws it while you watch. Answers appear on screen, never as speech.

![The microphone is on: a spoken request appears word by word in the bar, under a checkout diagram](docs/screenshot.png)

- **Speak or type.** "Draw how checkout works", "make the database yellow", "no, put it on the left".
- **Drawn live and kept tidy.** Shapes appear while the agent is still writing them. Code decides the positions, so things do not overlap and arrows go round.
- **It remembers.** "From now on, databases are green" holds for the whole conversation, on every tab. Pause in the middle of a sentence and it waits for the rest.
- **It checks its work.** A request with several parts is compared with the real board before it counts as done. It fixes what is missing, or says so.
- **Give it something.** Paste notes or a screenshot, or add a PDF, Word, PowerPoint or text file, and get a drawing. Or turn a board into a summary or a task list you can copy.
- **Many kinds of drawing.** Flows, architecture, sequences, schemas, class diagrams, swimlanes, timelines, charts, mind maps, trees and more.
- **Still Excalidraw.** Draw, drag and edit by hand at any time. What you place yourself stays put.
- **Yours.** It runs on your machine and keeps boards, chats and keys in one folder there.

## Run it

You need [Node.js](https://nodejs.org) 22.19 or newer.

```bash
git clone https://github.com/Lakksithhariie/voiceboard.git
cd voiceboard
npm ci
npm run build
npm start
```

Open http://127.0.0.1:8820. The whiteboard works right away. Nothing is connected yet, so add your own accounts in settings:

| For | You need | Without it |
|---|---|---|
| Drawing on request | A ChatGPT plan (sign in with a code) or an OpenCode Go key | You draw by hand |
| Voice | An [AssemblyAI](https://www.assemblyai.com) key. It is billed by the time the microphone is on | You type |
| Web search | A [TinyFish](https://agent.tinyfish.ai) key | The agent uses what it knows |

## Before you put it on the internet

**Voiceboard has no login.** Anyone who can open it can use the accounts you connected and read, change or delete your boards. By default it answers only on your own computer. To reach it from elsewhere, put something that checks who you are in front of it, such as Cloudflare Access, Tailscale or a proxy with a password. It needs a server that stays on, with a disk, and a proxy that passes WebSockets. It is made for one person.

Browsers allow the microphone only on `localhost` or over HTTPS.

## Where your data goes

- Boards, chats, keys and sign-ins stay in `data/`. Git ignores that folder.
- While the microphone is on, detected speech goes to AssemblyAI, with some words from your boards as spelling hints.
- Each request sends your words, the open board, the names and contents of your other tabs and the conversation so far to the model provider you chose.
- Documents are opened in your browser. Their text, or pictures of scanned pages, goes to that provider with your request, and the text is kept with the chat in `data/`.
- Web search sends its queries and page addresses to TinyFish.
- Logs never hold what you said or drew.

## Settings

All optional, as environment variables:

| Name | Default | |
|---|---|---|
| `PORT` | `8820` | |
| `HOST` | `127.0.0.1` | `0.0.0.0` answers on every network. Read the section above first |
| `DATA_DIR` | `data` | Boards, chats, keys and sign-ins |
| `ASSEMBLYAI_API_KEY` | | Instead of pasting it in the app |
| `STT_MODEL`, `DEEP_EFFORT` | | Speech model, and how hard the agent thinks about new drawings |

To keep it running on a Linux server, start from [`docs/voiceboard.service`](docs/voiceboard.service).

## Using it

`` ` `` turns the microphone on and off. "Goodbye" turns it off too. "Stop", or Esc twice, cancels the drawing. "Undo" takes back the last change.

Things to try:

- "Draw how a password reset works." Then: "add rate limiting between the user and the API, in orange."
- Paste meeting notes and send them with no words.
- "Turn this board into a task list."
- "Bring back the box you deleted."

## Development

`npm start` in one terminal and `npm run dev` in another. `npm test` runs the tests. [How it works](docs/how-it-works.md) explains the design and where things are.

## License

[MIT](LICENSE). It contains work by others under their own licenses: see [THIRD_PARTY.md](THIRD_PARTY.md) and [skills/CREDITS.md](skills/CREDITS.md). Not affiliated with Excalidraw, OpenAI, OpenCode, AssemblyAI or TinyFish.
