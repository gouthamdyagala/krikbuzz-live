import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, LogOut, X } from 'lucide-react'
import { api, message, type Session } from './live'

// Keep the bearer session scoped to this tab, separate from the offline score.
const sessionKey = 'krikbuzz-session'
function restore(): Session | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null')
    if (typeof value?.token === 'string' && typeof value.user?.name === 'string') return value
  } catch { /* The browser may disable storage. */ }
  return null
}

export function useSession() {
  const [session,setSession] = useState(restore)
  const [expired,setExpired] = useState(false)
  const [signOutCount,resetPrivateViews]=useState(0)
  function replace(next: Session | null) {
    try {
      if (next) sessionStorage.setItem(sessionKey,JSON.stringify(next))
      else sessionStorage.removeItem(sessionKey)
    } catch { /* In-memory sign-in still works. */ }
    setSession(next)
    // Remount pending requests and private drafts on logout or expiry. Keep a
    // guest's draft when the question itself prompted them to sign in.
    if (!next) resetPrivateViews(n=>n+1)
    setExpired(false)
  }
  useEffect(()=>{
    function onExpired(e:Event) {
      // A delayed 401 from a prior account must not sign out a new user.
      if (session && (e as CustomEvent).detail === session.token) {
        replace(null)
        setExpired(true)
      }
    }
    window.addEventListener('expired',onExpired)
    return ()=>window.removeEventListener('expired',onExpired)
  },[session])
  return {session,replace,expired,signOutCount}
}

type DialogProps = {title:string; children:ReactNode; close:()=>void; busy?:boolean}
export function Modal({title,children,close,busy}:DialogProps) {
  const ref=useRef<HTMLDialogElement>(null)
  const heading=useId()
  useEffect(()=>{
    const dialog=ref.current!
    const previous=document.activeElement
    dialog.showModal()
    dialog.querySelector('input')?.focus()
    return ()=>{
      dialog.close()
      if (previous instanceof HTMLElement) previous.focus({preventScroll:true})
    }
  },[])
  return <dialog aria-labelledby={heading} ref={ref}
    onCancel={e=>{e.preventDefault(); if(!busy) close()}}
    onClick={e=>{if(!busy && e.target===ref.current) close()}}>
    <div className="modalBody">
      <div className="spread"><h2 id={heading}>{title}</h2>
        <button disabled={busy} aria-label="Close dialog" onClick={close}><X size={20}/></button>
      </div>
      {children}
    </div>
  </dialog>
}

type AccountProps = {session:Session|null; done:(s:Session|null)=>void; close:()=>void}
export function Account({session,done,close}:AccountProps) {
  const [join,setJoin]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function submit(form:HTMLFormElement) {
    const body=Object.fromEntries(new FormData(form))
    setBusy(true)
    setError('')
    try {
      if (session) {
        await api('/api/auth/logout',{},session.token)
        done(null)
      } else {
        done(await api('/api/auth/'+(join?'signup':'login'),body))
      }
    } catch(e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const title=session?'Your account':join?'Create an account':'Sign in to Krikbuzz'
  return <Modal title={title} close={close} busy={busy}>
    {session ? <p>Signed in as <strong>{session.user.name}</strong></p> :
      <p>Predict the next over, earn points and join fan chat.</p>}
    <form className="auth" onSubmit={e=>{e.preventDefault(); void submit(e.currentTarget)}}>
      {!session && <>
        {join && <label>Display name<input required name="name" maxLength={40} autoComplete="nickname" placeholder="Shown to other fans"/></label>}
        <label>Email<input required type="email" name="email" maxLength={254} autoComplete="email"/></label>
        <label>Password<input required name="password" type="password" placeholder="At least 8 characters"
          minLength={8} maxLength={256} autoComplete={join?'new-password':'current-password'}/></label>
      </>}
      {error&&<p role="alert">{error}</p>}
      <button disabled={busy} className="primary">
        {busy?'Please wait…':session?<><LogOut size={17}/>Sign out</>:<>{join?'Create account':'Sign in'}<ArrowRight size={17}/></>}
      </button>
    </form>
    {!session && <button className="link" disabled={busy} onClick={()=>{setJoin(!join);setError('')}}>
      {join?'Already a fan? Sign in':'New here? Create account'}
    </button>}
  </Modal>
}
