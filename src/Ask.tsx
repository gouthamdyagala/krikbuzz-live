import {useEffect, useRef, useState} from 'react'
import {ArrowUp, Mic, Sparkles, X} from 'lucide-react'
import {api, match, message, type Session} from './live'
import {batting} from '../shared/cricket'
import './ask.css'

type Recognition = {
  lang:string
  start():void
  abort():void
  onresult:(event:{results:{transcript:string}[][]})=>void
  onend:()=>void
  onerror:()=>void
}
const voice=window as Window & {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition}
const Speech=voice.SpeechRecognition||voice.webkitSpeechRecognition
type Result = {answer:string; seq:number; ai:boolean; innings:number; question:string}
type Fan = {session:Session|null; login:()=>void; live:boolean}
export function Ask({session,login,live}:Fan) {
  const [question,setQuestion]=useState('')
  const [result,setResult]=useState<Result>()
  const [open,show]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [listening,listen]=useState(false)
  const recognition=useRef<Recognition|null>(null)
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>()=>recognition.current?.abort(),[])

  function speak() {
    if (!Speech || listening) return
    show(true)
    setError('')
    const rec=recognition.current=new Speech()
    rec.lang='en-IN'
    rec.onresult=e=>{
      setQuestion(e.results[0][0].transcript)
      input.current?.focus()
    }
    rec.onend=()=>listen(false)
    rec.onerror=()=>{listen(false);setError('Voice unavailable. Check microphone permission or type instead.')}
    listen(true)
    try {rec.start()} catch {rec.onerror()}
  }
  async function send(q:string) {
    if (!live || busy) return
    setQuestion(q)
    show(true)
    if (!q.trim()) return input.current?.focus()
    if (!session) return login()
    setError('')
    setResult(undefined)
    setBusy(true)
    try {
      const response=await api(match+'/ask',{question:q},session.token)
      setResult({...response,question:q})
    } catch(e) {setError(message(e))}
    finally {setBusy(false)}
  }
  return <section className="ask" aria-label="Ask the match">
    <form onSubmit={e=>{e.preventDefault();void send(question)}}>
      <button type="button" className="askTitle" aria-expanded={open} onClick={()=>show(!open)}><Sparkles size={18}/>Ask the match</button>
      <input ref={input} aria-label="Match question" maxLength={300} value={question} placeholder={listening?'Listening…':'Who is the top scorer?'} onFocus={()=>show(true)} onChange={e=>setQuestion(e.target.value)}/>
      {Speech&&<button type="button" disabled={listening || busy} className="mic" aria-label="Voice input" title="Dictate a question" onClick={speak}><Mic size={18}/></button>}
      <button className="primary send" disabled={busy || listening || !live} aria-label="Ask question"><ArrowUp size={19}/></button>
    </form>
    {open&&<div className="response">
      <div className="suggestions">
        {['Top scorer','Run rate','Runs this over','How many sixes?'].map(q=><button key={q} disabled={busy || !live || listening} onClick={()=>send(q)}>{q}</button>)}
        <button aria-label="Hide answer" onClick={()=>show(false)}><X size={15}/></button>
      </div>
      <div role="status">
        {!live?'Reconnect to ask a question.':busy?'Checking the scorecard…':result ?
          <div className="answer"><small>{result.question} · {batting(result.innings).name} · Ball #{result.seq}</small>
            <p>{result.answer}</p><small>{result.ai?'Groq + verified stats':'Scorecard lookup'}</small></div>:
          <small>{session?'Ask about the current innings.':'Sign in to ask about the current innings.'}</small>}
      </div>
      {error&&<p role="alert">{error}</p>}
    </div>}
  </section>
}
