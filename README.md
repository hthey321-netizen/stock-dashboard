# 📈 한국 주식 자동화 대시보드

매일 오전 9시 10분(KST) GitHub Actions가 자동으로 실행되어  
**삼성전자 · SK하이닉스 · NAVER · 카카오** 의 주가, 재무지표, 뉴스를 수집하고  
Supabase에 저장 → Vercel 대시보드에 표시 → Gmail로 이메일 알림을 발송합니다.

---

## 🏗 아키텍처

```
GitHub Actions (매일 09:10 KST)
    └─▶ collector/stock_collector.py
            ├─ FinanceDataReader  → 주가 (현재가, 등락, 52주 범위)
            ├─ yfinance           → 재무지표 (PER, PBR, EPS)
            ├─ Naver Search API   → 종목 뉴스 5건
            ├─ Supabase (PostgreSQL) ← 데이터 저장
            └─ Gmail SMTP         → 이메일 알림

Vercel (Next.js SSR)
    └─▶ Supabase에서 최신 데이터 조회 → 웹 대시보드 렌더링
```

---

## 📋 사전 준비

| 필요 계정 | 비용 |
|-----------|------|
| [GitHub](https://github.com) | 무료 |
| [Supabase](https://supabase.com) | 무료 플랜 |
| [Vercel](https://vercel.com) | 무료 플랜 |
| [Naver Developers](https://developers.naver.com) | 무료 |
| Gmail 계정 | 무료 |

---

## 1단계: Supabase 설정

### 1-1. 프로젝트 생성
1. [https://supabase.com](https://supabase.com) 접속 → **Start your project**
2. **New project** 클릭
3. 프로젝트 이름 입력 (예: `stock-dashboard`)
4. DB 비밀번호 설정 후 **Create new project** 클릭

### 1-2. 테이블 생성
왼쪽 메뉴 **SQL Editor** → **New query** 에 아래 SQL을 붙여넣고 실행:

```sql
-- 주가 테이블
CREATE TABLE stock_prices (
    id           SERIAL PRIMARY KEY,
    ticker       VARCHAR(10)    NOT NULL,
    name         VARCHAR(100),
    current_price NUMERIC(12, 2),
    prev_close   NUMERIC(12, 2),
    change       NUMERIC(12, 2),
    change_pct   NUMERIC(8, 4),
    week52_high  NUMERIC(12, 2),
    week52_low   NUMERIC(12, 2),
    per          NUMERIC(10, 2),
    pbr          NUMERIC(10, 2),
    eps          NUMERIC(10, 2),
    trade_date   DATE           NOT NULL,
    created_at   TIMESTAMPTZ    DEFAULT NOW(),
    UNIQUE (ticker, trade_date)
);

-- 뉴스 테이블
CREATE TABLE stock_news (
    id           SERIAL PRIMARY KEY,
    ticker       VARCHAR(10)    NOT NULL,
    title        TEXT,
    link         TEXT,
    description  TEXT,
    pub_date     TEXT,
    collected_at TIMESTAMPTZ    DEFAULT NOW()
);

-- RLS: 공개 읽기 허용 (대시보드에서 조회)
ALTER TABLE stock_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_news   ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read" ON stock_prices FOR SELECT USING (true);
CREATE POLICY "Public read" ON stock_news   FOR SELECT USING (true);
```

### 1-3. API 키 확인
왼쪽 메뉴 **Project Settings** → **API**

| 항목 | 사용처 |
|------|--------|
| **Project URL** | `SUPABASE_URL` |
| **anon / public** 키 | `SUPABASE_KEY` (Python), `SUPABASE_ANON_KEY` (Next.js) |

> ⚠️ `service_role` 키는 절대 외부에 노출하지 마세요.

---

## 2단계: 네이버 검색 API 발급

뉴스 수집에 사용합니다. 없어도 동작하지만 뉴스 섹션이 비어 있게 됩니다.

1. [https://developers.naver.com](https://developers.naver.com) → 로그인
2. **Application** → **애플리케이션 등록**
3. 애플리케이션 이름 입력 (예: `stock-news`)
4. **사용 API** → `검색` 선택
5. **WEB 설정** → `http://localhost` 입력
6. 등록 완료 후 **Client ID** 와 **Client Secret** 확인

---

## 3단계: Gmail 앱 비밀번호 발급

> 일반 Gmail 비밀번호로는 SMTP가 차단됩니다. 앱 비밀번호를 별도로 발급해야 합니다.

1. [https://myaccount.google.com/security](https://myaccount.google.com/security) 접속
2. **2단계 인증** 활성화 (이미 되어 있다면 생략)
3. 검색창에 **"앱 비밀번호"** 검색 → 클릭
4. 앱: `메일`, 기기: `Windows 컴퓨터` 선택 → **생성**
5. 16자리 비밀번호 복사 → `GMAIL_PASSWORD` 로 사용

---

## 4단계: GitHub Secrets 설정

### 4-1. 저장소 생성
```bash
git init
git add .
git commit -m "init: stock dashboard"
# GitHub에 새 저장소 생성 후
git remote add origin https://github.com/<YOUR_USERNAME>/<REPO_NAME>.git
git push -u origin main
```

### 4-2. Secrets 등록
GitHub 저장소 → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**

| Secret 이름 | 값 | 발급 위치 |
|-------------|-----|-----------|
| `SUPABASE_URL` | `https://xxx.supabase.co` | Supabase Project Settings > API |
| `SUPABASE_KEY` | `eyJ...` (anon key) | Supabase Project Settings > API |
| `NAVER_CLIENT_ID` | 네이버 Client ID | Naver Developers > 내 애플리케이션 |
| `NAVER_CLIENT_SECRET` | 네이버 Client Secret | Naver Developers > 내 애플리케이션 |
| `GMAIL_USER` | `your@gmail.com` | Gmail 계정 |
| `GMAIL_PASSWORD` | 16자리 앱 비밀번호 | Google 계정 > 보안 > 앱 비밀번호 |
| `ALERT_EMAIL` | 알림 받을 이메일 | 직접 입력 (GMAIL_USER와 같아도 됨) |

### 4-3. 첫 수동 실행 테스트
GitHub 저장소 → **Actions** 탭 → **Daily Stock Collection** → **Run workflow** 클릭

---

## 5단계: Vercel 배포

### 5-1. Vercel에 배포
1. [https://vercel.com](https://vercel.com) 로그인 → **Add New Project**
2. GitHub 저장소 Import
3. **Root Directory** 를 `web` 으로 변경
4. **Environment Variables** 추가:

| 변수명 | 값 |
|--------|----|
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_ANON_KEY` | Supabase anon key |

5. **Deploy** 클릭

### 5-2. 배포 확인
Vercel이 제공하는 URL (예: `https://stock-dashboard-xxx.vercel.app`) 접속

---

## 🔧 로컬 개발 환경

```bash
# 1. 의존성 설치
cd web
npm install

# 2. 환경변수 설정
cp .env.local.example .env.local
# .env.local 파일을 열어 실제 값으로 수정

# 3. 개발 서버 실행
npm run dev
# http://localhost:3000
```

Python 수집기 로컬 실행:
```bash
cd collector
pip install -r requirements.txt

# 환경변수 설정 (PowerShell)
$env:SUPABASE_URL="https://xxx.supabase.co"
$env:SUPABASE_KEY="eyJ..."
$env:NAVER_CLIENT_ID="your_client_id"
$env:NAVER_CLIENT_SECRET="your_client_secret"
$env:GMAIL_USER="your@gmail.com"
$env:GMAIL_PASSWORD="your_app_password"
$env:ALERT_EMAIL="your@gmail.com"

python stock_collector.py
```

---

## 📁 파일 구조

```
.
├── .github/
│   └── workflows/
│       └── daily_collect.yml    # GitHub Actions 자동 실행
├── collector/
│   ├── stock_collector.py       # 데이터 수집 메인 스크립트
│   └── requirements.txt         # Python 의존성
└── web/
    ├── pages/
    │   ├── _app.js              # Next.js 앱 래퍼
    │   └── index.js             # 메인 대시보드 페이지
    ├── styles/
    │   └── globals.css          # 글로벌 스타일
    ├── .env.local.example       # 환경변수 예시
    ├── next.config.js
    └── package.json
```

---

## ❓ 문제 해결

### GitHub Actions가 실패할 때
- Actions 탭 → 실패한 워크플로 클릭 → 로그 확인
- `SUPABASE_URL` / `SUPABASE_KEY` Secrets가 올바른지 확인

### 주가 데이터가 없을 때
- 장 마감 전(오전 9시 10분)이면 전일 데이터가 수집됩니다
- 주말/공휴일에는 워크플로가 실행되어도 최신 거래일 데이터를 가져옵니다

### 뉴스가 표시되지 않을 때
- `NAVER_CLIENT_ID` / `NAVER_CLIENT_SECRET` Secrets 확인
- Naver Developers 콘솔에서 일일 호출 한도(25,000건) 초과 여부 확인

### Vercel 빌드 실패 시
- Vercel 프로젝트 Settings → Environment Variables에 `SUPABASE_URL`, `SUPABASE_ANON_KEY` 가 설정되어 있는지 확인
- Root Directory가 `web` 으로 설정되어 있는지 확인

---

## 📊 데이터 색상 규칙

한국 증시 관행을 따릅니다:
- 🔴 **빨간색**: 상승 (▲)
- 🔵 **파란색**: 하락 (▼)
