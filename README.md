# 성령의교회 (구 순복음한사랑교회 · 울산 언양) 공식 홈페이지 & 커뮤니티

Cloudflare Workers + D1 + R2 기반의 **서버 유지비 0원(무료 티어)** 현대적 교회 홈페이지 & 커뮤니티 웹앱(PWA)입니다.

## 주요 기능
- **대형교회 수준의 레이아웃 & 반응형 디자인**: PC 상단 네비게이션 + 모바일 하단 6탭 + 어르신용 **큰 글씨 모드(`가+`)** + 다크모드
- **관리자 즉시 편집 (Inline CMS)**: 관리자 로그인 시 메인 배너 문구·배경 사진, 금주의 한 줄 안내, 담임목사 사진·인사말, 해외선교 비전, 예배시간, 오시는 길, 헌금 계좌, 모든 게시글 글·사진을 화면에서 바로 수정
- **회원가입 · 관리자 승인 · 등급 권한 관리**:
  - `비회원`: 모든 공개 글·주보·설교·오시는 길 열람, `🙏 아멘`, 새가족/기도 신청, 온라인 헌금 확인서 제출
  - `승인 성도(member)`: 은혜나눔 블로그 글쓰기·수정·삭제, 댓글, 비공개 기도요청, 성도 교제 톡
  - `교역자/임원(staff)`: 공지·해외선교·설교·주보·일정·갤러리 등록/수정/삭제
  - `관리자(admin)`: 회원 승인/반려/정지/등급변경/비밀번호 초기화, 헌금 확인서·새가족 신청 관리, 교회 전체 설정, 푸시 공지 발송, 전체 데이터 JSON 백업
- **블로그형 글쓰기 에디터**: 소제목/굵게/말씀 인용구/목록/구분선 서식 도구바, 실시간 미리보기, 자동 임시저장, 다중 사진 압축 업로드
- **온라인 헌금 & 선교후원**: 계좌 원터치 복사 + 다중 항목 자동 합계 계산 **온라인 헌금 확인서** 제출
- **실시간 성도 교제 톡**: 빠른 인사/아멘 버튼과 실시간 대화
- **아이폰(iOS Safari) & 다중 브라우저 완벽 호환**: 카카오톡/네이버 인앱 브라우저 감지 배너, 아이폰 홈 화면 추가 가이드, 노치 Safe-Area, 입력 자동 줌 방지, 구형 아이폰 WebP→JPEG 자동 폴백

---

## 폴더 구조 (Git 관리 최적화)
```text
holy_spirit_church/
├── _worker.js            # Cloudflare Workers 백엔드 API (D1 자동 스키마 생성 + R2 + Web Push)
├── wrangler.json         # Cloudflare Workers + D1 + R2 연결 설정
├── .gitignore            # Git 제외 파일
├── README.md             # 배포 및 운영 가이드
└── public/               # 정적 프론트엔드 (자동 서빙)
    ├── index.html        # 메인 HTML
    ├── app.css           # 스타일시트 (iOS/PC 반응형 + 모션)
    ├── app.js            # 프론트엔드 로직
    ├── manifest.json     # PWA 앱 매니페스트
    ├── sw.js             # 서비스 워커 (푸시 알림 & 오프라인)
    ├── icon-192.png      # 앱 아이콘
    ├── icon-512.png      # 고해상도 앱 아이콘
    ├── apple-touch-icon.png # 아이폰 홈 화면 아이콘
    └── badge-cross.png   # 안드로이드 알림창 십자가 배지
```

---

## 처음부터 끝까지 배포 가이드 (Git → Cloudflare)

### 1단계: Git 저장소 생성 및 GitHub 올리기
압축을 푼 `holy_spirit_church` 폴더에서 터미널을 열고 아래 명령어를 순서대로 입력합니다.
```bash
git init
git add .
git commit -m "성령의교회 공식 홈페이지 v1.0 초기 구성"
git branch -M main
git remote add origin https://github.com/jhjscope/holy-spirit-church.git
git push -u origin main
```

### 2단계: Cloudflare D1 데이터베이스 & R2 버킷 만들기
Cloudflare 대시보드(`dash.cloudflare.com`)에서 아래 2가지를 생성합니다.
1. **Storage & Databases → D1 SQL Database → Create**
   - 이름: `holy-spirit-church-db`
   - 생성 후 표시되는 **Database ID**를 복사해 `wrangler.json`의 `"database_id"` 칸에 붙여넣습니다.
   - *(테이블은 첫 접속 시 `_worker.js`가 자동으로 생성하므로 별도 SQL 실행이 필요 없습니다!)*
2. **R2 Object Storage → Create bucket**
   - 이름: `holy-spirit-church-media`

### 3단계: Cloudflare Workers Git 자동 배포 연결
1. **Compute (Workers) → Workers & Pages → Create → Import a repository**에서 방금 올린 GitHub 저장소를 선택합니다.
2. **Settings → Variables and Secrets**에서 아래 시크릿을 추가합니다:
   - `ADMIN_PASSWORD`: 초기 관리자 비밀번호 (예: 본인이 정한 안전한 비밀번호 — 설정하지 않으면 임시 기본값 `church2026!`이 적용됩니다)
   - `SESSION_SECRET`: 임의의 긴 영문/숫자 문자열 (세션 쿠키 서명용)
3. 배포가 완료되면 `https://holy-spirit-church.xxx.workers.dev` 주소로 바로 접속됩니다. (보유한 도메인이 있다면 **Custom Domains**에 연결하세요.)

---

## 배포 후 첫 세팅 체크리스트
1. 홈페이지 우측 상단 **[로그인 / 가입] → [관리자 로그인]**으로 로그인합니다.
2. 메인 화면 배너의 **[✏️ 배너 문구 수정]**, **[📷 배경 사진 변경]** 버튼으로 교회 사진을 바로 올립니다.
3. **[관리자 통합 센터 → ⛪ 교회 정보·설정]**에서 아래 정보를 입력합니다:
   - 울산 언양 **상세 도로명 주소**, **주차 안내**, **대표 전화번호**
   - **담임목사 성함 및 인사말**
   - **예배시간** (`예배명 | 시간 | 장소` 형식)
   - **온라인 헌금 은행명 / 계좌번호 / 예금주**
4. 이후 매주 주일마다 스마트폰으로 로그인해 **주보 사진**과 **유튜브 설교 링크**, **해외선교 소식**을 1분 만에 올리실 수 있습니다.
