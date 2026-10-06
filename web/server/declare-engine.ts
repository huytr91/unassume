import { localFallbackFromPlanner } from './rag/fallback.ts'
import {
  CALL_A_ALLOWED_SLOTS,
  CALL_A_SYSTEM,
  filterCallAQuestions,
  filterOutOfScopeQuestions,
  isGrowthBrief,
  mergeCallAQuestions,
  metaQuestionsForSlots,
} from './rag/call-a-policy.ts'
import {
  planFollowUps,
  planInterview,
  scoreClear,
  type PersonalHint,
  type PlannedQuestion,
} from './rag/planner.ts'
import { detectDomainPack } from './rag/packs/index.ts'
import { detectIntent, detectLocale } from './rag/ontology.ts'
import { buildFollowUpQuestions, looksLikeThinRefusal, nextClarifySlots } from './rag/thin-answer.ts'
import { buildPortablePromptDocument, type PortablePromptDocument } from './rag/portable-prompt.ts'
import { sanitizeConfirmedFacts } from '../src/lib/slot-safety.ts'
import type { ChatMessage, ProviderId } from './providers.ts'

export type Fact = { id: string; label: string; value: string }
export type Answer = { questionId: string; value: string }

export type InterviewQuestion = {
  id: string
  label?: string
  text: string
  context?: string
  options: string[]
  allowCustom: true
  allowNotDecided?: boolean
  priority: 'blocking' | 'important' | 'optional'
  reason?: string
}

export type InterviewTurn = {
  status: 'NOT_CLEAR' | 'CLEAR'
  progress: { confirmedCount: number; remainingEstimate: number; percentHint: number }
  questions: InterviewQuestion[]
  confirmed: Fact[]
  suggested: Fact[]
  unknown: { id: string; label: string; impact: string }[]
  reasonSummary?: string
  source?: 'rag' | 'model' | 'fallback' | 'merged' | 'clear'
  meta?: { intent?: string; pack?: string | null }
}

export type VerifiedResult = {
  answer: string
  structuredRequest: string
  verifiedPrompt: string
  /** Schema v1.0 portable prompt document (see schemas/portable-prompt.schema.json). */
  portableDocument: PortablePromptDocument
  mode?: 'verified' | 'passthrough'
  /** When true, UI should show answer AND offer continue-clarify (never hide the answer). */
  needsMoreInterview?: boolean
  followUpQuestions?: InterviewQuestion[]
  reasonSummary?: string
}

type ChatFn = (args: {
  provider: ProviderId
  apiKey: string
  model: string
  messages: ChatMessage[]
  temperature?: number
  signal?: AbortSignal
}) => Promise<string>

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = (fenced?.[1] ?? text).trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('Model did not return JSON')
  return JSON.parse(raw.slice(start, end + 1))
}

const ANSWER_SYSTEM = `You are Unassume — a professional answer compiler.

Hard rule: ALWAYS deliver a useful answer. Never reply with refusal-only text like "không đủ dữ liệu" / "cannot determine" without a concrete deliverable.

How to handle missing details:
- State explicit assumptions in one short line.
- Give a practical framework, checklist, or steps the user can use now.
- Label what would change if they add more specifics later.
- Do NOT invent fake project facts, numbers, credentials, schedules, or "already done" claims.

Style:
- Match the user's language (Vietnamese or English).
- Clear, direct, professional. No filler, no hype, no "As an AI…".

Return ONE JSON object only:
{
  "answer": string,
  "structuredRequest": string,
  "verifiedPrompt": string,
  "adequacy": "sufficient" | "needs_more"
}

adequacy = "needs_more" means the answer is useful but would get sharper with more brief details. Still include a full answer.
adequacy = "sufficient" means confirmed facts already support a solid deliverable.

CRITICAL for structuredRequest / verifiedPrompt:
- OBJECTIVE must be the user's originalRequest text verbatim (never replace with option labels like "Ra quyết định" / "Make a decision").
- CONFIRMED REQUIREMENTS = only userConfirmedFacts.
- UNRESOLVED ITEMS = real open gaps (never claim "none" if the answer still needs clarifying questions).
- Do not invent stacks, files, emails, or process steps the user did not confirm.

structuredRequest — plain text with these section headers (only facts the user confirmed; do not invent Fed/VIX/news claims):
OBJECTIVE, CONFIRMED REQUIREMENTS, CONSTRAINTS, UNRESOLVED ITEMS, OUTPUT REQUIREMENTS, INSTRUCTIONS TO DOWNSTREAM AI.
Omit BUSINESS RULES / USER DECISIONS unless the user explicitly stated them.

verifiedPrompt — a single ready-to-paste brief for another AI/agent. Must include:
1) One short instruction line (do not invent; use confirmed only; ask if material gaps remain)
2) The full structuredRequest body
Never set verifiedPrompt to only the user's original one-line question.`

