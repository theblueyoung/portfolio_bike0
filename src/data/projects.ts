/**
 * Selected Works data. UI code never hard-codes projects.
 * Add / remove / reorder entries here (or move to JSON later).
 * `published: false` hides a project; `order` controls sorting.
 * The designer's works (from portfolio_space1, banners excluded).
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
  {
    "id": "stillform",
    "order": 1,
    "published": true,
    "category": "Web",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/stillform/cover.webp",
    "gallery": [
      "works/stillform/cover.webp",
      "works/stillform/s2.webp",
      "works/stillform/s3.webp"
    ],
    "links": {
      "live": "https://stillform-zeta.vercel.app"
    },
    "content": {
      "en": {
        "title": "STILLFORM",
        "summary": "Furniture shown with room to breathe.",
        "body": "A furniture store where you can take your time with shape and material. Large type, wide margins and an almost colorless screen keep the eye on the furniture."
      },
      "ko": {
        "title": "STILLFORM",
        "summary": "여백을 두고 보여주는 가구.",
        "body": "형태와 소재를 천천히 살펴볼 수 있는 가구 쇼핑몰입니다. 큰 글자, 넓은 여백, 색을 덜어낸 화면으로 가구에 시선이 머물게 했습니다."
      }
    }
  },
  {
    "id": "gguk",
    "order": 2,
    "published": true,
    "category": "Landing Page",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/gguk/cover.webp",
    "gallery": [
      "works/gguk/cover.webp",
      "works/gguk/s2.webp",
      "works/gguk/s3.webp"
    ],
    "links": {
      "live": "https://theblueyoung.github.io/burger-en/"
    },
    "content": {
      "en": {
        "title": "GGUK BURGER",
        "summary": "Press it. That is the taste.",
        "body": "A landing page introducing a smash burger brand. A strong blue and yellow contrast with heavy type gives the shop a playful mood."
      },
      "ko": {
        "title": "GGUK BURGER",
        "summary": "꾹 눌러야 제맛.",
        "body": "스매시 버거 브랜드를 소개하는 랜딩 페이지입니다. 파랑과 노랑의 강한 대비, 굵은 글꼴로 유쾌한 분위기를 냈습니다."
      }
    }
  },
  {
    "id": "monanpetit",
    "order": 3,
    "published": true,
    "category": "Web Design",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/monanpetit/cover.webp",
    "gallery": [
      "works/monanpetit/cover.webp"
    ],
    "links": {
      "live": "https://monanpetit-en.vercel.app"
    },
    "content": {
      "en": {
        "title": "Monanpetit",
        "summary": "A Vietnamese restaurant, redesigned for sharing.",
        "body": "Website redesign concept for a Vietnamese restaurant: a dark green, warm storefront, a clear 'Find a restaurant' action and a menu page that invites groups to share."
      },
      "ko": {
        "title": "Monanpetit",
        "summary": "나눠 먹는 즐거움을 담은 베트남 식당 리디자인.",
        "body": "베트남 식당 웹사이트 리디자인 콘셉트입니다. 짙은 초록과 따뜻한 매장 분위기, '매장 찾기' 행동 유도, 함께 나눠 먹는 메뉴 페이지를 담았습니다."
      }
    }
  },
  {
    "id": "saltbush",
    "order": 4,
    "published": true,
    "category": "Web Design",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/saltbush/cover.webp",
    "gallery": [
      "works/saltbush/cover.webp"
    ],
    "links": {},
    "content": {
      "en": {
        "title": "Saltbush House",
        "summary": "Six rooms on the south coast of Western Australia.",
        "body": "A guesthouse booking site: a full-bleed sunset hero, a date-and-guest bar and six room cards with price and availability at a glance."
      },
      "ko": {
        "title": "Saltbush House",
        "summary": "서호주 남쪽 해안의 여섯 개 객실.",
        "body": "게스트하우스 예약 사이트입니다. 노을이 가득한 첫 화면, 날짜·인원 검색 바, 가격과 예약 가능 여부를 한눈에 보여주는 객실 카드 여섯 개로 구성했습니다."
      }
    }
  },
  {
    "id": "dday",
    "order": 5,
    "published": true,
    "category": "Mobile App",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/dday/cover.webp",
    "gallery": [
      "works/dday/cover.webp"
    ],
    "links": {
      "live": "https://24ddayblue.vercel.app"
    },
    "content": {
      "en": {
        "title": "24dday",
        "summary": "Every moving task, counted from one date.",
        "body": "An app that keeps the schedule, money and quotes for a home move in one place, based on the final payment date. What to do now and how many days are left come first, on white with a single blue accent."
      },
      "ko": {
        "title": "24dday",
        "summary": "잔금일 하나로 이사 준비를 모두 챙깁니다.",
        "body": "잔금일을 기준으로 이사 일정, 자금, 견적을 한곳에 모은 앱입니다. 지금 할 일과 남은 날짜를 가장 먼저 보여주고, 흰 바탕에 파란색 하나로 강조했습니다."
      }
    }
  },
  {
    "id": "noize",
    "order": 6,
    "published": true,
    "category": "E-commerce",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/noize/cover.webp",
    "gallery": [
      "works/noize/cover.webp"
    ],
    "links": {},
    "content": {
      "en": {
        "title": "NOIZE Eyewear",
        "summary": "Lenses that sharpen as it gets louder.",
        "body": "An eyewear shop concept in black and neon lime: a campaign hero, product pages, a lookbook and a cart flow."
      },
      "ko": {
        "title": "NOIZE Eyewear",
        "summary": "소리가 커질수록 선명해지는 렌즈.",
        "body": "검정과 형광 라임으로 만든 안경 쇼핑몰 콘셉트입니다. 캠페인 히어로, 상품 상세, 룩북, 장바구니 흐름을 담았습니다."
      }
    }
  },
  {
    "id": "stephero",
    "order": 7,
    "published": true,
    "category": "Mobile App",
    "tags": [
      "React Native",
      "Expo"
    ],
    "cover": "works/stephero/cover.webp",
    "gallery": [
      "works/stephero/cover.webp"
    ],
    "links": {
      "live": "https://stephero-demo.vercel.app"
    },
    "content": {
      "en": {
        "title": "Step Hero",
        "summary": "Screen off while walking, and Pori grows.",
        "body": "A walking safety app for children that rewards them for not looking at the screen on the move. A growing character and soft colors let children keep the habit without being scolded."
      },
      "ko": {
        "title": "Step Hero",
        "summary": "걸을 때 화면을 끄면 포리가 자랍니다.",
        "body": "걸으면서 화면을 보지 않으면 보상을 주는 어린이 보행 안전 앱입니다. 자라는 캐릭터와 부드러운 색으로, 혼내지 않고 습관을 만듭니다."
      }
    }
  },
  {
    "id": "streetarchives",
    "order": 8,
    "published": true,
    "category": "E-commerce",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/streetarchives/cover.webp",
    "gallery": [
      "works/streetarchives/cover.webp"
    ],
    "links": {},
    "content": {
      "en": {
        "title": "STREET ARCHIVES",
        "summary": "Racing jerseys and wide pants, Drop 04.",
        "body": "A streetwear shop concept built around drops: a full-width campaign slider, category navigation, product pages and a cart."
      },
      "ko": {
        "title": "STREET ARCHIVES",
        "summary": "레이싱 저지와 와이드 팬츠, 드롭 04.",
        "body": "드롭 중심의 스트릿웨어 쇼핑몰 콘셉트입니다. 전체 폭 캠페인 슬라이더, 카테고리 내비게이션, 상품 상세, 장바구니를 담았습니다."
      }
    }
  },
  {
    "id": "lego",
    "order": 9,
    "published": true,
    "category": "3D",
    "tags": [
      "3D",
      "Interactive"
    ],
    "cover": "works/lego/cover.webp",
    "gallery": [
      "works/lego/cover.webp"
    ],
    "links": {
      "live": "https://portfolio-lego.vercel.app"
    },
    "content": {
      "en": {
        "title": "Lego Room",
        "summary": "A 3D room where you move the character yourself.",
        "body": "A 3D experiment beyond the screen: walk a brick character around a room and explore it."
      },
      "ko": {
        "title": "Lego Room",
        "summary": "캐릭터를 직접 움직이는 3D 방.",
        "body": "화면을 넘어선 3D 실험입니다. 블록 캐릭터를 직접 움직여 방을 둘러봅니다."
      }
    }
  }
]


export const publishedProjects = () => PROJECTS.filter((p) => p.published).sort((a, b) => a.order - b.order)
