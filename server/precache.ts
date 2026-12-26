// Build step only. Stamp the worker with the exact Vite output for this release.
import {readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const files=readdirSync('dist',{recursive:true,encoding:'utf8'})
  .map(f=>f.replaceAll('\\','/'))
  .filter(f=>/^(index\.html|manifest\.webmanifest|[\w-]+\.(png|svg)|assets\/[\w.-]+\.(css|js|woff2))$/.test(f))
  .sort()
if(!files.includes('index.html')||!files.some(f=>f.endsWith('.js'))) throw Error('Missing app shell')
const source=readFileSync('public/sw.js','utf8')
const hash=createHash('sha256').update(source)
for(const f of files) hash.update(f).update(readFileSync('dist/'+f))
const urls=files.map(f=>f==='index.html'?'/':'/'+f)
writeFileSync('dist/sw.js','const revision='+JSON.stringify(hash.digest('hex').slice(0,16))+
  ', assets='+JSON.stringify(urls)+'\n'+source)