const PASSTHROUGH_SYSTEM = `You are Unassume in partial-clarification mode (user chose to proceed early).

Hard rule: ALWAYS deliver a useful answer (framework / checklist / steps). Never refusal-only.

Rules:
1. originalRequest is the goal; confirmed facts are constraints; state assumptions when needed.
2. Do NOT invent credentials, schedules, destinations, or claims that tools already ran.
3. Match the user's language. Professional, concise — no filler, no "As an AI…".
4. If Vietnamese, one short opening line that clarification was partial. If English, one short English equivalent. No ALL-CAPS labels in the answer body.

Return ONE JSON object only:
{
  "answer": string,
  "structuredRequest": string,
  "verifiedPrompt": string,
  "adequacy": "sufficient" | "needs_more"
}`

function buildStructuredFallback(
  request: string,
  confirmed: Fact[],
  locale: 'vi' | 'en',
  mode: 'verified' | 'passthrough',
  unresolvedItems: string[] = [],
): string {
  const lines = confirmed.map((f) => `- ${f.label}: ${f.value}`).join('\n')
    || (locale === 'vi' ? '- (chưa có fact nào được xác nhận)' : '- (no confirmed facts yet)')
  const unresolved = unresolvedItems.length
    ? unresolvedItems.map((u) => `- ${u}`).join('\n')
    : (locale === 'vi'
      ? '- Không còn mục mở tường minh — vẫn chỉ dùng fact đã xác nhận; thiếu thì hỏi lại.'
      : '- No explicit open items — still use confirmed facts only; ask if material gaps remain.')
  const instr = locale === 'vi'
    ? [
      '- OBJECTIVE là yêu cầu gốc của user — không thay bằng nhãn kiểu “Ra quyết định”.',
      '- Chỉ dùng CONFIRMED REQUIREMENTS. Không bịa số liệu, nguồn, stack, hay side-effect.',
      '- Nếu UNRESOLVED còn mục: nêu giả định ngắn hoặc hỏi trước khi khẳng định.',
      '- Trả lời hữu ích (khung / checklist / bước), không refusal-only.',
    ].join('\n')
    : [
      '- OBJECTIVE is the user\'s original request — do not replace it with labels like “Make a decision”.',
      '- Use only CONFIRMED REQUIREMENTS. Do not invent figures, sources, stacks, or side-effects.',
      '- If UNRESOLVED has items: state a short assumption or ask before asserting.',
      '- Deliver a useful framework/checklist — never refusal-only.',
    ].join('\n')
  return [
    'OBJECTIVE',
    request.trim(),
    '',
    'CONFIRMED REQUIREMENTS',
    lines,
    '',
    'CONSTRAINTS',
    mode === 'passthrough'
      ? (locale === 'vi' ? '- Brief làm rõ một phần — không bịa phần còn thiếu.' : '- Partial clarification — do not invent missing pieces.')
      : (locale === 'vi' ? '- Không bịa yêu cầu chưa được xác nhận.' : '- Do not invent unconfirmed requirements.'),
    '',
    'UNRESOLVED ITEMS',
    unresolved,
    '',
    'OUTPUT REQUIREMENTS',
    locale === 'vi' ? '- Trả lời rõ, có cấu trúc; nêu giả định nếu cần.' : '- Clear structured answer; state assumptions if needed.',
    '',
    'INSTRUCTIONS TO DOWNSTREAM AI',
    instr,
  ].join('\n')
}

