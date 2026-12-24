// What to do with words said while a drawing is under way. Decided here, at once,
// because asking a model would take longer than the drawing itself.
const clean = (t) => t.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim()
export const same = (a, b) => clean(a) === clean(b)

const NOISE = /^(?:(?:yeah|yes|yep|yup|ok|okay|uh huh|mm+|mhm|hm+|right|nice|cool|great|good|perfect|awesome|amazing|wow|got it|i see|looks? (?:good|great|nice)|(?:that's|that is|it's) (?:good|great|nice|it|right|cool|perfect)|thanks|thank you|love it|alright|all right|sure|oh|ah|um+|uh+|er+|so|well|exactly|keep going|go on|carry on|continue|very|really|let me see|let's see)(?: |$))+$/
const HOLD = /^(?:(?:oh|ok|okay|um|uh|no|please|just) )*(?:wait|hold on|hang on|(?:just )?(?:one|a) (?:sec|second|moment|minute)|pause)(?: (?:wait|hold on|(?:one|a) (?:sec|second|moment|minute)|please))*$/
const DROP = /^(?:(?:no|nope|nah|not that|not this|wrong|that's wrong|that's not (?:it|right|what i (?:meant|said|asked for|asked)))(?: |$))+$/
const LEAD = "(?:(?:ok|okay|oh|um|uh|wait|actually|now|please|yeah|yes|cool|great|nice|hey|so) )*"
const MORE = new RegExp(`^${LEAD}(?:and|also|then|plus|next|after that|afterwards|as well|when (?:you're|you are|that's|it's) (?:done|finished)|once (?:you're|that's|it's) (?:done|finished))\\b`)
const FIX = /^(?:(?:oh|ok|okay|um|uh|so) )*(?:no|nope|nah|wait|actually|sorry|hold on|not that|not the|not a|i meant|i said|i mean|instead|rather|scratch that|make that)\b|\binstead$/
const EDIT = new RegExp(`^${LEAD}(?:(?:can|could|would|will) you )?(?:please )?(?:add|connect|link|label|colou?r|rename|move|make (?:it|that|this|the|them|these|those|all)|delete|remove|change|put|highlight|group|align|resize|call|mark|turn|give|swap|replace|duplicate|copy|bold|enlarge|shrink)\\b`)
const ASK = new RegExp(`^${LEAD}(?:what|why|where|which|who|when|how(?! about)|is|are|does|do|did|has|have|can you (?:explain|tell))\\b`)
const NEW = /\b(?:draw|diagram|design|sketch|map out|flow ?chart|brainstorm|visuali[sz]e|timeline|mind ?map|roadmap|table|chart|start over|start again|new (?:tab|board|one|drawing))\b/

// carry: not for us. hold: stay paused, more is coming. drop: take it back, that is all.
// correct: take it back and do it right. add: finish, then this too. new: leave it there
// and start this. mix: carry on, taking this into account.
export function interruption(text) {
  const t = clean(text)
  if (!t || NOISE.test(t)) return 'carry'
  if (HOLD.test(t)) return 'hold'
  if (DROP.test(t)) return 'drop'
  if (MORE.test(t)) return 'add'
  if (FIX.test(t)) return 'correct'
  if (EDIT.test(t)) return 'add'
  if (ASK.test(t)) return 'add'
  return NEW.test(t) ? 'new' : 'mix'
}

// Is it worth asking the agent already, before you have finished? Only when what was
// said could stand as a request.
export const startable = (text) => clean(text).split(' ').length >= 3 && !NOISE.test(clean(text)) && !HOLD.test(clean(text))
