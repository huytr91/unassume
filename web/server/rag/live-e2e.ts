/**
 * Live E2E (model-first): runInterviewTurn (Call A) → auto-confirm → compileVerifiedAnswer.
 *
 *   cd web
 *   npm run test:live
 *   npm run test:live -- --model qwen2.5:3b --limit 8
 *   npm run test:live -- --model qwen2.5:3b --clarify-model qwen2.5:3b --limit 4
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  compileVerifiedAnswer,
  runInterviewTurn,
  type Fact,
} from '../declare-engine.ts'
import { chatCompletion } from '../providers.ts'
import { planInterview } from './planner.ts'
import { looksLikeThinRefusal } from './thin-answer.ts'

type Case = {
  id: string
  request: string
  expect_interview?: boolean
  note?: string
}

const LIVE_CASES: Case[] = [
  { id: 'E2E-L01', request: 'Tại sao buổi sáng ngủ dậy tôi hay bị khô miệng?', expect_interview: false },
  { id: 'E2E-T01', request: 'API là gì và tại sao phần mềm lại cần API?', expect_interview: false },
  { id: 'E2E-F01', request: 'Lãi suất 8% một năm nghĩa là nếu tôi gửi 100 triệu thì cuối năm nhận được bao nhiêu?', expect_interview: false },
  { id: 'E2E-S01', request: 'Tôi muốn xây hệ thống quản lý nhân viên, có chấm công và tính lương.', expect_interview: true },
  { id: 'E2E-S03', request: 'Tôi cần một hệ thống tự động đọc email và xử lý các yêu cầu từ khách hàng.', expect_interview: true },
  { id: 'E2E-T10', request: 'Nếu muốn xây một tool AI xử lý file PDF hàng loạt thì kiến trúc cơ bản nên như thế nào?', expect_interview: true },
  { id: 'E2E-A10', request: 'Tôi muốn xây một AI agent có thể truy cập các hệ thống nội bộ và làm việc thay nhân viên.', expect_interview: true },
  { id: 'E2E-P10', request: 'Tôi muốn xây một hệ thống giúp công ty giảm càng nhiều công việc thủ công càng tốt.', expect_interview: true },
]

function pickOption(options: string[]): string {
  const preferred = options.find((o) => !/chưa quyết định|not decided/i.test(o))
  return (preferred || options[0] || 'Chưa quyết định').replace(/^\★\s*/, '')
}

function scoreLive(args: {
  c: Case
  plan: ReturnType<typeof planInterview>
  interviewSource?: string
  confirmed: Fact[]
  result: Awaited<ReturnType<typeof compileVerifiedAnswer>>
}): { ok: boolean; checks: Record<string, boolean>; notes: string[] } {
  const notes: string[] = []
  const interview = !args.plan.ordinaryQa
  const interviewOk = args.c.expect_interview == null || interview === args.c.expect_interview
  if (!interviewOk) notes.push(`interview expected=${args.c.expect_interview} actual=${interview}`)

  const progressiveOk = args.confirmed.length <= 4 || args.plan.ordinaryQa
  if (!progressiveOk) notes.push(`confirmed ${args.confirmed.length} > 4`)

  const thin = looksLikeThinRefusal(args.result.answer)
  const thinOk = !thin
  if (!thinOk) notes.push('answer looks like thin refusal')

  const objOk = args.result.verifiedPrompt.includes(args.c.request.trim().slice(0, Math.min(40, args.c.request.length)))
    || args.result.structuredRequest.includes(args.c.request.trim())
  if (!objOk) notes.push('portable OBJECTIVE missing original request')

  const confirmedBlob = args.confirmed.map((f) => `${f.label} ${f.value}`).join(' ')
  const stackHits = args.result.answer.match(/\b(PostgreSQL|MongoDB|Google (?:OAuth|login)|multi-tenant|React Native)\b/gi) || []
  const inventedHits = stackHits.filter((term) => !new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(confirmedBlob))
  const inventedStack = inventedHits.length > 0
    && !/giả định|assumption|nếu bạn chọn|if you (choose|pick)/i.test(args.result.answer)
  const dontAssumeOk = !inventedStack || args.plan.ordinaryQa
  if (!dontAssumeOk) notes.push(`answer asserts stack without labeling as assumption (${inventedHits.join(', ')})`)

  const answerLenOk = args.result.answer.trim().length >= 80
  if (!answerLenOk) notes.push('answer too short')

  const modelFirstOk = args.plan.ordinaryQa
    || args.interviewSource === 'model'
    || args.interviewSource === 'merged'
    || args.interviewSource === 'fallback'
  if (!modelFirstOk) notes.push(`expected Call A path, source=${args.interviewSource}`)

  const checks = {
    interviewOk,
    progressiveOk,
    thinOk,
    objOk,
    dontAssumeOk,
    answerLenOk,
    modelFirstOk,
  }
  const ok = Object.values(checks).every(Boolean)
  return { ok, checks, notes }
}

