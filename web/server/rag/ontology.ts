/**
 * Unassume Ontology — Phase 1
 * Universal slots + intent families. Domain packs only specialize wording/options.
 */

export type Locale = 'vi' | 'en'

export type IntentFamily =
  | 'build'
  | 'analyze'
  | 'transform'
  | 'compare'
  | 'automate'
  | 'write'
  | 'decide'
  | 'research'

export type SlotId =
  | 'objective'
  | 'actor'
  | 'artifact'
  | 'source'
  | 'destination'
  | 'platform'
  | 'auth'
  | 'database'
  | 'scope'
  | 'schedule'
  | 'constraints'
  | 'success'
  | 'evidence'
  | 'risk'
  | 'output'
  | 'audience'
  | 'existing'

export type Priority = 'blocking' | 'important' | 'optional'

export type SlotDef = {
  id: SlotId
  /** Outcome impact if missing */
  impact: 'changes_outcome_significantly' | 'nice_to_have'
  defaultPriority: Priority
}

export type LocalizedText = { vi: string; en: string }

export type QuestionTemplate = {
  slot: SlotId
  label: LocalizedText
  ask: LocalizedText
  options: { vi: string[]; en: string[] }
  priority?: Priority
  /** Only ask if these slots already answered with matching regex (on value) */
  when?: { slot: SlotId; match: RegExp }[]
  /** Skip if request already contains this signal */
  skipIfRequestMatches?: RegExp
}

export type FollowUpEdge = {
  fromSlot: SlotId
  whenValueMatches: RegExp
  askSlot: SlotId
}

export type DomainPackId = 'coding' | 'data' | 'business_ops' | 'research'

export type DomainPack = {
  id: DomainPackId
  label: LocalizedText
  /** Match request → pack score */
  detect: RegExp
  intents: IntentFamily[]
  /** Blocking slots that must be filled (or deferred) for CLEAR in this pack */
  requiredSlots: SlotId[]
  questions: QuestionTemplate[]
  followUps: FollowUpEdge[]
}

export type IntentDef = {
  id: IntentFamily
  label: LocalizedText
  detect: RegExp
  /** Core slots usually needed for this intent */
  coreSlots: SlotId[]
}

/** Phase 1 — universal ontology slots */
export const ONTOLOGY_SLOTS: SlotDef[] = [
  { id: 'objective', impact: 'changes_outcome_significantly', defaultPriority: 'blocking' },
  { id: 'actor', impact: 'nice_to_have', defaultPriority: 'optional' },
  { id: 'artifact', impact: 'changes_outcome_significantly', defaultPriority: 'blocking' },
  { id: 'source', impact: 'changes_outcome_significantly', defaultPriority: 'blocking' },
  { id: 'destination', impact: 'changes_outcome_significantly', defaultPriority: 'important' },
  { id: 'platform', impact: 'changes_outcome_significantly', defaultPriority: 'blocking' },
  { id: 'auth', impact: 'changes_outcome_significantly', defaultPriority: 'important' },
  { id: 'database', impact: 'changes_outcome_significantly', defaultPriority: 'important' },
  { id: 'scope', impact: 'changes_outcome_significantly', defaultPriority: 'blocking' },
  { id: 'schedule', impact: 'nice_to_have', defaultPriority: 'optional' },
  { id: 'constraints', impact: 'changes_outcome_significantly', defaultPriority: 'important' },
  { id: 'success', impact: 'changes_outcome_significantly', defaultPriority: 'important' },
  { id: 'evidence', impact: 'changes_outcome_significantly', defaultPriority: 'blocking' },
  { id: 'risk', impact: 'nice_to_have', defaultPriority: 'optional' },
  { id: 'output', impact: 'changes_outcome_significantly', defaultPriority: 'blocking' },
  { id: 'audience', impact: 'nice_to_have', defaultPriority: 'optional' },
  { id: 'existing', impact: 'changes_outcome_significantly', defaultPriority: 'important' },
]

/** Phase 1 — 8 intent families */
export const INTENT_FAMILIES: IntentDef[] = [
  {
    id: 'build',
    label: { vi: 'Xây dựng', en: 'Build' },
    detect: /tạo|xây|build|create|implement|develop|làm app|hệ thống|website|ứng dụng|phần mềm/i,
    coreSlots: ['objective', 'platform', 'output', 'constraints'],
  },
  {
    id: 'analyze',
    label: { vi: 'Phân tích', en: 'Analyze' },
    detect: /phân tích|analyze|analyse|thống kê|insight|đánh giá|report|báo cáo/i,
    coreSlots: ['objective', 'evidence', 'output', 'success'],
  },
  {
    id: 'transform',
    label: { vi: 'Chuyển đổi', en: 'Transform' },
    detect: /chuyển|convert|transform|chuẩn hóa|parse|import|export|migrate|map cột|làm sạch/i,
    coreSlots: ['source', 'destination', 'scope', 'output'],
  },
  {
    id: 'compare',
    label: { vi: 'So khớp', en: 'Compare' },
    detect: /so sánh|so khớp|đối chiếu|đối soát|compare|match|reconcile|verify|khớp/i,
    coreSlots: ['source', 'evidence', 'success', 'output'],
  },
  {
    id: 'automate',
    label: { vi: 'Tự động hóa', en: 'Automate' },
    detect: /tự động|automation|workflow|schedule|mỗi ngày|khi có|rpa|pipeline/i,
    coreSlots: ['source', 'destination', 'schedule', 'scope'],
  },
  {
    id: 'write',
    label: { vi: 'Viết nội dung', en: 'Write' },
    detect: /viết|soạn|draft|copy|email|proposal|đề xuất|blog|nội dung|document|hướng dẫn|how to|how do|làm sao|như nào|thế nào|cách (làm|viết|tạo)|viral|marketing|lan tỏa|tăng trưởng/i,
    coreSlots: ['objective', 'audience', 'output', 'constraints'],
  },
  {
    id: 'decide',
    label: { vi: 'Ra quyết định', en: 'Decide' },
    detect: /nên chọn|quyết định|recommend|đánh đổi|trade-?off|ưu nhược|which should/i,
    coreSlots: ['objective', 'constraints', 'success', 'risk'],
  },
  {
    id: 'research',
    label: { vi: 'Nghiên cứu', en: 'Research' },
    detect: /nghiên cứu|research|tìm hiểu|survey|benchmark|tổng quan|overview/i,
    coreSlots: ['objective', 'scope', 'output', 'audience'],
  },
]