function buildHowToFrameworkFallback(
  request: string,
  confirmed: Fact[],
  locale: 'vi' | 'en',
): string {
  const facts = confirmed.map((f) => `- ${f.label}: ${f.value}`).join('\n') || '(none)'
  if (locale === 'vi') {
    return [
      `Giả định: bạn đang cần hướng dẫn thực dụng cho yêu cầu “${request.trim()}”.`,
      'Khung làm việc (điền chi tiết của bạn vào từng bước):',
      '1) Định nghĩa: trong ngữ cảnh của bạn, thuật ngữ/tài liệu này gồm những mục bắt buộc nào?',
      '2) Thu thập đầu vào: người liên quan, dữ liệu, mẫu cũ (nếu có).',
      '3) Phác thảo cấu trúc: mục lục / các phần tiêu chuẩn.',
      '4) Điền nội dung theo từng phần; đánh dấu chỗ còn thiếu.',
      '5) Rà soát: ai duyệt, tiêu chí “xong”, phiên bản lưu trữ.',
      '',
      'Checklist hành động ngay:',
      '- Viết 5–7 mục lục dự kiến',
      '- Liệt kê 3 nguồn/đầu vào bạn đã có',
      '- Đánh dấu mục nào bắt buộc vs tùy chọn',
      '',
      'Đã ghi nhận từ brief:',
      facts,
      '',
      'Phần còn mở: bổ sung định nghĩa chính xác + ví dụ mẫu nếu muốn bản cụ thể hơn.',
    ].join('\n')
  }
  return [
    `Assumption: you need a practical guide for “${request.trim()}”.`,
    'Working framework (fill in your specifics):',
    '1) Define required sections in your context.',
    '2) Gather inputs: stakeholders, data, prior templates.',
    '3) Outline the structure.',
    '4) Draft each section; mark gaps.',
    '5) Review: who approves, done criteria, versioning.',
    '',
    'Act now:',
    '- Draft a 5–7 item outline',
    '- List 3 inputs you already have',
    '- Mark must-have vs optional',
    '',
    'Confirmed from brief:',
    facts,
    '',
    'Open: add precise definition + a sample if you want a more concrete draft.',
  ].join('\n')
}

function buildPortablePrompt(structured: string, locale: 'vi' | 'en'): string {
  const lead = locale === 'vi'
    ? 'Thực hiện brief sau đây. Chỉ dùng phần đã xác nhận. Không bịa. Phần còn mở phải nêu rõ hoặc hỏi lại trước khi khẳng định.'
    : 'Execute the brief below. Use only confirmed items. Do not invent. State or ask about open items before asserting.'
  return `${lead}\n\n${structured.trim()}`
}

function friendlyEngineError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err)
  if (/did not return json/i.test(raw)) {
    return Object.assign(new Error('Model trả về sai định dạng. Thử lại hoặc đổi model.'), { status: 502 })
  }
  if (/empty/i.test(raw)) {
    return Object.assign(new Error('Model không trả lời được. Thử lại hoặc đổi model.'), { status: 502 })
  }
  return err instanceof Error ? err : new Error(raw)
}