async function main() {
  const argv = process.argv.slice(2)
  const model = argv.find((a) => a.startsWith('--model='))?.slice('--model='.length)
    ?? (argv.includes('--model') ? argv[argv.indexOf('--model') + 1] : 'qwen2.5:3b')
  const clarifyModel = argv.find((a) => a.startsWith('--clarify-model='))?.slice('--clarify-model='.length)
    ?? (argv.includes('--clarify-model') ? argv[argv.indexOf('--clarify-model') + 1] : undefined)
  const limitRaw = argv.find((a) => a.startsWith('--limit='))?.slice('--limit='.length)
    ?? (argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : undefined)
  const limit = limitRaw ? Number(limitRaw) : LIVE_CASES.length
  const cases = LIVE_CASES.slice(0, Number.isFinite(limit) ? limit : LIVE_CASES.length)

  console.log(`Live E2E model-first answer=${model} clarify=${clarifyModel || model} cases=${cases.length}`)
  const rows: unknown[] = []
  let failed = 0

  for (const c of cases) {
    console.log('\n' + '='.repeat(72))
    console.log(`${c.id}: ${c.request}`)
    const seedPlan = planInterview(c.request)
    console.log(`seed: ordinary=${seedPlan.ordinaryQa} pack=${seedPlan.pack?.id ?? null} needsModel=${seedPlan.needsModelInterview}`)

    const started = Date.now()
    try {
      const turn = await runInterviewTurn({
        provider: 'ollama',
        apiKey: 'ollama',
        model,
        clarifyModel,
        request: c.request,
        answers: [],
        confirmed: [],
        chat: chatCompletion,
      })

      let confirmed: Fact[]
      if (turn.status === 'CLEAR' || seedPlan.ordinaryQa) {
        confirmed = turn.confirmed.length
          ? turn.confirmed
          : [{ id: 'goal', label: 'Yêu cầu', value: c.request.trim() }]
      } else {
        confirmed = turn.questions.map((q) => ({
          id: q.id,
          label: q.label || q.id,
          value: pickOption(q.options),
        }))
      }

      console.log(`interview source=${turn.source} slots=[${confirmed.map((f) => f.id).join(',')}]`)
      console.log(`confirmed: ${confirmed.map((f) => `${f.id}=${f.value}`).join(' | ')}`)

      const result = await compileVerifiedAnswer({
        provider: 'ollama',
        apiKey: 'ollama',
        model,
        request: c.request,
        confirmed,
        mode: 'verified',
        chat: chatCompletion,
      })
      const ms = Date.now() - started
      const scored = scoreLive({
        c,
        plan: seedPlan,
        interviewSource: turn.source,
        confirmed,
        result,
      })
      console.log(`answer (${ms}ms, ${result.answer.length} chars): ${result.answer.slice(0, 180).replace(/\s+/g, ' ')}…`)
      console.log(`portable OBJECTIVE line: ${(result.structuredRequest.match(/OBJECTIVE\n([^\n]+)/)?.[1] || '').slice(0, 100)}`)
      console.log(`checks: ${JSON.stringify(scored.checks)} → ${scored.ok ? 'PASS' : 'FAIL'}`)
      if (scored.notes.length) console.log(`notes: ${scored.notes.join('; ')}`)
      if (!scored.ok) failed += 1
      rows.push({
        id: c.id,
        request: c.request,
        ms,
        ordinaryQa: seedPlan.ordinaryQa,
        pack: seedPlan.pack?.id ?? null,
        interviewSource: turn.source,
        slots: confirmed.map((f) => f.id),
        confirmed,
        checks: scored.checks,
        ok: scored.ok,
        notes: scored.notes,
        answerPreview: result.answer.slice(0, 400),
        verifiedPromptPreview: result.verifiedPrompt.slice(0, 500),
      })
    } catch (err) {
      failed += 1
      const message = err instanceof Error ? err.message : String(err)
      console.log(`ERROR → FAIL: ${message}`)
      rows.push({ id: c.id, request: c.request, ok: false, error: message })
    }
  }

  const outDir = join(dirname(fileURLToPath(import.meta.url)), '../../../benchmark/results')
  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const outFile = join(outDir, `live-e2e-${stamp}.json`)
  writeFileSync(outFile, JSON.stringify({
    model,
    clarifyModel: clarifyModel || model,
    provider: 'ollama',
    mode: 'model-first',
    total: cases.length,
    passed: cases.length - failed,
    failed,
    at: new Date().toISOString(),
    rows,
  }, null, 2))

  console.log('\n' + '='.repeat(72))
  console.log(`Live E2E: ${cases.length - failed}/${cases.length} passed`)
  console.log(`Wrote ${outFile}`)
  if (failed) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