export function detectLocale(text: string): Locale {
  return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(text)
    ? 'vi'
    : 'en'
}

export function pickLocale(text: LocalizedText, locale: Locale): string {
  return text[locale]
}

export function detectIntent(request: string): IntentFamily {
  let best: IntentFamily = 'build'
  let score = 0
  for (const intent of INTENT_FAMILIES) {
    const hits = request.match(intent.detect)
    const n = hits ? 1 + (hits.length > 0 ? 1 : 0) : 0
    // Prefer longer/more specific later by simple test
    if (intent.detect.test(request) && n >= score) {
      // weight compare/automate slightly when matched
      const bonus = intent.id === 'compare' || intent.id === 'automate' ? 0.5 : 0
      if (1 + bonus >= score) {
        score = 1 + bonus
        best = intent.id
      }
    }
  }
  // If nothing matched strongly, soft default
  if (score === 0) {
    if (/phân tích|analyze|excel|csv|data/i.test(request)) return 'analyze'
    if (/viết|draft|email|blog|hướng dẫn|how to|làm sao|như nào|thế nào|cách (làm|viết)/i.test(request)) {
      return 'write'
    }
    return 'research'
  }
  return best
}

/** How-to / guide / “làm X như nào” — not market research. */
export function looksLikeHowTo(request: string): boolean {
  return /hướng dẫn|how (to|do)\b|làm sao|như nào|thế nào|cách (làm|viết|tạo|dùng)|step[- ]by[- ]step|hướng dẫn làm/i.test(request)
}

/**
 * Everyday knowledge / life / conceptual Q&A — answer directly, do not interview.
 * Excludes real build/automate/system-design briefs.
 */
export function looksLikeOrdinaryKnowledge(request: string): boolean {
  const t = request.trim()
  if (!t) return false

  // Real product/system work → clarify
  if (
    /xây (một |dựng )?(tool|app|hệ thống|website|agent)|build (me )?(a |an )?(tool|app|system|website|agent)|kiến trúc cơ bản|pdf hàng loạt|migrate|microservices|multi-tenant/i.test(t)
  ) {
    return false
  }

  // Definitions / contrasts / “what is”
  if (/(là gì|nghĩa là|khác gì|khác nhau\?|khác nhau ở|khác \w+ ở điểm|khác .+ như thế nào|what is|what's|difference between|định nghĩa)/i.test(t)) {
    return true
  }

  // Why / causal explainers
  if (/(^|[?.!\s])(tại sao|vì sao|why)\b/i.test(t) || /^(tại sao|vì sao|why)\b/i.test(t)) return true

  // Should I / is it normal
  if (/có nên|nên không|should i\b|có bình thường không|có hại .+ không/i.test(t)) return true

  // Explain for non-experts / simple calc
  if (/giải thích|như cho người không|explain .{0,20}(like|for)/i.test(t)) return true
  if (/lãi suất|nhận được bao nhiêu|cuối năm nhận/i.test(t)) return true

  // Concept explainers in tech/finance even if keywords overlap packs (API, RAG, …)
  if (
    /\b(api|rag|llm|ocr|docker|ebitda|chatbot|brd)\b/i.test(t)
    && /(là gì|khác gì|khác nhau\?|tại sao|khi nào|dùng để|phù hợp)/i.test(t)
  ) {
    return true
  }

  // Life / home / health how-tos — direct tips, not Unassume meta interview
  if (
    /(làm sao|làm thế nào|có cách nào|nên làm gì|nên sắp xếp)/i.test(t)
    && /(quần áo|khô miệng|bụi|phòng|cà phê|chìa khóa|ngủ|đau cổ|vai|uống nước|đi bộ|du lịch|đà nẵng|laptop|pin|điện thoại|mùi|lò vi sóng|phơi|thư giãn|thói quen|căng thẳng|tập trung)/i.test(t)
  ) {
    return true
  }

  // Soft workplace advice (the answer is the framework) — not “scope/audience” interview
  if (
    /(nên hỏi những gì|viết email nhắc|cải thiện thế nào|báo thế nào|bắt đầu từ đâu|cần có những|những khoản chi phí|phân biệt .{0,40}đầu tư|giảm chi phí|theo dõi nhiều công việc|họp kéo dài|đồng nghiệp nhập sai|báo cáo tốt|current process vào brd|dòng tiền khác|doanh thu tăng|tiền mặt lại ít|bán online và bán tại)/i.test(t)
  ) {
    return true
  }

  // General advice / comparison / “when should I” without building a system
  if (
    /(phù hợp với|có lợi ích gì|quan trọng không|khi nào nên|làm sao (phát hiện|nhận biết|kiểm tra)|phân vân|nên so sánh|hai phương án|dùng được lâu hơn)/i.test(t)
  ) {
    return true
  }

  return false
}
