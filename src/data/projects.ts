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
    "id": "dday",
    "order": 1,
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
    "id": "stephero",
    "order": 2,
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
    "id": "auren",
    "order": 3,
    "published": true,
    "category": "Web",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/auren/cover.webp",
    "gallery": [
      "works/auren/cover.webp",
      "works/auren/s2.webp",
      "works/auren/s3.webp"
    ],
    "links": {
      "live": "https://auren-shop-woad.vercel.app"
    },
    "content": {
      "en": {
        "title": "AUREN",
        "summary": "A calm way to shop for clothes.",
        "body": "A multi-category clothing store where categories, recommendations and new arrivals are easy to scan. Neutral colors and light type keep the product photos in front."
      },
      "ko": {
        "title": "AUREN",
        "summary": "차분하게 둘러보는 패션몰.",
        "body": "카테고리, 추천, 신상품을 한눈에 살펴볼 수 있는 의류 쇼핑몰입니다. 무채색과 가벼운 글꼴로 상품 사진이 먼저 보이게 했습니다."
      }
    }
  },
  {
    "id": "stillform",
    "order": 4,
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
    "id": "aurelune",
    "order": 5,
    "published": true,
    "category": "Web",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/aurelune/cover.webp",
    "gallery": [
      "works/aurelune/cover.webp",
      "works/aurelune/s2.webp",
      "works/aurelune/s3.webp"
    ],
    "links": {
      "live": "https://01aurelune.vercel.app"
    },
    "content": {
      "en": {
        "title": "AURELUNE",
        "summary": "An oil routine that starts at the scalp.",
        "body": "A hair oil store that helps you pick by scalp and hair concern. Ivory and burgundy give it the feel of an elegant beauty brand."
      },
      "ko": {
        "title": "AURELUNE",
        "summary": "두피에서 시작하는 오일 루틴.",
        "body": "두피와 모발 고민에 따라 고를 수 있는 헤어 오일 쇼핑몰입니다. 아이보리와 버건디로 우아한 뷰티 브랜드 느낌을 냈습니다."
      }
    }
  },
  {
    "id": "vortex",
    "order": 6,
    "published": true,
    "category": "Landing Page",
    "tags": [
      "HTML",
      "CSS",
      "JavaScript"
    ],
    "cover": "works/vortex/cover.webp",
    "gallery": [
      "works/vortex/cover.webp",
      "works/vortex/s2.webp",
      "works/vortex/s3.webp"
    ],
    "links": {
      "live": "https://theblueyoung.github.io/vortex/"
    },
    "content": {
      "en": {
        "title": "VORTEX",
        "summary": "A silhouette without borders: a 300-piece drop.",
        "body": "A landing page announcing a limited eyewear capsule collection. Large product photos on a dark ground with a blue accent make it cinematic."
      },
      "ko": {
        "title": "VORTEX",
        "summary": "경계 없는 실루엣, 300개 한정.",
        "body": "한정판 아이웨어 컬렉션을 알리는 랜딩 페이지입니다. 어두운 바탕의 큰 제품 사진과 파란 포인트로 영화 같은 분위기를 냈습니다."
      }
    }
  },
  {
    "id": "gguk",
    "order": 7,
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
      "live": "https://theblueyoung.github.io/gguk_burger/"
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
    "id": "dune",
    "order": 8,
    "published": true,
    "category": "Detail Page",
    "tags": [
      "Product Detail"
    ],
    "cover": "works/dune/cover.webp",
    "gallery": [
      "works/dune/s1.webp",
      "works/dune/s2.webp",
      "works/dune/s3.webp",
      "works/dune/s4.webp",
      "works/dune/s5.webp",
      "works/dune/s6.webp"
    ],
    "links": {
      "live": "https://portfolio-space1.vercel.app/detail-dune.html"
    },
    "content": {
      "en": {
        "title": "MODUL Dune Sofa",
        "summary": "A modular sofa that fits the space you have.",
        "body": "A product detail page for a modular sofa in deep green boucle on an oak frame. It opens with a sofa stuck at the door, then answers it with modules."
      },
      "ko": {
        "title": "MODUL Dune 소파",
        "summary": "내 공간에 맞추는 모듈 소파.",
        "body": "오크 프레임에 짙은 녹색 부클레를 입힌 모듈 소파 상세페이지입니다. 현관에 걸린 소파로 시작해 모듈로 답합니다."
      }
    }
  },
  {
    "id": "orrin",
    "order": 9,
    "published": true,
    "category": "Detail Page",
    "tags": [
      "Product Detail"
    ],
    "cover": "works/orrin/cover.webp",
    "gallery": [
      "works/orrin/s1.webp",
      "works/orrin/s2.webp",
      "works/orrin/s3.webp",
      "works/orrin/s4.webp",
      "works/orrin/s5.webp",
      "works/orrin/s6.webp"
    ],
    "links": {
      "live": "https://portfolio-space1.vercel.app/detail-orrin.html"
    },
    "content": {
      "en": {
        "title": "ORRIN",
        "summary": "Body lotion for the dry season.",
        "body": "A product detail page for a body lotion scented with sandalwood and fig. It starts from dry skin and follows through to how it feels after."
      },
      "ko": {
        "title": "ORRIN",
        "summary": "건조한 계절을 위한 바디로션.",
        "body": "샌달우드와 무화과 향의 바디로션 상세페이지입니다. 건조한 피부에서 시작해 바른 뒤의 느낌까지 이어집니다."
      }
    }
  },
  {
    "id": "mac",
    "order": 10,
    "published": true,
    "category": "Detail Page",
    "tags": [
      "Product Detail"
    ],
    "cover": "works/mac/cover.webp",
    "gallery": [
      "works/mac/s1.webp",
      "works/mac/s2.webp",
      "works/mac/s3.webp",
      "works/mac/s4.webp",
      "works/mac/s5.webp",
      "works/mac/s6.webp"
    ],
    "links": {
      "live": "https://portfolio-space1.vercel.app/detail-mac.html"
    },
    "content": {
      "en": {
        "title": "Mac mini",
        "summary": "A small desktop for a clear desk.",
        "body": "A product detail page that shows the size and uses of a palm-sized desktop computer. It shows a cluttered desk first, then the fix."
      },
      "ko": {
        "title": "Mac mini",
        "summary": "책상을 비워 주는 작은 데스크톱.",
        "body": "손바닥 크기 데스크톱의 크기와 쓰임을 보여주는 상세페이지입니다. 어수선한 책상을 먼저 보여주고 해결책을 제시합니다."
      }
    }
  },
  {
    "id": "matin",
    "order": 11,
    "published": true,
    "category": "Detail Page",
    "tags": [
      "Product Detail"
    ],
    "cover": "works/matin/cover.webp",
    "gallery": [
      "works/matin/s1.webp",
      "works/matin/s2.webp",
      "works/matin/s3.webp",
      "works/matin/s4.webp",
      "works/matin/s5.webp",
      "works/matin/s6.webp"
    ],
    "links": {
      "live": "https://portfolio-space1.vercel.app/detail-matin.html"
    },
    "content": {
      "en": {
        "title": "MATIN Muesli",
        "summary": "A nutty start to the morning.",
        "body": "A product detail page for muesli with whole oats, nuts, seeds and dried fruit. Pale pink and red handwriting make a bright breakfast mood."
      },
      "ko": {
        "title": "MATIN 뮤즐리",
        "summary": "고소하게 시작하는 아침.",
        "body": "통귀리, 견과, 씨앗, 말린 과일을 담은 뮤즐리 상세페이지입니다. 연분홍과 빨간 손글씨로 밝은 아침 분위기를 냈습니다."
      }
    }
  },
  {
    "id": "lego",
    "order": 12,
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
