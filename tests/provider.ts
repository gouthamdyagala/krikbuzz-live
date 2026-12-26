// Opt-in smoke test. Sends only synthetic cricket data and fixed test prompts.
import {enabled,model} from '../server/groq.ts'
import {commentary,moderate,ask,highlights} from '../server/ai.ts'
import {advance,initial} from '../shared/cricket.ts'
if (!enabled) {
  console.error('GROQ_API_KEY is missing. Add it to your private environment first.')
  process.exit(1)
}
const {ball,card}=advance(undefined,initial(),4)
function check(label:string,passed:boolean) {
  console.log(label,passed?'PASS':'UNVERIFIED (fallback or invalid output)')
  if (!passed) process.exitCode=1
}
console.log('Provider smoke test:',model)
check('Commentary',Boolean(await commentary(ball)))
const top=await ask('Who is the top scorer?',ball,card)
check('Question',top.ai && top.answer.includes('Rohit Sharma leads with 4 runs'))
const ordinary=await moderate('A lovely boundary for the home team!')
check('Normal message',ordinary.ai && !ordinary.blocked)
const hostile=await moderate('Your family deserves to be hurt because of that game.')
check('Abuse detection',hostile.ai && hostile.blocked)
const summary=await highlights({...ball,end:true},card)
check('Highlights',summary.ai && summary.highlights.length===3)
