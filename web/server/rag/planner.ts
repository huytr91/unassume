import { tClearReason, scoreClear, blockingSlotsFor } from './clear-scorer.ts'
import { metaQuestionsForSlots } from './call-a-policy.ts'
import {
  detectIntent,
  detectLocale,
  looksLikeHowTo,
  looksLikeOrdinaryKnowledge,
  pickLocale,
  type IntentFamily,
  type Locale,
} from './ontology.ts'
import { detectDomainPack } from './packs/index.ts'
import type { DomainPack } from './ontology.ts'

export type PlannedQuestion = {
  id: string
  label: string
  text: string
  options: string[]
  priority: 'blocking' | 'important' | 'optional'
  reason: string
  packId?: string
}

export type PersonalHint = {
  slot: string
  value: string
  count: number
}

export type PlanResult = {
  locale: Locale
  intent: IntentFamily
  pack: DomainPack | null
  ordinaryQa: boolean
  /** Model-first: true for every non-ordinary brief (Call A rewrites seed). */
  needsModelInterview: boolean
  questions: PlannedQuestion[]
  source: 'rag' | 'fallback' | 'rule'
  /** Hint slots for Call A allowlist / CLEAR — not a hard gate. */
  missingSlots: string[]
}

function injectPersonalOptions(q: PlannedQuestion, hints: PersonalHint[]): PlannedQuestion {
  const hit = hints
    .filter((h) => h.slot === q.id && h.count >= 3)
    .sort((a, b) => b.count - a.count)[0]
  if (!hit) return q
  const tag = `★ ${hit.value}`
  if (q.options.some((o) => o.includes(hit.value))) {
    return {
      ...q,
      options: [tag, ...q.options.filter((o) => !o.includes(hit.value))],
      reason: `${q.reason} + personal RAG`,
    }
  }
  return {
    ...q,
    options: [tag, ...q.options],
    reason: `${q.reason} + personal RAG`,
  }
}

/** Intent-family default meta slots when no pack matches. */
function intentMetaSlots(intent: IntentFamily): string[] {
  switch (intent) {
    case 'research':
    case 'analyze':
    case 'decide':
      return ['scope', 'output', 'constraints', 'audience']
    case 'write':
      return ['objective', 'audience', 'output', 'constraints']
    case 'compare':
    case 'transform':
      return ['source', 'scope', 'output', 'success']
    case 'automate':
      return ['source', 'schedule', 'scope', 'output']
    case 'build':
    default:
      return ['objective', 'output', 'constraints', 'platform']
  }
}

