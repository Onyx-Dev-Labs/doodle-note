/** Exercise real local inference on synthetic meetings. Never download a model. */
import assert from 'node:assert/strict'
import { LOCAL_MODELS } from '../src/catalog'
import { LocalNotesEngine } from '../src/local-engine'
import { LocalModelStore } from '../src/model-store'

const directory = process.argv[2]
if (!directory) throw new Error('Pass a directory containing the downloaded Fast model.')
const spec = LOCAL_MODELS.find((model) => model.id === 'qwen3-4b-instruct')!
const modelPath = await new LocalModelStore([directory]).find(spec)
assert.ok(modelPath, 'Fast model missing or incorrect. Download it in DoodleNote first.')

const cases = [
  {
    title: 'QA project schedule',
    speaker: 'You',
    text: 'Welcome to the team meeting. Today we are reviewing the project schedule. The final confirmation number is 749. Welcome to the team meeting. Today we are reviewing the project schedule.',
    rough: 'Keep this QA note through re-transcription.',
    facts: [/\b749\b/]
  },
  {
    speaker: 'Priya Patel',
    text: "I'll send the revised budget to Mia by Friday. The total remains $42,000.",
    facts: [/Priya/, /Mia/, /Friday/, /42,?000/],
    commitment: true
  },
  {
    speaker: 'You',
    text: 'Could someone check with the printer? Maybe we should call on Tuesday.',
    facts: [/printer/i, /Tuesday/i]
  },
  {
    speaker: 'Sam',
    text: 'We need a shipping estimate by Monday. Nobody has volunteered yet.',
    facts: [/Monday/i]
  },
  {
    speaker: 'You',
    text: "I won't send the contract. Please wait for legal to approve it.",
    facts: [/contract/i, /legal/i]
  }
]

const engine = new LocalNotesEngine({ modelUri: spec.uri, modelPath })
const start = Date.now()
try {
  await engine.prepare()
  console.log('Model load (ms)', Date.now() - start)
  for (const fixture of cases) {
    const { speaker, text } = fixture
    const before = Date.now()
    const result = await engine.generateNotes({
      title: fixture.title ?? 'Weekly check-in',
      rawNotesMarkdown: fixture.rough ?? '',
      segments: [{ speaker, text, startMs: 0 }],
      speakers: [{ label: speaker, isSelf: speaker === 'You' }]
    })
    console.log({ speaker, text, elapsedMs: Date.now() - before, notes: result.markdown })
    for (const fact of fixture.facts) assert.match(result.markdown, fact)
    if (!fixture.commitment) {
      assert.doesNotMatch(result.markdown, /\[[ xX]\]|^#+\s+(action items|next steps)/im)
    }
  }
  console.log('Review the printed notes for meaning, attribution, dates and implied commitments.')
} finally {
  await engine.dispose()
}
