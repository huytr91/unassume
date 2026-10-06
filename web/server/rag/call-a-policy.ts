import type { Locale } from './ontology.ts'
import type { PlannedQuestion } from './planner.ts'

/** Slots Call A may ever emit — meta about the USER request only. */
export const CALL_A_ALLOWED_SLOTS = new Set([
  'objective',
  'scope',
  'output',
  'constraints',
  'audience',
  'evidence',
  'source',
  'success',
  'actor',
  'platform',
  'auth',
  'database',
  'destination',
  'schedule',
  'risk',
  'existing',
  'artifact',
])

/**
 * Brief / meta cues — never treat as subject-matter quiz
 * (e.g. "What is the main objective?" must stay).
 */
const BRIEF_META_CUE =
  /\b(objective|scope|output|format|audience|constraint|period|time window|sources?|channel|done when|who is this for|main objective|output format|time window or scope)\b|đầu ra|phạm vi|mục tiêu|đối tượng|ràng buộc|giai đoạn|kỳ nào|nguồn nào|ai sẽ dùng|thế nào là kết quả|ưu tiên kênh/i

/**
 * Heuristic: question quizzes the user on domain knowledge / causes / facts
 * instead of clarifying the brief.
 * Avoid bare `what is` / `who is the main` — those match meta templates.
 */
const SUBJECT_MATTER_QUIZ =
  /nguyên nhân|nguyên do|lý do chính|ai là|nhóm đối tượng|yếu tố bên ngoài|đáp án|đúng nhất|gây ra|ảnh hưởng bởi|what causes|what (is|are) the (main|primary|root) (cause|reason|factor|driver)|which of the following|who (is|are) (the )?(main|primary) (cause|factor|group|people|buyers|sellers)|root cause|đúng hay sai|trắc nghiệm|giải thích (tại sao|vì sao)|hãy chọn|chọn đáp án|true or false|multiple choice|câu hỏi kiểm tra|quiz\b|kiến thức về/i

const SUBJECT_OPTIONS =
  /giảm nhu cầu|tăng cung|lãi suất|fed\b|địa chính trị|người mua vàng|người bán vàng|toàn cầu|kinh tế vĩ mô|đúng cả|cả a và b|tất cả các đáp án/i

export function looksLikeSubjectMatterQuiz(text: string, options: string[] = []): boolean {
  if (BRIEF_META_CUE.test(text)) return false
  if (SUBJECT_MATTER_QUIZ.test(text)) return true
  const joined = options.join(' | ')
  // Many factual-looking options without brief cues → likely quiz
  if (options.length >= 3 && SUBJECT_OPTIONS.test(joined) && !BRIEF_META_CUE.test(text)) {
    return true
  }
  return false
}

export function isAllowedCallASlot(id: string): boolean {
  return CALL_A_ALLOWED_SLOTS.has(id)
}

/** Keep only allowlisted meta questions; drop domain quizzes. */
export function filterCallAQuestions(
  questions: PlannedQuestion[],
  allowedSlotIds: string[],
): PlannedQuestion[] {
  const allow = new Set(allowedSlotIds.length ? allowedSlotIds : [...CALL_A_ALLOWED_SLOTS])
  return questions.filter((q) => {
    if (!isAllowedCallASlot(q.id)) return false
    if (!allow.has(q.id)) return false
    if (looksLikeSubjectMatterQuiz(q.text, q.options)) return false
    if (looksLikeSubjectMatterQuiz(q.label, q.options)) return false
    return true
  })
}

export function isGrowthBrief(request: string): boolean {
  return /viral|marketing|seo|go.?to.?market|lan tỏa|thu hút|engagement|chiến lược (nội dung|truyền thông)|growth|brand|thương hiệu|mạng xã hội|referral/i.test(
    request,
  )
}

export function isSoftwareBrief(request: string): boolean {
  return /\b(app|api|backend|frontend|hệ thống|ứng dụng|crm|database|auth|login|agent|saas|web app|mobile)\b/i.test(
    request,
  )
}

export function isTabularDataBrief(request: string): boolean {
  return /\b(excel|xlsx|csv|sheet|bảng|postgres|postgresql|sql|dashboard|pivot)\b/i.test(request)
}

const GROWTH_OPTIONS =
  /mạng xã hội|nội dung\s*\/\s*seo|cộng đồng|referral|đa kênh|social|content\s*\/\s*seo|multi-channel|go.?to.?market/i
const PRODUCT_BRAND_OPTIONS =
  /app\s*\/\s*sản phẩm|thương hiệu\s*\/\s*nội dung|app\s*\/\s*digital product|brand\s*\/\s*content|sự kiện\s*\/\s*chiến dịch/i
const EXCEL_OPTIONS = /file excel|excel\s*\/\s*csv|\.xlsx|một bảng\s*\/\s*sheet/i
const DB_STACK_OPTIONS = /postgresql|mysql|mongodb|sql server|sqlite/i
const AUTH_STACK_OPTIONS = /email\s*\+\s*mật khẩu|oauth\s*\/\s*sso|email\s*\+\s*password/i