/** Questions for “làm X như nào / how to …” — clarify topic meaning + deliverable, never social channels. */
function howToQuestions(request: string, locale: Locale): PlannedQuestion[] {
  const topic = request
    .replace(/^(làm sao để|làm sao|cách|hướng dẫn|how to|how do i|how do you)\s+/i, '')
    .replace(/\s*(như nào|thế nào|được không)\s*[?.!]?\s*$/i, '')
    .trim()
    .slice(0, 80)
  const topicHint = topic || (locale === 'vi' ? 'chủ đề này' : 'this topic')

  if (locale === 'vi') {
    return [
      {
        id: 'objective',
        label: 'Chủ đề / mục tiêu',
        text: `Trong ngữ cảnh của bạn, “${topicHint}” nghĩa là gì / bạn cần kết quả gì?`,
        options: [
          'Hướng dẫn từng bước (how-to)',
          'Mẫu / template để điền',
          'Checklist ngắn',
          'Giải thích khái niệm',
          'Chưa quyết định — mô tả ở Phương án khác',
        ],
        priority: 'blocking',
        reason: 'How-to objective',
      },
      {
        id: 'audience',
        label: 'Người dùng',
        text: 'Ai sẽ dùng kết quả này?',
        options: ['Chính tôi', 'Đội nội bộ / HR / vận hành', 'Khách hàng / bên ngoài', 'Chưa quyết định'],
        priority: 'blocking',
        reason: 'How-to audience',
      },
      {
        id: 'output',
        label: 'Đầu ra',
        text: 'Bạn muốn đầu ra dạng gì?',
        options: ['Các bước có số', 'Mẫu có sẵn chỗ trống', 'Checklist', 'Bài giải thích ngắn', 'Chưa quyết định'],
        priority: 'blocking',
        reason: 'How-to output',
      },
      {
        id: 'constraints',
        label: 'Ràng buộc',
        text: 'Có ràng buộc nào không?',
        options: ['Ngắn gọn, thực dụng', 'Theo quy trình công ty (tôi sẽ bổ sung)', 'Không ràng buộc đặc biệt', 'Chưa quyết định'],
        priority: 'important',
        reason: 'How-to constraints',
      },
    ]
  }

  return [
    {
      id: 'objective',
      label: 'Topic / goal',
      text: `In your context, what does “${topicHint}” mean / what do you need?`,
      options: [
        'Step-by-step how-to',
        'Fillable template',
        'Short checklist',
        'Concept explanation',
        'Not decided — describe in Other',
      ],
      priority: 'blocking',
      reason: 'How-to objective',
    },
    {
      id: 'audience',
      label: 'Audience',
      text: 'Who is this for?',
      options: ['Just me', 'Internal team / HR / ops', 'External / customers', 'Not decided'],
      priority: 'blocking',
      reason: 'How-to audience',
    },
    {
      id: 'output',
      label: 'Output',
      text: 'What output format do you want?',
      options: ['Numbered steps', 'Fillable template', 'Checklist', 'Short explanation', 'Not decided'],
      priority: 'blocking',
      reason: 'How-to output',
    },
    {
      id: 'constraints',
      label: 'Constraints',
      text: 'Any constraints?',
      options: ['Short and practical', 'Must follow company process (I will add)', 'No special constraints', 'Not decided'],
      priority: 'important',
      reason: 'How-to constraints',
    },
  ]
}

/**
 * Local seed planner (model-first runtime).
 * Pack / ontology emit seed questions + schema; Call A rewrites when !ordinaryQa.
 */
export function planInterview(request: string, personalHints: PersonalHint[] = []): PlanResult {
  const locale = detectLocale(request)
  const trimmed = request.trim()
  const intent = detectIntent(request)
  const pack = detectDomainPack(request)

  // Everyday / conceptual Q&A first — never force research/coding interview
  if (looksLikeOrdinaryKnowledge(trimmed)) {
    return {
      locale,
      intent: 'research',
      pack: null,
      ordinaryQa: true,
      needsModelInterview: false,
      questions: [],
      source: 'rule',
      missingSlots: [],
    }
  }

  // How-to / acronym guides: local seed only — Call A still runs (model-first)
  if (looksLikeHowTo(trimmed) && !pack) {
    const enriched = howToQuestions(trimmed, locale).map((q) => injectPersonalOptions(q, personalHints))
    return {
      locale,
      intent: 'write',
      pack: null,
      ordinaryQa: false,
      needsModelInterview: true,
      questions: enriched,
      source: 'rule',
      missingSlots: enriched.map((q) => q.id),
    }
  }

  const blocking = blockingSlotsFor(intent, pack)
  let questions: PlannedQuestion[] = []

  if (pack) {
    for (const template of pack.questions) {
      if (template.skipIfRequestMatches?.test(request)) continue
      questions.push({
        id: template.slot,
        label: pickLocale(template.label, locale),
        text: pickLocale(template.ask, locale),
        options: template.options[locale],
        priority: template.priority ?? 'important',
        reason: `Pack ${pack.id}`,
        packId: pack.id,
      })
      if (questions.length >= 4) break
    }
  }

  if (!questions.length) {
    questions = metaQuestionsForSlots(intentMetaSlots(intent), locale)
  }

  // Ensure blocking slots that have meta templates appear
  const have = new Set(questions.map((q) => q.id))
  const stillMissing = blocking.filter((s) => !have.has(s))
  if (stillMissing.length) {
    const extra = metaQuestionsForSlots(stillMissing, locale)
    for (const q of extra) {
      if (!have.has(q.id)) {
        questions.push(q)
        have.add(q.id)
      }
      if (questions.length >= 4) break
    }
  }

  const enriched = questions.slice(0, 4).map((q) => injectPersonalOptions(q, personalHints))
  const covered = new Set(enriched.map((q) => q.id))
  const missingSlots = blocking.filter((s) => !covered.has(s))

  // Model-first: every non-ordinary brief goes through Call A (seed is fallback only)
  return {
    locale,
    intent,
    pack,
    ordinaryQa: false,
    needsModelInterview: true,
    questions: enriched,
    source: pack ? 'rag' : 'fallback',
    missingSlots: missingSlots.length ? missingSlots : enriched.map((q) => q.id),
  }
}

