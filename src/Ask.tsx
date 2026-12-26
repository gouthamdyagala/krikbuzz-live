import {useEffect, useRef, useState} from 'react'
import {ArrowUp, BookOpenCheck, Mic, Sparkles, Square, Volume2, X} from 'lucide-react'
import {api, match, message, type Session} from './live'
import {batting,overs} from '../shared/cricket'
import './ask.css'

type Recognition = {
  lang:string
  start():void
  abort():void
  onresult:(event:{results:{transcript:string}[][]})=>void
  onend:()=>void
  onerror:(event?:{error:string})=>void
}
const voice=window as Window & {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition}
const Speech=voice.SpeechRecognition||voice.webkitSpeechRecognition
type Result = {
  answer:string; seq:number; ai:boolean; innings:number; question:string; supported:boolean
  source:{score:number;wickets:number;legalBalls:number}|null
}
type Fan = {session:Session|null; login:()=>void; live:boolean}
export function Ask({session,login,live}:Fan) {
  const [question,setQuestion]=useState('')
  const [result,setResult]=useState<Result>()
  const [open,show]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [listening,listen]=useState(false)
  const [reading,read]=useState(false)
  const speech=useRef<SpeechSynthesisUtterance|null>(null)
  const recognition=useRef<Recognition|null>(null)
  const input=useRef<HTMLInputElement>(null)
  function stopAudio(){
    if(speech.current){
      speech.current=null
      window.speechSynthesis.cancel()
      read(false)
    }
  }
  function cancel(){
    const rec=recognition.current
    recognition.current=null
    rec?.abort()
    listen(false)
    stopAudio()
  }
  useEffect(()=>()=>cancel(),[])
  useEffect(()=>{if(!live)cancel()},[live])
  function readAnswer(){
    if(reading)return stopAudio()
    if(!result)return
    const line=new SpeechSynthesisUtterance(result.answer)
    line.lang='en-IN'
    speech.current=line
    read(true)
    setError('')
    line.onend=()=>{if(speech.current===line){speech.current=null;read(false)}}
    line.onerror=()=>{if(speech.current===line){speech.current=null;read(false);setError('Audio unavailable. Read the answer above.')}}
    window.speechSynthesis.speak(line)
  }

  function speak() {
    if(listening)return cancel()
    if (!Speech || !live || busy) return
    stopAudio()
    show(true)
    setError('')
    let rec:Recognition
    try{rec=recognition.current=new Speech()}catch{return setError('Voice unavailable. Type a question instead.')}
    rec.lang='en-IN'
    rec.onresult=e=>{
      if(recognition.current!==rec)return
      setQuestion(e.results[0][0].transcript.trim().slice(0,300))
      setResult(undefined)
      recognition.current=null
      listen(false)
      input.current?.focus()
    }
    rec.onend=()=>{if(recognition.current===rec){recognition.current=null;listen(false)}}
    rec.onerror=e=>{
      if(recognition.current!==rec)return
      recognition.current=null
      listen(false)
      setError(e?.error==='not-allowed'?'Microphone access blocked. Type instead or allow the microphone in browser settings.':
        e?.error==='no-speech'?'No speech detected. Try again or type a question.':'Voice unavailable. Type a question instead.')
    }
    listen(true)
    try {rec.start()} catch {rec.onerror()}
  }
  async function send(q:string) {
    if (!live || busy || listening) return
    stopAudio()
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
      <button type="button" className="askTitle" aria-expanded={open} onClick={()=>{cancel();show(!open)}}><Sparkles size={18}/>Ask the match</button>
      <input ref={input} aria-label="Match question" maxLength={300} readOnly={listening} value={question} placeholder={listening?'Listening…':'Who is the top scorer?'} onFocus={()=>show(true)} onChange={e=>{setError('');setQuestion(e.target.value)}}/>
      {Speech&&<button type="button" disabled={busy || !live} className={'mic'+(listening?' recording':'')} aria-label={listening?'Cancel voice input':'Voice input'} title={listening?'Cancel':'Dictate a question'} onClick={speak}>{listening?<Square size={16}/>:<Mic size={18}/>}</button>}
      <button className="primary send" disabled={busy || listening || !live} aria-label="Ask question"><ArrowUp size={19}/></button>
    </form>
    {open&&<div className="response">
      <div className="suggestions">
        {['Top scorer','Run rate','Runs this over','How many sixes?'].map(q=><button key={q} disabled={busy || !live || listening} onClick={()=>send(q)}>{q}</button>)}
        <button aria-label="Hide answer" onClick={()=>{cancel();show(false)}}><X size={15}/></button>
      </div>
      <div role="status">
        {!live?'Reconnect to ask a question.':listening?'Listening… Speak now, then review and send your question.':busy?'Checking the scorecard…':result ?
          <div className="answer"><small>{result.question}</small>
            <p>{result.answer}</p>
            {result.supported && result.source && <div className="citation">
              <BookOpenCheck size={15}/>Scorecard · {batting(result.innings).code} {result.source.score}/{result.source.wickets}
              {' ('+overs(result.source.legalBalls)+') · Ball #'+result.seq}
            </div>}
            <div className="answerMeta"><small>{result.supported?
              result.ai?'Groq selected the wording. Stats come from the scorecard.':'Answered directly from match records.':
              'Outside the current innings data.'}</small>
            {'speechSynthesis' in window&&'SpeechSynthesisUtterance' in window&&<button onClick={readAnswer}>{reading?<Square size={13}/>:<Volume2 size={16}/>}{reading?'Stop audio':'Read aloud'}</button>}</div></div>:
          <small>{session?'Ask about the current innings.':'Sign in to ask about the current innings.'}</small>}
      </div>
      {error&&<p role="alert">{error}</p>}
    </div>}
  </section>
}