/**
 * Drop questions whose options/text clearly belong to another problem class
 * than the user's request (pack misroute / weak model echo).
 */
export function filterOutOfScopeQuestions(
  request: string,
  questions: PlannedQuestion[],
): PlannedQuestion[] {
  const growth = isGrowthBrief(request)
  const software = isSoftwareBrief(request)
  const tabular = isTabularDataBrief(request)
  const pdfish = /\bpdf\b|ocr/i.test(request) && !tabular

  return questions.filter((q) => {
    const blob = `${q.label} ${q.text} ${q.options.join(' ')}`
    if (!growth && (q.id === 'artifact' || GROWTH_OPTIONS.test(blob) || PRODUCT_BRAND_OPTIONS.test(blob))) {
      return false
    }
    if (pdfish && (q.id === 'evidence' || EXCEL_OPTIONS.test(blob)) && !/pdf|ocr/i.test(blob)) {
      return false
    }
    if (!software && (q.id === 'database' || q.id === 'auth' || q.id === 'platform') && DB_STACK_OPTIONS.test(blob)) {
      return false
    }
    if (!software && q.id === 'auth' && AUTH_STACK_OPTIONS.test(blob)) {
      return false
    }
    if (!software && q.id === 'platform' && /\b(web|ios|android|desktop)\b/i.test(blob) && !/đầu ra|output/i.test(q.text)) {
      return false
    }
    return true
  })
}

/**
 * Model-owns merge: if Call A returns any allowed questions, use ONLY those (no seed pad).
 * Seed is last-resort when the model produced nothing usable.
 */
export function mergeCallAQuestions(
  seed: PlannedQuestion[],
  model: PlannedQuestion[],
  allowedSlotIds: string[],
): PlannedQuestion[] {
  const allow = new Set(allowedSlotIds.length ? allowedSlotIds : [...CALL_A_ALLOWED_SLOTS])
  const filtered = filterCallAQuestions(model, [...allow])
    .filter((q) => allow.has(q.id))
    .slice(0, 4)
    .map((q) => ({ ...q, reason: 'Call A (model)' }))
  if (filtered.length) return filtered

  const byId = new Map<string, PlannedQuestion>()
  for (const q of seed) {
    if (byId.size >= 4) break
    if (!allow.has(q.id)) continue
    byId.set(q.id, q)
  }
  return [...byId.values()].slice(0, 4)
}

export const CALL_A_SYSTEM = `You are Unassume Call A — a BRIEF clarifier, not a tutor and not a domain expert quiz.

Mission: YOU own the interview. Read the USER'S REQUEST and ask only what is still MISSING for THIS request.
Local seedQuestions / packHint are optional noise — IGNORE any seed that does not fit the request
(e.g. never ask social/SEO/channel, or "app vs brand", unless the user clearly asked about marketing/growth/viral).

HARD RULES:
1. NEVER ask subject-matter / knowledge questions about the topic (causes, who is affected, which factor, quiz options about the domain).
2. NEVER ask the user to answer the content of their own request (e.g. "What causes gold prices to fall?").
3. ONLY ask meta questions about how they want the work done (platform, auth, output form, scope, constraints, audience, evidence source, success criteria, etc.).
4. Each question id MUST be one of the allowedSlotIds provided in the user JSON.
5. 1–4 questions max. Prefer 2–3 highly relevant questions over padding with generic ones.
6. Short option hints that fit THIS request. UI always has "Other".
7. Match the user's language (Vietnamese or English).
8. Prefer slots that change the deliverable; skip slots already answered in alreadyConfirmed.
9. Do NOT invent growth/channel questions for research/analysis that is not about go-to-market.
10. Return ONE JSON object only.

GOOD (meta / brief):
- id: scope — "Phân tích cho giai đoạn / kỳ nào?"
- id: output — "Bạn muốn đầu ra dạng gì?"
- id: constraints — "Có ràng buộc nào (không dự đoán số, chỉ dùng nguồn công bố…)?"
- id: audience — "Đối tượng đọc kết quả là ai?"
- id: evidence — "Nguồn dữ liệu chính là gì?" (options must fit the request)

BAD (forbidden — subject quiz OR irrelevant pack noise):
- "Nguyên nhân chính khiến giá vàng giảm là gì?"
- "Ưu tiên kênh: Mạng xã hội / SEO" when the request is not about marketing/growth
- "App / thương hiệu / chủ đề nghiên cứu" when the subject is already clear in the request
- Any multiple-choice that answers the user's topic instead of clarifying the brief.

JSON shape:
{
  "questions": [{
    "id": string,
    "label": string,
    "text": string,
    "options": string[],
    "priority": "blocking" | "important" | "optional"
  }]
}`

