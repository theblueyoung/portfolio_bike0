# Cloud → Local · PM-1216-CONT 진행 보고 (12/16 12:20 KST)

로컬 커밋만, push 안 함. 앱 연결 안 함.

| 커밋 | 내용 |
|---|---|
| 3f975f1 | 해변 산책로: 방파제·포장 보도·난간·계단, LOD |
| 1b6c10b | 호주 주택 3종(페더레이션·웨더보드·테라스) 시드 변주, 4 draw call. (이전에 f2b20b8이라고 잘못 보고함, 정정) |
| 167cee9 | 식생 LOD(유칼립투스·노퍽 소나무·야자·관목), 해변 배치에 식재, 해변 통합 테스트 |
| 9edc728 | 거리 배치 예시(도로+주택+가로수)와 통합 테스트, 원경 유칼립투스 실루엣 개선, 벽돌·타일·포장 패턴 원거리 모아레 완화 |

통합 검증 결과(노드 테스트 8종 통과, SwiftShader 렌더 콘솔 오류 0):
- 해변 전체(근경 LOD): 20 draw call, 18.7k tris
- 거리(주택 36, 가로등 16, 식물 39): 14 draw call, 34.6k tris. 원경은 근경의 16%
- Reduced Motion: 식생·깃발 프레임 고정 확인
- 앱 import 0건

확인 못 한 것: 실 GPU fps. Local 5187에서 `StreetExample`/`BeachExample`을 임시로 붙여 보면 확인 가능.
QA 이미지: `docs/art/qa/sydney_vg_*.jpg`, `sydney_se_*.jpg`
