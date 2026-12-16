# 포트폴리오 콘텐츠 작성 양식

빈칸(`____`)만 채워서 보내주세요. 영어/한국어 중 한쪽만 써도 됩니다. 반대쪽 번역 초안은 웹 팀이 만들고, 확인을 받은 뒤 반영합니다.
필요 없는 칸은 "없음"이라고 적어주세요. 반영 후 `npx tsx scripts/check-content.mts --strict`로 남은 자리표시자가 없는지 확인합니다.

---

## 1. 연락처 (필수)

- 공개 이메일: `____`
- LinkedIn URL: `____` (없으면 "없음")
- Behance URL: `____` (없으면 "없음")
- 그 밖의 링크(Dribbble, Instagram, 개인 사이트 등). 이름과 URL을 함께 적어주세요: `____`

## 2. 소개 문구 확인 (현재 초안이 있음, 수정할 부분만)

| 항목 | 현재 초안 (EN) | 수정 |
|---|---|---|
| 한 줄 소개 | I design digital products that feel clear, human and a little bit alive. | `____` |
| 거주지 | Seoul, Korea | `____` |
| 고용 형태 | Full-time · Freelance | `____` |
| 스킬: Design | UX Research, UI Design, Prototyping, Design Systems | `____` |
| 스킬: Interaction | Motion, Micro-interactions, 3D / WebGL concepts | `____` |
| 스킬: Tools | Figma, Blender, React | `____` |
| 디자인 철학 3가지 | People first / Clarity in motion / Always growing | `____` |

## 3. 작업물 (Selected Works) — 프로젝트마다 한 블록씩 복사해서 작성

```
### 프로젝트 __ (노출 순서 __)
- 제목 (EN / KO): ____ / ____
- 한 줄 요약 (EN / KO, 각 120자 이내): ____ / ____
- 카테고리 (예: UX/UI, Branding, App, Web): ____
- 태그 (3개 이내): ____
- 본문. 문제 → 과정 → 결과 순서로, 문단은 빈 줄로 나눠주세요:
  ____
- 내 역할 / 기간 / 팀 구성: ____
- 링크. 각각 없으면 "없음": 라이브 ____ / Figma ____ / GitHub ____
- 이미지: 커버 1장 + 갤러리 여러 장
  (가로 1600px 이하 JPG/WebP, 장당 300KB 안팎. 파일명은 순서대로 01, 02, …)
- 공개 여부: 공개 / 비공개
```

> 회사 기밀이나 NDA가 걸린 화면은 공개 가능한 버전으로만 보내주세요. 저장소가 공개 상태입니다.

## 4. 브랜드 / 사이트 타이틀 (미확정)

- 사이트 타이틀: `____` (정하기 전에는 "Yooyoung Jeon"을 유지합니다)
- 브라우저 탭 문구: `____`

---

### 웹 팀 반영 위치 (참고)

| 양식 항목 | 파일 |
|---|---|
| 1, 2 | `src/locales/{en,ko}/content.json` |
| 3 | `src/data/projects.ts`, 이미지는 `public/works/<id>/` |
| 4 | `src/locales/{en,ko}/intro.json`, `index.html` `<title>` |