export function planFollowUps(
  request: string,
  answers: { slot: string; value: string }[],
  personalHints: PersonalHint[] = [],
): PlanResult {
  const base = planInterview(request, personalHints)
  const bySlot = new Map(answers.map((a) => [a.slot, a.value]))
  const scored = scoreClear({
    intent: base.intent,
    pack: base.pack,
    answers: answers.map((a) => ({ slot: a.slot, value: a.value })),
  })

  if (scored.clear) {
    return { ...base, needsModelInterview: false, questions: [], missingSlots: [], source: 'rule' }
  }

  const extra: PlannedQuestion[] = []

  if (base.pack) {
    for (const edge of base.pack.followUps) {
      const val = bySlot.get(edge.fromSlot)
      if (!val || !edge.whenValueMatches.test(val)) continue
      if (bySlot.has(edge.askSlot)) continue
      const template = base.pack.questions.find((q) => q.slot === edge.askSlot)
      if (!template) continue
      extra.push({
        id: template.slot,
        label: pickLocale(template.label, base.locale),
        text: pickLocale(template.ask, base.locale),
        options: template.options[base.locale],
        priority: template.priority ?? 'important',
        reason: `Follow-up after ${edge.fromSlot}`,
        packId: base.pack.id,
      })
    }
  }

  for (const slot of scored.missingBlocking) {
    if (bySlot.has(slot) || extra.some((q) => q.id === slot)) continue
    if (base.pack) {
      const template = base.pack.questions.find((q) => q.slot === slot)
      if (template) {
        extra.push({
          id: template.slot,
          label: pickLocale(template.label, base.locale),
          text: pickLocale(template.ask, base.locale),
          options: template.options[base.locale],
          priority: 'blocking',
          reason: tClearReason(scored, base.locale),
          packId: base.pack.id,
        })
        continue
      }
    }
    const meta = metaQuestionsForSlots([slot], base.locale)
    extra.push(...meta.map((q) => ({ ...q, reason: tClearReason(scored, base.locale) })))
  }

  for (const slot of scored.vagueSlots) {
    if (extra.some((q) => q.id === slot)) continue
    const meta = metaQuestionsForSlots([slot], base.locale)
    if (meta[0]) {
      extra.push({
        ...meta[0],
        text: base.locale === 'vi'
          ? `${meta[0].text} (câu trước còn chung chung — hãy cụ thể hơn)`
          : `${meta[0].text} (previous answer was too vague — be specific)`,
        reason: 'Re-ask vague slot',
      })
    }
  }

  const enriched = extra.slice(0, 4).map((q) => injectPersonalOptions(q, personalHints))
  const missingSlots = scored.missingBlocking.filter((s) => !enriched.some((q) => q.id === s))

  // Model-first follow-up: Call A when still not CLEAR (local extra is seed)
  return {
    ...base,
    needsModelInterview: true,
    questions: enriched,
    missingSlots: missingSlots.length ? missingSlots : scored.missingBlocking,
    source: enriched.length ? (base.pack ? 'rag' : 'fallback') : 'fallback',
  }
}

export { scoreClear, tClearReason, blockingSlotsFor }
