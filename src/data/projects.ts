/**
 * Selected Works data. UI code never hard-codes projects.
 * Add / remove / reorder entries here (or move to JSON later).
 * `published: false` hides a project; `order` controls sorting.
 * Content below is PLACEHOLDER and will be replaced by the designer.
 */
export interface Localized { title: string; summary: string; body: string }
export interface Project {
  id: string
  order: number
  published: boolean
  category: string
  tags: string[]
  cover: string
  video?: string
  gallery: string[]
  links: { live?: string; figma?: string; github?: string }
  content: { en: Localized; ko: Localized }
}

export const PROJECTS: Project[] = [
  { id: 'sample-1', order: 1, published: true, category: 'UX/UI', tags: ['Research', 'Redesign'],
    cover: 'placeholders/p1.svg', gallery: ['placeholders/p1.svg', 'placeholders/p2.svg'], links: { figma: 'https://www.figma.com/' },
    content: {
      en: { title: 'Sample Project One', summary: 'Placeholder summary for layout.', body: 'Placeholder body. Replace with the real case study.' },
      ko: { title: '샘플 프로젝트 1', summary: '레이아웃 확인용 임시 요약입니다.', body: '임시 본문입니다. 실제 케이스 스터디로 교체됩니다.' } } },
  { id: 'sample-2', order: 2, published: true, category: 'Mobile App', tags: ['App', 'AI'],
    cover: 'placeholders/p2.svg', gallery: ['placeholders/p2.svg', 'placeholders/p3.svg'], links: { live: 'https://example.com' },
    content: {
      en: { title: 'Sample Project Two', summary: 'Placeholder summary for layout.', body: 'Placeholder body. Replace with the real case study.' },
      ko: { title: '샘플 프로젝트 2', summary: '레이아웃 확인용 임시 요약입니다.', body: '임시 본문입니다. 실제 케이스 스터디로 교체됩니다.' } } },
  { id: 'sample-3', order: 3, published: true, category: 'Web', tags: ['Web', 'Branding'],
    cover: 'placeholders/p3.svg', gallery: ['placeholders/p3.svg'], links: { github: 'https://github.com/' },
    content: {
      en: { title: 'Sample Project Three', summary: 'Placeholder summary for layout.', body: 'Placeholder body. Replace with the real case study.' },
      ko: { title: '샘플 프로젝트 3', summary: '레이아웃 확인용 임시 요약입니다.', body: '임시 본문입니다. 실제 케이스 스터디로 교체됩니다.' } } },
  { id: 'sample-4', order: 4, published: false, category: 'E-commerce', tags: ['Commerce'],
    cover: 'placeholders/p4.svg', gallery: [], links: {},
    content: {
      en: { title: 'Hidden Draft', summary: 'Unpublished — should not appear.', body: '' },
      ko: { title: '비공개 초안', summary: '비공개 — 표시되지 않아야 합니다.', body: '' } } },
]

export const publishedProjects = () => PROJECTS.filter((p) => p.published).sort((a, b) => a.order - b.order)
