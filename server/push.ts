import {generateVAPIDKeys,sendNotification,type PushSubscription} from 'web-push'
import {createPublicKey} from 'node:crypto'
import type {DatabaseSync} from 'node:sqlite'
import {batting,overs,type Ball} from '../shared/cricket.ts'

// Browser-owned HTTPS destinations only. Never forward a notification to an arbitrary URL.
function validSubscription(value:unknown):value is PushSubscription {
  const sub=value as PushSubscription
  if(typeof sub?.endpoint!=='string'||sub.endpoint.length>2048||
    typeof sub.keys?.p256dh!=='string'||typeof sub.keys?.auth!=='string'||
    !/^[\w-]{87}$/.test(sub.keys.p256dh)||!/^[\w-]{22}$/.test(sub.keys.auth))return false
  try{
    const url=new URL(sub.endpoint)
    if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||url.pathname==='/')return false
    const host=url.hostname
    if(!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(host)
      &&!host.endsWith('.push.apple.com')&&!host.endsWith('.notify.windows.com'))return false
    const bytes=Buffer.from(sub.keys.p256dh,'base64url')
    if(bytes[0]!==4)return false
    createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',
      x:bytes.subarray(1,33).toString('base64url'),y:bytes.subarray(33).toString('base64url')}})
    return true
  }catch{return false}
}

export function createPush(db:DatabaseSync,send=sendNotification) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_identity(id INTEGER PRIMARY KEY, publicKey TEXT, privateKey TEXT);
    CREATE TABLE IF NOT EXISTS push_devices(
      endpoint TEXT PRIMARY KEY, user INTEGER REFERENCES users, auth TEXT NOT NULL, p256dh TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS devices_by_user ON push_devices(user);
  `)
  let identity=db.prepare('SELECT publicKey,privateKey FROM push_identity WHERE id=1').get()
  if(!identity){
    const keys=generateVAPIDKeys()
    db.prepare('INSERT INTO push_identity VALUES(1,?,?)').run(keys.publicKey,keys.privateKey)
    identity={...keys}
  }
  // Web Push providers need a public contact URI even during local development.
  const vapidDetails={subject:process.env.PUBLIC_ORIGIN||'https://github.com/gouthamdyagala/krikbuzz-live',
    publicKey:String(identity.publicKey),privateKey:String(identity.privateKey)}
  const remove=db.prepare('DELETE FROM push_devices WHERE endpoint=? AND auth=?')
  let closed=false
  function subscribe(user:number,input:unknown){
    if(!validSubscription(input))return 400
    const {endpoint,keys}=input
    const existing=db.prepare('SELECT auth FROM push_devices WHERE endpoint=?').get(endpoint)
    if(existing)return existing.auth===keys.auth?200:409
    if(Number(db.prepare('SELECT COUNT(*) n FROM push_devices WHERE user=?').get(user)?.n)>=5)return 409
    db.prepare('INSERT INTO push_devices VALUES (?,?,?,?)').run(endpoint,user,keys.auth,keys.p256dh)
    return 200
  }
  function unsubscribe(input:unknown){
    // Device ownership is proved by the browser's subscription secret, even after logout.
    if(!validSubscription(input))return false
    remove.run(input.endpoint,input.keys.auth)
    return true
  }
  async function notify(ball:Ball){
    if(closed||ball.outcome!=='W')return
    const payload=JSON.stringify({type:'wicket',seq:ball.seq,title:'Wicket! '+ball.batter+' out',
      body:batting(ball.innings).code+' '+ball.score+'/'+ball.wickets+' ('+overs(ball.legalBalls)+') · '+ball.bowler+' takes the wicket.'})
    const rows=db.prepare('SELECT endpoint,p256dh,auth FROM push_devices').all()
    let index=0
    async function worker(){
      while(!closed&&index<rows.length){
        const row=rows[index++]
        const endpoint=String(row.endpoint),auth=String(row.auth)
        try{
          await send({endpoint,keys:{auth,p256dh:String(row.p256dh)}},payload,
            {vapidDetails,TTL:45,urgency:'high',timeout:5000})
        }catch(e){
          const status=(e as {statusCode?:number})?.statusCode
          if(!closed&&(status===404||status===410))remove.run(endpoint,auth)
          // Endpoint URLs and subscription keys must never appear in logs.
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(6,rows.length)},worker))
  }
  return {publicKey:vapidDetails.publicKey,subscribe,unsubscribe,notify,close:()=>{closed=true}}
}
