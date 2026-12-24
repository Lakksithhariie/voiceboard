// The conversation about one board. Modelled on Conversation and Message in ElevenLabs UI.
import { useLayoutEffect, useRef, useState } from 'react'
import { D, Icon, Response } from './ui.jsx'

export default function Conversation({ chat, heard, line, working, listening, examples, onSubmit, onStop, onPage }) {
  const box = useRef(null), stick = useRef(true)
  const [away, setAway] = useState(false)
  const bottom = (smooth) => box.current?.scrollTo({ top: box.current.scrollHeight, behavior: smooth ? 'smooth' : 'instant' })
  // Follow new messages, unless you scrolled up to read.
  useLayoutEffect(() => { if (stick.current) bottom() })
  const scrolled = () => { const b = box.current; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 32; setAway(!stick.current) }
  // Remarks that are not an answer, such as a microphone problem.
  const stray = !working && line.text && !line.told
  const reply = working && (
    <li key="working" className="msg bot"><div>{line.text ? <Response>{line.text}</Response> : <span className="shimmer">Working</span>}{working.checking && <span className="shimmer checking"> Checking</span>}</div><button type="button" className="text" onClick={onStop}>Stop</button></li>
  )
  return (
    <div className="talk">
      <div className="messages" ref={box} onScroll={scrolled} tabIndex={0} aria-label="Messages">
        {!chat.length && !working && !heard.live ? (
          <div className="fresh">
            <h2>{listening ? 'I’m listening' : 'What should we draw?'}</h2>
            <p>{listening ? 'Say what you want on the board, for example:' : 'Tap the mic or type. For example:'}</p>
            {examples.map((x) => <button type="button" key={x} onClick={() => onSubmit(x)}>{x}</button>)}
          </div>
        ) : (
          <ul role="log" aria-label="Conversation">
            {chat.map((m) => [
              m.who === 'you'
                ? <li key={m.id} className="msg you"><p>{m.text}{(m.docs?.length || m.pics) && <span className="with">{[...(m.docs || []).map((d) => d.name), ...(m.pics ? [m.pics === 1 ? 'A picture' : `${m.pics} pictures`] : [])].join(', ')}</span>}</p></li>
                : <li key={m.id} className={`msg bot ${m.bad ? 'failed' : ''}`}><div><Response>{m.text}</Response>{m.page && <button type="button" className="open" onClick={() => onPage(m.page)}>{m.page.title}</button>}</div></li>,
              working?.mid === m.id && reply,
            ])}
            {working && !chat.some((m) => m.id === working.mid) && reply}
            {heard.live && <li className="msg you live"><p>{heard.text || 'Hearing you'}</p></li>}
          </ul>
        )}
        {stray && !heard.live && <p className={`stray ${line.kind === 'error' ? 'bad' : ''}`}>{line.text}</p>}
      </div>
      {away && <button type="button" className="latest" aria-label="Scroll to the latest message" onClick={() => { stick.current = true; setAway(false); bottom(true) }}><Icon d={D.down} /></button>}
    </div>
  )
}