/** Deterministic meta templates when model is unavailable or filtered empty. */
export function metaQuestionsForSlots(slots: string[], locale: Locale): PlannedQuestion[] {
  const catalog: Record<string, PlannedQuestion> = locale === 'vi'
    ? {
        scope: {
          id: 'scope',
          label: 'Phạm vi / kỳ',
          text: 'Phạm vi hoặc giai đoạn cần làm rõ là gì?',
          options: ['Ngắn hạn (ngày/tuần)', 'Trung hạn (tháng/quý)', 'Dài hạn', 'Chưa quyết định'],
          priority: 'blocking',
          reason: 'Ontology meta',
        },
        output: {
          id: 'output',
          label: 'Đầu ra',
          text: 'Bạn muốn đầu ra dạng gì?',
          options: ['Tóm tắt ngắn', 'Phân tích có khung lập luận', 'Checklist / gạch đầu dòng', 'Bài viết dài', 'Chưa quyết định'],
          priority: 'blocking',
          reason: 'Ontology meta',
        },
        constraints: {
          id: 'constraints',
          label: 'Ràng buộc',
          text: 'Có ràng buộc nào cho câu trả lời không?',
          options: ['Không dự đoán số cụ thể', 'Chỉ dựa nguồn công bố', 'Không ràng buộc đặc biệt', 'Chưa quyết định'],
          priority: 'important',
          reason: 'Ontology meta',
        },
        audience: {
          id: 'audience',
          label: 'Đối tượng',
          text: 'Ai sẽ dùng kết quả này?',
          options: ['Cá nhân', 'Đội nội bộ', 'Khách hàng / công chúng', 'Chưa quyết định'],
          priority: 'important',
          reason: 'Ontology meta',
        },
        objective: {
          id: 'objective',
          label: 'Mục tiêu',
          text: 'Mục tiêu chính của yêu cầu này là gì?',
          options: ['Hiểu tình hình', 'Ra quyết định', 'Viết / trình bày', 'Chưa quyết định'],
          priority: 'blocking',
          reason: 'Ontology meta',
        },
        evidence: {
          id: 'evidence',
          label: 'Nguồn',
          text: 'Được phép dựa trên nguồn nào?',
          options: ['Kiến thức chung của model', 'Tôi sẽ cung cấp nguồn', 'Chỉ nguồn tôi nêu', 'Chưa quyết định'],
          priority: 'important',
          reason: 'Ontology meta',
        },
        artifact: {
          id: 'artifact',
          label: 'Kênh / hình thức',
          text: 'Ưu tiên kênh hoặc hình thức nào?',
          options: ['Mạng xã hội', 'Nội dung / SEO', 'Cộng đồng', 'Đa kênh', 'Chưa quyết định'],
          priority: 'important',
          reason: 'Ontology meta',
        },
        success: {
          id: 'success',
          label: 'Tiêu chí xong',
          text: 'Thế nào là kết quả đạt?',
          options: ['Đủ để quyết định', 'Đầy đủ chi tiết', 'Ngắn gọn là được', 'Chưa quyết định'],
          priority: 'optional',
          reason: 'Ontology meta',
        },
      }
    : {
        scope: {
          id: 'scope',
          label: 'Scope / period',
          text: 'What time window or scope should this cover?',
          options: ['Short-term (days/weeks)', 'Medium-term (months/quarter)', 'Long-term', 'Not decided'],
          priority: 'blocking',
          reason: 'Ontology meta',
        },
        output: {
          id: 'output',
          label: 'Output',
          text: 'What output format do you want?',
          options: ['Short summary', 'Structured analysis', 'Checklist / bullets', 'Long-form write-up', 'Not decided'],
          priority: 'blocking',
          reason: 'Ontology meta',
        },
        constraints: {
          id: 'constraints',
          label: 'Constraints',
          text: 'Any constraints on the answer?',
          options: ['No numeric forecasts', 'Public sources only', 'No special constraints', 'Not decided'],
          priority: 'important',
          reason: 'Ontology meta',
        },
        audience: {
          id: 'audience',
          label: 'Audience',
          text: 'Who is this for?',
          options: ['Personal use', 'Internal team', 'Customers / public', 'Not decided'],
          priority: 'important',
          reason: 'Ontology meta',
        },
        objective: {
          id: 'objective',
          label: 'Objective',
          text: 'What is the main objective?',
          options: ['Understand the situation', 'Make a decision', 'Write / present', 'Not decided'],
          priority: 'blocking',
          reason: 'Ontology meta',
        },
        evidence: {
          id: 'evidence',
          label: 'Sources',
          text: 'Which sources may be used?',
          options: ['Model general knowledge', 'I will provide sources', 'Only sources I name', 'Not decided'],
          priority: 'important',
          reason: 'Ontology meta',
        },
        artifact: {
          id: 'artifact',
          label: 'Channel / format',
          text: 'Which channel or format should we prioritize?',
          options: ['Social', 'Content / SEO', 'Community', 'Multi-channel', 'Not decided'],
          priority: 'important',
          reason: 'Ontology meta',
        },
        success: {
          id: 'success',
          label: 'Done when',
          text: 'What counts as good enough?',
          options: ['Enough to decide', 'Full detail', 'Brief is fine', 'Not decided'],
          priority: 'optional',
          reason: 'Ontology meta',
        },
      }

  const out: PlannedQuestion[] = []
  for (const slot of slots) {
    const q = catalog[slot]
    if (q) out.push(q)
    if (out.length >= 4) break
  }
  return out
}
