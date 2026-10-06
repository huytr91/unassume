/**
 * Offline Unassume vs raw compare harness.
 *
 *   cd web
 *   npm run test:compare
 *   npm run test:compare -- --file=everyday-50.json
 *   npm run test:compare -- --file=system-build-50.json --json
 *   npm run test:sample50
 */
import { mkdirSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { planInterview } from './planner.ts'
import { looksLikeSubjectMatterQuiz } from './call-a-policy.ts'

export type BenchmarkCase = {
  id: string
  request: string
  locale?: 'vi' | 'en'
  category?: string
  domain_hint?: string
  seeded_by: 'maintainer' | 'community'
  note?: string
  expect_interview?: boolean
  /** At least this many of expect_slots_any must appear in first-turn questions. */
  expect_slot_hits_min?: number
  expect_slots_any?: string[]
  hidden?: string[]
}

type CaseResult = {
  id: string
  category?: string
  request: string
  ok: boolean
  checks: {
    interviewOk: boolean
    quizOk: boolean
    slotOk: boolean
    progressiveOk: boolean
  }
  plan: {
    ordinaryQa: boolean
    interview: boolean
    pack: string | null
    intent: string
    needsModelInterview: boolean
    slots: string[]
    questions: { id: string; text: string; options: string[] }[]
    quizHits: string[]
  }
  slotDetail?: string
  notes: string[]
}

const benchRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../benchmark')

function loadCases(): BenchmarkCase[] {
  const dir = join(benchRoot, 'cases')
  if (!existsSync(dir)) return []
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
  const all: BenchmarkCase[] = []
  for (const f of files) {
    const raw = JSON.parse(readFileSync(join(dir, f), 'utf8')) as BenchmarkCase | BenchmarkCase[]
    if (Array.isArray(raw)) all.push(...raw)
    else all.push(raw)
  }
  return all
}

function unassumeBranch(request: string) {
  const plan = planInterview(request)
  const quizHits = plan.questions.filter((q) => looksLikeSubjectMatterQuiz(q.text, q.options))
  return {
    interview: !plan.ordinaryQa && plan.questions.length > 0,
    ordinaryQa: plan.ordinaryQa,
    intent: plan.intent,
    pack: plan.pack?.id ?? null,
    needsModelInterview: plan.needsModelInterview,
    questions: plan.questions.map((q) => ({ id: q.id, text: q.text, options: q.options })),
    quizHits: quizHits.map((q) => q.id),
    slots: plan.questions.map((q) => q.id),
  }
}

function slotExpectationOk(c: BenchmarkCase, slots: string[]): { ok: boolean; hits: string[]; detail: string } {
  if (!c.expect_slots_any?.length) {
    return { ok: true, hits: [], detail: 'no slot golden' }
  }
  const want = new Set(c.expect_slots_any)
  const hits = slots.filter((s) => want.has(s))
  const min = c.expect_slot_hits_min ?? Math.min(2, c.expect_slots_any.length)
  const ok = hits.length >= min
  return {
    ok,
    hits,
    detail: `slot_hits=${hits.length}/${min} [${hits.join(',') || 'none'}] want_any=[${c.expect_slots_any.join(',')}]`,
  }
}

function scoreCase(c: BenchmarkCase): CaseResult {
  const ua = unassumeBranch(c.request)
  const notes: string[] = []
  const interviewOk = c.expect_interview == null || ua.interview === c.expect_interview
  if (!interviewOk) notes.push(`interview expected=${c.expect_interview} actual=${ua.interview}`)

  const quizOk = ua.quizHits.length === 0
  if (!quizOk) notes.push(`quizHits=${ua.quizHits.join(',')}`)

  const slotCheck = slotExpectationOk(c, ua.slots)
  if (!slotCheck.ok) notes.push(slotCheck.detail)

  const progressiveOk = !ua.interview || ua.questions.length <= 4
  if (!progressiveOk) notes.push(`asked ${ua.questions.length} > 4`)

  const checks = {
    interviewOk,
    quizOk,
    slotOk: slotCheck.ok,
    progressiveOk,
  }
  const ok = Object.values(checks).every(Boolean)

  return {
    id: c.id,
    category: c.category,
    request: c.request,
    ok,
    checks,
    plan: {
      ordinaryQa: ua.ordinaryQa,
      interview: ua.interview,
      pack: ua.pack,
      intent: ua.intent,
      needsModelInterview: ua.needsModelInterview,
      slots: ua.slots,
      questions: ua.questions,
      quizHits: ua.quizHits,
    },
    slotDetail: c.expect_slots_any?.length ? slotCheck.detail : undefined,
    notes,
  }
}

function printCase(c: BenchmarkCase, result: CaseResult) {
  console.log('\n' + '='.repeat(72))
  console.log(`${c.id}  [seeded_by=${c.seeded_by}]  ${c.category ?? c.domain_hint ?? ''}`)
  console.log(`REQUEST: ${c.request}`)
  if (c.note) console.log(`NOTE: ${c.note}`)
  console.log(
    `plan: ordinary=${result.plan.ordinaryQa} interview=${result.plan.interview} pack=${result.plan.pack} slots=[${result.plan.slots.join(',')}]`,
  )
  console.log(`checks: ${JSON.stringify(result.checks)} → ${result.ok ? 'PASS' : 'FAIL'}`)
  if (result.notes.length) console.log(`notes: ${result.notes.join('; ')}`)
}

function main() {
  const args = process.argv.slice(2)
  const only = args.find((a) => a.startsWith('--case='))?.slice('--case='.length)
    ?? (args.includes('--case') ? args[args.indexOf('--case') + 1] : undefined)
  const fileFilter = args.find((a) => a.startsWith('--file='))?.slice('--file='.length)
    ?? (args.includes('--file') ? args[args.indexOf('--file') + 1] : undefined)
  const writeJson = args.includes('--json') || Boolean(fileFilter)
  const quiet = args.includes('--quiet')

  let cases = loadCases()
  let sourceLabel = 'all-cases'
  if (fileFilter) {
    const dir = join(benchRoot, 'cases')
    const path = join(dir, fileFilter.endsWith('.json') ? fileFilter : `${fileFilter}.json`)
    if (!existsSync(path)) {
      console.error(`Case file not found: ${path}`)
      process.exit(1)
    }
    const raw = JSON.parse(readFileSync(path, 'utf8')) as BenchmarkCase | BenchmarkCase[]
    cases = Array.isArray(raw) ? raw : [raw]
    sourceLabel = fileFilter.replace(/\.json$/i, '')
  }
  if (only) cases = cases.filter((c) => c.id === only)
  if (!cases.length) {
    console.error('No benchmark cases found under benchmark/cases/')
    process.exit(1)
  }

  console.log(`Offline compare source=${sourceLabel} cases=${cases.length}`)

  const rows: CaseResult[] = []
  let failed = 0
  const fails: string[] = []
  for (const c of cases) {
    const result = scoreCase(c)
    rows.push(result)
    if (!quiet) printCase(c, result)
    if (!result.ok) {
      failed += 1
      fails.push(c.id)
    }
  }

  const passed = cases.length - failed
  const summary = {
    source: sourceLabel,
    mode: 'offline-plan',
    note: 'Offline planner/interview checks (model-first Call A not invoked). Gold slots + expect_interview + anti-quiz + ≤4 questions.',
    total: cases.length,
    passed,
    failed,
    passRate: `${passed}/${cases.length}`,
    failedIds: fails,
    at: new Date().toISOString(),
    byCategory: {} as Record<string, { total: number; passed: number }>,
    rows,
  }
  for (const r of rows) {
    const cat = r.category || 'uncategorized'
    if (!summary.byCategory[cat]) summary.byCategory[cat] = { total: 0, passed: 0 }
    summary.byCategory[cat].total += 1
    if (r.ok) summary.byCategory[cat].passed += 1
  }

  console.log('\n' + '='.repeat(72))
  console.log(`Offline compare: ${passed}/${cases.length} checks passed.`)
  if (fails.length) console.log(`Failed: ${fails.join(', ')}`)
  console.log('By category:', JSON.stringify(summary.byCategory))

  if (writeJson) {
    const outDir = join(benchRoot, 'results')
    mkdirSync(outDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const outFile = join(outDir, `compare-${sourceLabel}-${stamp}.json`)
    const latestFile = join(outDir, `compare-${sourceLabel}-latest.json`)
    const payload = JSON.stringify(summary, null, 2)
    writeFileSync(outFile, payload)
    writeFileSync(latestFile, payload)
    console.log(`Wrote ${outFile}`)
    console.log(`Wrote ${latestFile}`)
  }

  if (failed) process.exit(1)
}

main()