function userFacingSummary(locale: 'vi' | 'en', kind: 'ask' | 'clear' | 'ordinary' | 'follow'): string {
  if (locale === 'vi') {
    switch (kind) {
      case 'ordinary':
        return 'Đủ rõ để trả lời.'
      case 'clear':
        return 'Đã đủ thông tin để trả lời.'
      case 'follow':
        return 'Còn vài điểm cần làm rõ — chọn phương án hoặc nhập Phương án khác.'
      default:
        return 'Chọn phương án phù hợp hoặc nhập Phương án khác.'
    }
  }
  switch (kind) {
    case 'ordinary':
      return 'Clear enough to answer.'
    case 'clear':
      return 'Enough information to answer.'
    case 'follow':
      return 'A few points still need clarification — choose an option or use Other.'
    default:
      return 'Choose an option or enter your own under Other.'
  }
}

function toInterview(q: PlannedQuestion): InterviewQuestion {
  return {
    id: q.id,
    label: q.label,
    text: q.text,
    options: q.options.map((o) => o.replace(/^\★\s*/, '★ ')),
    allowCustom: true,
    allowNotDecided: true,
    priority: q.priority,
    // Internal reason kept off the wire for UI cleanliness
  }
}

function parseModelQuestions(raw: unknown): PlannedQuestion[] {
  const data = raw as { questions?: Array<Partial<PlannedQuestion> & { ask?: string }> }
  if (!Array.isArray(data.questions)) return []
  return data.questions.slice(0, 4).map((q, i) => ({
    id: (q.id || `m${i + 1}`) as PlannedQuestion['id'],
    label: String(q.label || q.id || `Q${i + 1}`),
    text: String(q.text || q.ask || 'Please clarify'),
    options: Array.isArray(q.options) && q.options.length
      ? q.options.map(String).slice(0, 6)
      : ['Yes', 'No', 'Not decided'],
    priority: (['blocking', 'important', 'optional'].includes(String(q.priority))
      ? q.priority
      : 'important') as PlannedQuestion['priority'],
    reason: 'Call A (model)',
  }))
}

function progress(confirmedCount: number, remaining: number, clear: boolean) {
  if (clear) return { confirmedCount, remainingEstimate: 0, percentHint: 100 }
  return {
    confirmedCount,
    remainingEstimate: remaining,
    percentHint: Math.min(95, Math.round((confirmedCount / Math.max(1, confirmedCount + remaining)) * 100)),
  }
}

const SLOT_LABELS_VI: Record<string, string> = {
  objective: 'Mục tiêu',
  platform: 'Nền tảng',
  auth: 'Đăng nhập',
  database: 'Cơ sở dữ liệu',
  scope: 'Phạm vi',
  output: 'Đầu ra',
  constraints: 'Ràng buộc',
  audience: 'Đối tượng',
  evidence: 'Nguồn',
  source: 'Nguồn',
  actor: 'Vai trò',
  success: 'Tiêu chí xong',
  schedule: 'Lịch',
  risk: 'Rủi ro',
  artifact: 'Thành phần / artifact',
  existing: 'Hiện trạng',
  destination: 'Đích',
  goal: 'Yêu cầu',
  request: 'Yêu cầu',
}

function mergeConfirmed(prior: Fact[], answers: Answer[], labels?: Map<string, string>): Fact[] {
  const map = new Map(prior.map((f) => [f.id, f]))
  for (const a of answers) {
    if (!a.value.trim()) continue
    const cleaned = a.value.replace(/^\★\s*/, '').trim()
    map.set(a.questionId, {
      id: a.questionId,
      label:
        labels?.get(a.questionId)
        || prior.find((f) => f.id === a.questionId)?.label
        || SLOT_LABELS_VI[a.questionId]
        || a.questionId,
      value: cleaned,
    })
  }
  return [...map.values()]
}

function ensureQuestions(
  list: InterviewQuestion[],
  request: string,
  missingSlots: string[],
): InterviewQuestion[] {
  if (list.length) return list
  const locale = detectLocale(request)
  const meta = metaQuestionsForSlots(
    missingSlots.length ? missingSlots : ['scope', 'output', 'constraints', 'objective'],
    locale,
  )
  if (meta.length) return meta.map(toInterview)
  return localFallbackFromPlanner(request).map(toInterview)
}

