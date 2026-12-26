import {useEffect,useState} from 'react'
import {Bell,BellRing,Download,WifiOff,X} from 'lucide-react'
import {Modal} from './Account'
import {api,match,message,save,saved,type Session} from './live'
import {batting,overs,type Ball} from '../shared/cricket'
import './alerts.css'

type InstallEvent=Event & {prompt:()=>Promise<void>}
let install:InstallEvent|undefined
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault()
  install=e as InstallEvent
  window.dispatchEvent(new Event('install-ready'))
})
const service='serviceWorker' in navigator?navigator.serviceWorker:undefined
const supportsPush=Boolean(service&&'PushManager' in window&&'Notification' in window)
const registration=service?.register('/sw.js',{updateViaCache:'none'})
  .then(()=>service.ready).catch(()=>undefined)

export function Alerts({session,login,live,resume}:{
  session:Session|null;login:()=>void;live:boolean;resume:()=>void
}){
  const [open,show]=useState(false)
  const [canInstall,setInstall]=useState(Boolean(install))
  const [reg,setReg]=useState<ServiceWorkerRegistration>()
  const [enabled,setEnabled]=useState(false)
  const [local,setLocal]=useState(saved<boolean>('wicket-banner')===true)
  const [wicket,announce]=useState<Ball>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    const ready=()=>setInstall(Boolean(install))
    const installed=()=>{install=undefined;ready()}
    ready()
    window.addEventListener('install-ready',ready)
    window.addEventListener('appinstalled',installed)
    return ()=>{
      window.removeEventListener('install-ready',ready)
      window.removeEventListener('appinstalled',installed)
    }
  },[])
  useEffect(()=>{
    const received=(e:MessageEvent)=>{if(e.data?.type==='go-live')resume()}
    service?.addEventListener('message',received)
    return ()=>service?.removeEventListener('message',received)
  },[resume])
  useEffect(()=>{
    let active=true
    registration?.then(async r=>{
      if(!active||!r)return
      setReg(r)
      if(!supportsPush)return
      const sub=await r.pushManager.getSubscription().catch(()=>null)
      if(active)setEnabled(!!sub&&Notification.permission==='granted'&&saved('wicket-push')===true)
    })
    return ()=>{active=false}
  },[open])
  useEffect(()=>{
    if(!local)return
    const received=(e:Event)=>announce((e as CustomEvent<Ball>).detail)
    window.addEventListener('live-wicket',received)
    return ()=>window.removeEventListener('live-wicket',received)
  },[local])
  useEffect(()=>{
    if(!wicket)return
    const timer=setTimeout(()=>announce(undefined),8000)
    return ()=>clearTimeout(timer)
  },[wicket])

  async function toggle(){
    if(!reg||!supportsPush)return
    if(!enabled&&!session){show(false);login();return}
    setBusy(true)
    setError('')
    try{
      if(enabled){
        const sub=await reg.pushManager.getSubscription()
        if(sub){
          await api(match+'/push/unsubscribe',sub.toJSON())
          await sub.unsubscribe().catch(()=>false)
        }
        save('wicket-push',false)
        setEnabled(false)
        return
      }
      if(await Notification.requestPermission()!=='granted'){
        setError('Notifications are off. Use in-app alerts or allow notifications in your browser settings.')
        return
      }
      const {publicKey}=await api(match+'/push/key')
      const key=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0))
      let sub=await reg.pushManager.getSubscription()
      const prior=sub?.options.applicationServerKey
      if(sub&&prior&&new Uint8Array(prior).some((v,i)=>v!==key[i])){
        await sub.unsubscribe()
        sub=null
      }
      sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
      await api(match+'/push/subscribe',sub.toJSON(),session!.token)
      setEnabled(true)
      save('wicket-push',true)
    }catch(e){
      setError(e instanceof DOMException?'Push is unavailable in this browser. Try in-app alerts.':message(e))
    }finally{setBusy(false)}
  }
  const on=local||enabled
  return <>
    <button className={'alertsButton'+(on?' active':'')} aria-label="Wicket alerts" title="Wicket alerts and offline access"
      onClick={()=>{setError('');show(true)}}>
      {on?<BellRing size={18}/>:<Bell size={18}/>}
    </button>
    {open&&<Modal title="Wicket alerts" close={()=>show(false)} busy={busy}>
      <div className="alertOptions">
        <label><input type="checkbox" checked={local} onChange={e=>{
          setLocal(e.target.checked)
          save('wicket-banner',e.target.checked)
          announce(undefined)
        }}/>Show a banner while I watch</label>
        <p>Get a device notification for every wicket, even with the tab closed. The demo plays quickly. Alerts stay on for this browser after sign-out.</p>
        {supportsPush?<button className="primary" disabled={busy||!reg||!live} onClick={toggle}>
          <Bell size={16}/>{busy?'Updating…':enabled?'Turn off notifications':session?'Enable notifications':'Sign in for notifications'}
        </button>:<p>Device notifications are unavailable here. On iPhone, try opening the app from your Home Screen.</p>}
        {!live&&<p>Reconnect to change device notifications.</p>}
        {error&&<p role="alert">{error}</p>}
        <h3><WifiOff size={17}/>Offline scorecard</h3>
        <p>{reg&&saved('score-v1')?'Ready on this device. Open the app offline to see the last saved scorecard.':'Open online and allow browser storage to save the scorecard.'}</p>
        {canInstall&&<button className="join" onClick={async()=>{
          await install?.prompt().catch(()=>setError('Use your browser menu to install the app.'))
          install=undefined
          setInstall(false)
        }}><Download size={16}/>Install Krikbuzz Live</button>}
        {!canInstall&&!window.matchMedia('(display-mode: standalone)').matches&&<p>To install, look for Install app or Add to Home Screen in your browser’s menu or Share sheet.</p>}
      </div>
    </Modal>}
    {wicket&&<div className="wicketBanner" role="status">
      <BellRing size={19}/><div><strong>Wicket! {wicket.batter} out</strong>
      <div>{batting(wicket.innings).code} {wicket.score}/{wicket.wickets} ({overs(wicket.legalBalls)}) · {wicket.bowler}</div></div>
      <button aria-label="Dismiss wicket" onClick={()=>announce(undefined)}><X size={17}/></button>
    </div>}
  </>
}
