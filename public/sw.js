// The build supplies revision and assets. Cache only versioned public app files.
const prefix='krikbuzz-shell-'
const cacheName=prefix+revision
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName)
  await cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})))
  await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()) {
    if(name.startsWith(prefix)&&name!==cacheName) await caches.delete(name)
  }
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const req=event.request
  const url=new URL(req.url)
  if(req.method!=='GET'||url.origin!==self.location.origin||req.headers.has('authorization'))return
  const path=url.pathname==='/index.html'?'/':url.pathname
  if(!assets.includes(path))return
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName)
    const saved=await cache.match(path)
    if(path!=='/'&&saved)return saved
    try{
      const res=await fetch(req)
      return res.status>=500&&saved?saved:res
    }catch{
      return saved||Response.error()
    }
  })())
})
self.addEventListener('push',event=>{
  if(!event.data)return
  const msg=event.data.json()
  if(msg.type!=='wicket'||!Number.isSafeInteger(msg.seq))return
  event.waitUntil(self.registration.showNotification(msg.title,{
    body:msg.body,icon:'/icon-192.png',tag:'demo-wicket-'+msg.seq,
    data:{seq:msg.seq}
  }))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    const tab=windows.find(w=>new URL(w.url).origin===self.location.origin)
    if(!tab)return self.clients.openWindow('/')
    tab.postMessage({type:'go-live'})
    await tab.focus()
  })())
})