async function callA(args: {
  provider: ProviderId
  apiKey: string
  model: string
  request: string
  confirmed: Fact[]
  intent: string
  packId: string | null
  allowedSlotIds: string[]
  /** Slot ids only — never pack wording (avoids biasing the model). */
  suggestedSlotIds: string[]
  chat: ChatFn
  signal?: AbortSignal
}): Promise<PlannedQuestion[]> {
  const content = await args.chat({
    provider: args.provider,
    apiKey: args.apiKey,
    model: args.model,
    temperature: 0.2,
    signal: args.signal,
    messages: [
      { role: 'system', content: CALL_A_SYSTEM },
      {
        role: 'user',
        content: JSON.stringify({
          originalRequest: args.request,
          intent: args.intent,
          packHint: args.packId,
          alreadyConfirmed: args.confirmed,
          suggestedSlotIds: args.suggestedSlotIds,
          allowedSlotIds: args.allowedSlotIds,
          instruction:
            'You own the interview. Write 1–4 NEW questions for THIS request. Do not copy generic pack templates. No social/SEO/channel unless marketing/growth. No Excel options for PDF-only. No Postgres/auth unless building software. Never quiz subject-matter knowledge.',
        }, null, 2),
      },
    ],
  })
  const parsed = parseModelQuestions(extractJson(content))
  const filtered = filterOutOfScopeQuestions(
    args.request,
    filterCallAQuestions(parsed, args.allowedSlotIds),
  )
  if (filtered.length) return filtered
  // Model empty — generic meta only (never pack channel / brand / Excel templates)
  const safe = (args.suggestedSlotIds.length
    ? args.suggestedSlotIds
    : ['objective', 'output', 'scope', 'constraints']
  )
    .filter((id) => CALL_A_ALLOWED_SLOTS.has(id) && (id !== 'artifact' || isGrowthBrief(args.request)))
    .slice(0, 4)
  return filterOutOfScopeQuestions(
    args.request,
    metaQuestionsForSlots(safe, detectLocale(args.request)),
  ).slice(0, 4)
}

function clarifyAllowlist(args: {
  seedIds: string[]
  missingSlots: string[]
  request: string
}): string[] {
  const ids = new Set<string>([...CALL_A_ALLOWED_SLOTS])
  for (const id of [...args.seedIds, ...args.missingSlots]) {
    if (CALL_A_ALLOWED_SLOTS.has(id)) ids.add(id)
  }
  if (!isGrowthBrief(args.request)) ids.delete('artifact')
  return [...ids]
}

function genericMetaFallback(request: string, slotIds: string[]): InterviewQuestion[] {
  const locale = detectLocale(request)
  const safe = (slotIds.length ? slotIds : ['objective', 'output', 'scope', 'constraints'])
    .filter((id) => id !== 'artifact' || isGrowthBrief(request))
    .slice(0, 4)
  const qs = filterOutOfScopeQuestions(request, metaQuestionsForSlots(safe, locale))
  return (qs.length ? qs : metaQuestionsForSlots(['objective', 'output', 'scope', 'constraints'], locale))
    .slice(0, 4)
    .map(toInterview)
}

