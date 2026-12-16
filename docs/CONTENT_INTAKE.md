# 콘텐츠 수령 목록 (사용자 → 웹)

배포 전 `npx tsx scripts/check-content.mts --strict`가 통과해야 함(현재 임시 항목 35개).
작성용 양식: `docs/CONTENT_FORM.md` (빈칸만 채우면 됨).
웹 팀은 실제 정보(연락처·작업물)를 임의로 만들지 않는다. 아래 항목을 EN/KO로 함께 받아 반영한다.

| 항목 | 위치 | 필요한 것 |
|---|---|---|
| 이메일 | `src/locales/{en,ko}/content.json` `contact.email` | 공개용 주소 1개 |
| 프로필 링크 | 같은 파일 `contact.links` | LinkedIn/Behance 등 실제 프로필 URL (불필요하면 삭제) |
| Selected Works | `src/data/projects.ts` | 작업물별 id, 순서, 카테고리, 태그, EN/KO 제목·요약·본문, 링크(live/figma/github) |
| 작업 이미지 | `public/works/<id>/` | 커버 1장 + 갤러리. 가로 1600px 이하 WebP/JPG 권장 (LFS 대상 아님, 장당 ~300KB 이내) |
| About/Philosophy/Skills | `content.json` | 현재 초안 문구 확인·수정 (사실관계: 거주지, 고용 형태) |
| 브랜드/타이틀 | `intro.json` | 미확정 — 확정 시 교체 |

반영 순서: 텍스트 → 이미지 → `check-content --strict` → `test-i18n` → 빌드.
