import type { DomainPack, DomainPackId } from '../ontology.ts'
import { businessOpsPack } from './business-ops.ts'
import { codingPack } from './coding.ts'
import { dataPack } from './data.ts'
import { researchPack } from './research.ts'

export { businessOpsPack, codingPack, dataPack, researchPack }

/** Order: more specific packs first for density ties. */
export const DOMAIN_PACKS: DomainPack[] = [codingPack, dataPack, businessOpsPack, researchPack]

export function getPack(id: DomainPackId): DomainPack | undefined {
  return DOMAIN_PACKS.find((p) => p.id === id)
}

/** Highest keyword-hit density wins among matches. */
export function detectDomainPack(request: string): DomainPack | null {
  const matched = DOMAIN_PACKS.filter((p) => p.detect.test(request))
  if (!matched.length) return null
  if (matched.length === 1) return matched[0]

  let densest: DomainPack | null = null
  let dens = -1
  for (const pack of matched) {
    const words = pack.detect.source.split('|').map((w) => w.replace(/[\\^$*+?()[\]{}]/g, ''))
    let hits = 0
    for (const w of words) {
      if (w.length >= 3 && new RegExp(w, 'i').test(request)) hits += 1
    }
    const bias = pack.id === 'research' && /thị trường|giá|outlook|forecast|vàng|macro|viral|marketing|tăng trưởng/i.test(request) ? 2 : 0
    const codingBias = pack.id === 'coding'
      && /\b(build|app|api|hệ thống|ứng dụng|refactor|migrate|sso|ci\/?cd)\b/i.test(request)
      && !/\b(excel|csv|postgres|portfolio|returns?|invoice|pdf|ocr|clean|dedup|report|email|báo cáo|chatbot|agent|đồng bộ|warehouse|audit|đơn hàng|doanh thu)\b/i.test(request)
      ? 2
      : 0
    const dataBias = pack.id === 'data'
      && /\b(excel|csv|postgres|postgresql|portfolio|returns?|invoice|pdf|ocr|clean|dedup|import|report|database|báo cáo|doanh thu|warehouse|đồng bộ|nguồn)\b/i.test(request)
      ? 3
      : 0
    const opsBias = pack.id === 'business_ops'
      && /\b(duyệt|email|chatbot|đơn hàng|quy trình|văn phòng|chăm sóc|phê duyệt|thông báo)\b/i.test(request)
      ? 2
      : 0
    const score = hits + bias + codingBias + dataBias + opsBias
    if (score > dens) {
      dens = score
      densest = pack
    }
  }
  return densest ?? matched[0]
}