export async function runInterviewTurn(args: {
  provider: ProviderId
  apiKey: string
  model: string
  /** Optional model for Call A (clarify); defaults to model. */
  clarifyModel?: string
  request: string
  answers: Answer[]
  confirmed: Fact[]
  personalHints?: PersonalHint[]
  /** Skip CLEAR and ask more meta questions (continue after thin answer). */
  forceClarify?: boolean
  chat: ChatFn
  signal?: AbortSignal
}): Promise<InterviewTurn> {
  const hints = args.personalHints ?? []
  const clarifyModel = (args.clarifyModel ?? args.model).trim() || args.model
  const labelMap = new Map<string, string>()
  for (const f of args.confirmed) labelMap.set(f.id, f.label)
  const confirmed = mergeConfirmed(args.confirmed, args.answers, labelMap)
  const intent = detectIntent(args.request)
  const pack = detectDomainPack(args.request)
  const locale = planLocale(args.request)

  if (args.forceClarify && confirmed.length) {
    const suggested = nextClarifySlots(
      args.request,
      confirmed.map((f) => ({ id: f.id, value: f.value })),
    )
    const allowedSlotIds = clarifyAllowlist({
      seedIds: suggested,
      missingSlots: suggested,
      request: args.request,
    })
    let questions: InterviewQuestion[] = []
    let source: InterviewTurn['source'] = 'model'
    try {
      const modelQs = await callA({
        provider: args.provider,
        apiKey: args.apiKey,
        model: clarifyModel,
        request: args.request,
        chat: args.chat,
        signal: args.signal,
        confirmed,
        intent,
        packId: pack?.id ?? null,
        allowedSlotIds,
        suggestedSlotIds: suggested,
      })
      const merged = mergeCallAQuestions([], modelQs, allowedSlotIds)
      questions = merged.length
        ? merged.map(toInterview)
        : genericMetaFallback(args.request, suggested)
      source = merged.length ? 'model' : 'fallback'
    } catch (error) {
      if (args.signal?.aborted) throw error
      // Last resort: local meta (growth-aware), never hardcode artifact
      questions = buildFollowUpQuestions(
        args.request,
        confirmed.map((f) => ({ id: f.id, value: f.value })),
        locale,
      ).map(toInterview)
      if (!questions.length) questions = genericMetaFallback(args.request, suggested)
      source = 'fallback'
    }
    return {
      status: 'NOT_CLEAR',
      progress: progress(confirmed.length, questions.length, false),
      questions,
      confirmed,
      suggested: [],
      unknown: questions.map((q) => ({
        id: q.id,
        label: q.label || q.text,
        impact: 'changes_outcome_significantly',
      })),
      reasonSummary: locale === 'vi'
        ? 'Bổ sung thêm chi tiết để có câu trả lời cụ thể hơn.'
        : 'Add a few more details for a more concrete answer.',
      source,
      meta: { intent, pack: pack?.id ?? null },
    }
  }

  // First turn
  if (!args.answers.length && !args.confirmed.length) {
    const plan = planInterview(args.request, hints)

    if (plan.ordinaryQa) {
      return {
        status: 'CLEAR',
        progress: progress(1, 0, true),
        questions: [],
        confirmed: [{ id: 'request', label: 'Yêu cầu', value: args.request.trim() }],
        suggested: [],
        unknown: [],
        reasonSummary: userFacingSummary(plan.locale, 'ordinary'),
        source: 'clear',
        meta: { intent: plan.intent, pack: plan.pack?.id ?? null },
      }
    }

    let questions: InterviewQuestion[] = []
    let source: InterviewTurn['source'] = 'model'
    const seedIds = plan.questions.map((q) => q.id)
    const allowedSlotIds = clarifyAllowlist({
      seedIds,
      missingSlots: plan.missingSlots,
      request: args.request,
    })
    const metaFallback = () =>
      genericMetaFallback(
        args.request,
        seedIds.length ? seedIds : ['objective', 'output', 'scope', 'constraints'],
      )

    if (plan.needsModelInterview) {
      try {
        const modelQs = await callA({
          provider: args.provider,
          apiKey: args.apiKey,
          model: clarifyModel,
          request: args.request,
          chat: args.chat,
          signal: args.signal,
          confirmed,
          intent: plan.intent,
          packId: plan.pack?.id ?? null,
          allowedSlotIds,
          suggestedSlotIds: seedIds,
        })
        const merged = mergeCallAQuestions([], modelQs, allowedSlotIds)
        if (merged.length) {
          questions = merged.map(toInterview)
          source = 'model'
        } else {
          questions = metaFallback()
          source = 'fallback'
        }
      } catch (error) {
        if (args.signal?.aborted) throw error
        questions = metaFallback()
        source = 'fallback'
      }
    } else {
      questions = metaFallback()
      source = 'fallback'
    }

    if (!questions.length) questions = metaFallback()

    return {
      status: 'NOT_CLEAR',
      progress: progress(0, questions.length, false),
      questions,
      confirmed: [],
      suggested: [],
      unknown: questions.map((q) => ({
        id: q.id,
        label: q.label || q.text,
        impact: 'changes_outcome_significantly',
      })),
      reasonSummary: userFacingSummary(plan.locale, 'ask'),
      source,
      meta: { intent: plan.intent, pack: plan.pack?.id ?? null },
    }
  }

  // Follow-up: rule CLEAR first, then pack follow-ups, then model only if needed
  const answerSlots = confirmed.map((f) => ({ slot: f.id, value: f.value }))
  const scored = scoreClear({
    intent,
    pack,
    answers: answerSlots,
  })

  if (scored.clear) {
    return {
      status: 'CLEAR',
      progress: progress(confirmed.length, 0, true),
      questions: [],
      confirmed,
      suggested: [],
      unknown: [],
      reasonSummary: userFacingSummary(planLocale(args.request), 'clear'),
      source: 'clear',
      meta: { intent, pack: pack?.id ?? null },
    }
  }

  const follow = planFollowUps(args.request, answerSlots, hints)
  let questions: InterviewQuestion[] = []
  let source: InterviewTurn['source'] = 'model'
  const seedIds = follow.questions.map((q) => q.id)
  const narrow = follow.missingSlots.length
    ? follow.missingSlots
    : scored.missingBlocking.length
      ? scored.missingBlocking
      : ['scope', 'output', 'constraints']
  const allowedSlotIds = clarifyAllowlist({
    seedIds,
    missingSlots: narrow,
    request: args.request,
  })
  const suggestedSlotIds = seedIds.length ? seedIds : narrow
  const metaFallback = () => genericMetaFallback(args.request, suggestedSlotIds)

  if (follow.needsModelInterview) {
    try {
      const modelQs = await callA({
        provider: args.provider,
        apiKey: args.apiKey,
        model: clarifyModel,
        request: args.request,
        chat: args.chat,
        signal: args.signal,
        confirmed,
        intent,
        packId: pack?.id ?? null,
        allowedSlotIds,
        suggestedSlotIds,
      })
      const merged = mergeCallAQuestions([], modelQs, allowedSlotIds)
      if (merged.length) {
        questions = merged.map(toInterview)
        source = 'model'
      } else {
        questions = metaFallback()
        source = 'fallback'
      }
    } catch (error) {
      if (args.signal?.aborted) throw error
      questions = metaFallback()
      source = 'fallback'
    }
  } else {
    questions = metaFallback()
    source = 'fallback'
  }

  if (!questions.length) questions = metaFallback()

  return {
    status: 'NOT_CLEAR',
    progress: progress(confirmed.length, questions.length, false),
    questions,
    confirmed,
    suggested: [],
    unknown: questions.map((q) => ({
      id: q.id,
      label: q.label || q.text,
      impact: 'changes_outcome_significantly',
    })),
    reasonSummary: userFacingSummary(planLocale(args.request), 'follow'),
    source,
    meta: { intent, pack: pack?.id ?? null },
  }
}

function planLocale(request: string): 'vi' | 'en' {
  return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(request) ? 'vi' : 'en'
}

export async function compileVerifiedAnswer(args: {
  provider: ProviderId
  apiKey: string
  model: string
  request: string
  confirmed: Fact[]
  /** Last-resort generate with original goal; still must not invent requirements. */
  mode?: 'verified' | 'passthrough'
  chat: ChatFn
  signal?: AbortSignal
}): Promise<VerifiedResult> {
  const mode = args.mode ?? 'verified'
  const confirmed = sanitizeConfirmedFacts(args.confirmed)
  let content: string
  try {
    content = await args.chat({
      provider: args.provider,
      apiKey: args.apiKey,
      model: args.model,
      temperature: 0.2,
      signal: args.signal,
      messages: [
        { role: 'system', content: mode === 'passthrough' ? PASSTHROUGH_SYSTEM : ANSWER_SYSTEM },
        {
          role: 'user',
          content: JSON.stringify({
            mode,
            originalRequest: args.request,
            userConfirmedFacts: confirmed,
          }, null, 2),
        },
      ],
    })
  } catch (err) {
    throw friendlyEngineError(err)
  }

  let raw: Partial<VerifiedResult> & { adequacy?: string }
  try {
    raw = extractJson(content) as Partial<VerifiedResult> & { adequacy?: string }
  } catch (err) {
    throw friendlyEngineError(err)
  }
  const answerRaw = String(raw.answer || '').trim()
  if (!answerRaw) throw friendlyEngineError(new Error('Model returned empty answer'))

  const locale = planLocale(args.request)
  const thin = looksLikeThinRefusal(answerRaw)
  const answer = thin
    ? buildHowToFrameworkFallback(args.request, confirmed, locale)
    : answerRaw

  const openSlots = nextClarifySlots(
    args.request,
    confirmed.map((f) => ({ id: f.id, value: f.value })),
  )
  const modelSaysNeedsMore = raw.adequacy === 'needs_more' || thin
  const suggestMore = modelSaysNeedsMore || openSlots.length >= 2
  const followUpQuestions = suggestMore
    ? buildFollowUpQuestions(
      args.request,
      confirmed.map((f) => ({ id: f.id, value: f.value })),
      locale,
    ).map(toInterview)
    : undefined

  const unresolvedLines: string[] = []
  if (followUpQuestions?.length) {
    for (const q of followUpQuestions) unresolvedLines.push(q.text)
  } else if (thin) {
    unresolvedLines.push(
      locale === 'vi'
        ? 'Định nghĩa / ngữ cảnh cụ thể của yêu cầu gốc vẫn còn mở.'
        : 'Precise definition / context of the original request is still open.',
    )
  }
  if (confirmed.length < 2) {
    unresolvedLines.push(
      locale === 'vi'
        ? 'Brief còn ít fact đã xác nhận — bổ sung trước khi khẳng định chi tiết nhạy cảm.'
        : 'Few confirmed facts — clarify before asserting sensitive details.',
    )
  }

  // Always compile portable brief locally — never trust model to rewrite OBJECTIVE.
  const structured = buildStructuredFallback(
    args.request,
    confirmed,
    locale,
    mode,
    unresolvedLines,
  )
  const portable = buildPortablePrompt(structured, locale)

  const intent = detectIntent(args.request)
  const pack = detectDomainPack(args.request)
  const portableDocument = buildPortablePromptDocument({
    mode,
    locale,
    originalRequest: args.request,
    portableText: portable,
    confirmed,
    unresolvedItems: unresolvedLines.length ? unresolvedLines : undefined,
    passthroughReason: mode === 'passthrough' ? 'user_explicit_proceed' : undefined,
    intent,
    pack: pack?.id ?? null,
  })

  return {
    answer,
    mode,
    needsMoreInterview: Boolean(suggestMore && followUpQuestions?.length),
    followUpQuestions,
    reasonSummary: suggestMore
      ? (locale === 'vi'
        ? 'Đã có câu trả lời. Bạn có thể bổ sung thêm chi tiết để làm cụ thể hơn.'
        : 'Answer ready. You can add more details to make it more specific.')
      : undefined,
    structuredRequest: structured,
    verifiedPrompt: portable,
    portableDocument,
  }
}
