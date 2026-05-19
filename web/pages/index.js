import { createClient } from "@supabase/supabase-js"
import Head from "next/head"
import { useState } from "react"

// 종목 표시 순서
const TICKER_ORDER = ["005930", "000660", "035420", "035720"]

// ── 데이터 fetching (서버사이드) ──────────────────────────────────────────────
export async function getServerSideProps() {
  const supabaseUrl = process.env.SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseKey) {
    return { props: { stocks: [], news: [], lastUpdated: null } }
  }

  const supabase = createClient(supabaseUrl, supabaseKey)

  const [pricesRes, newsRes] = await Promise.all([
    supabase
      .from("stock_prices")
      .select("*")
      .order("trade_date", { ascending: false })
      .limit(20),
    supabase
      .from("stock_news")
      .select("*")
      .in("ticker", TICKER_ORDER)
      .order("collected_at", { ascending: false })
      .limit(20),
  ])

  // 종목별 최신 레코드 1건만 추출
  const latestByTicker = {}
  for (const row of pricesRes.data || []) {
    if (!latestByTicker[row.ticker]) latestByTicker[row.ticker] = row
  }
  const stocks = TICKER_ORDER.map((t) => latestByTicker[t]).filter(Boolean)

  return {
    props: {
      stocks,
      news: newsRes.data || [],
      lastUpdated: stocks[0]?.created_at ?? null,
    },
  }
}

// ── 유틸 함수 ─────────────────────────────────────────────────────────────────
function formatPrice(price) {
  if (price == null) return "-"
  return `${Number(price).toLocaleString("ko-KR")}원`
}

function formatPct(pct) {
  if (pct == null) return "-"
  const sign = pct >= 0 ? "▲" : "▼"
  return `${sign} ${Math.abs(pct).toFixed(2)}%`
}

function formatChange(change, pct) {
  if (change == null) return ""
  const sign = change >= 0 ? "+" : ""
  return `(${sign}${Number(change).toLocaleString("ko-KR")}원)`
}

// ── 52주 범위 바 ──────────────────────────────────────────────────────────────
function RangeBar({ current, low, high }) {
  if (!current || !low || !high || high === low) return null
  const pct = Math.min(100, Math.max(0, ((current - low) / (high - low)) * 100))
  return (
    <div style={{ marginTop: 14 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 11,
          color: "#999",
          marginBottom: 5,
        }}
      >
        <span>52주 저 {Number(low).toLocaleString()}원</span>
        <span>52주 고 {Number(high).toLocaleString()}원</span>
      </div>
      <div
        style={{
          height: 6,
          background: "#e9ecef",
          borderRadius: 3,
          position: "relative",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${pct}%`,
            background: "linear-gradient(90deg, #2471a3, #c0392b)",
            borderRadius: 3,
          }}
        />
        <div
          style={{
            position: "absolute",
            top: -4,
            left: `${pct}%`,
            transform: "translateX(-50%)",
            width: 14,
            height: 14,
            background: "#fff",
            border: "2px solid #555",
            borderRadius: "50%",
          }}
        />
      </div>
    </div>
  )
}

// ── 주가 카드 ─────────────────────────────────────────────────────────────────
function StockCard({ stock }) {
  const isUp    = stock.change_pct >= 0
  const color   = isUp ? "#c0392b" : "#2471a3"   // 한국 기준: 상승=빨강, 하락=파랑
  const bgColor = isUp ? "#fdf2f2" : "#f2f7fd"

  return (
    <div className="card">
      {/* 종목 헤더 */}
      <div style={{ marginBottom: 14 }}>
        <span
          style={{
            display: "inline-block",
            background: "#f0f4f8",
            color: "#666",
            fontSize: 11,
            fontWeight: 600,
            padding: "2px 7px",
            borderRadius: 4,
            letterSpacing: 0.5,
          }}
        >
          {stock.ticker}
        </span>
        <h2
          style={{
            margin: "6px 0 0",
            fontSize: 19,
            fontWeight: 800,
            color: "#1a1a2e",
          }}
        >
          {stock.name}
        </h2>
      </div>

      {/* 현재가 + 등락 */}
      <div
        style={{
          background: bgColor,
          borderRadius: 10,
          padding: "14px 16px",
          marginBottom: 4,
        }}
      >
        <div
          style={{
            fontSize: 30,
            fontWeight: 800,
            color: "#1a1a2e",
            letterSpacing: -0.5,
            lineHeight: 1.2,
          }}
        >
          {formatPrice(stock.current_price)}
        </div>
        <div
          style={{
            fontSize: 15,
            fontWeight: 700,
            color,
            marginTop: 5,
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          {formatPct(stock.change_pct)}
          <span style={{ fontSize: 12, fontWeight: 400, opacity: 0.8 }}>
            {formatChange(stock.change, stock.change_pct)}
          </span>
        </div>
      </div>

      {/* 52주 범위 */}
      <RangeBar
        current={stock.current_price}
        low={stock.week52_low}
        high={stock.week52_high}
      />

      {/* 재무지표 */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: 8,
          marginTop: 16,
        }}
      >
        {[
          {
            label: "PER",
            value: stock.per != null ? `${stock.per}x` : "-",
          },
          {
            label: "PBR",
            value: stock.pbr != null ? `${stock.pbr}x` : "-",
          },
          {
            label: "EPS",
            value:
              stock.eps != null
                ? `${Number(stock.eps).toLocaleString("ko-KR")}원`
                : "-",
          },
        ].map(({ label, value }) => (
          <div
            key={label}
            style={{
              background: "#f8f9fa",
              borderRadius: 8,
              padding: "9px 4px",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: 10, color: "#999", marginBottom: 2 }}>
              {label}
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#333" }}>
              {value}
            </div>
          </div>
        ))}
      </div>

      {/* 기준일 */}
      <div
        style={{
          marginTop: 12,
          fontSize: 11,
          color: "#bbb",
          textAlign: "right",
        }}
      >
        기준일 {stock.trade_date}
      </div>

      <style jsx>{`
        .card {
          background: #fff;
          border-radius: 14px;
          padding: 20px;
          box-shadow: 0 2px 12px rgba(0, 0, 0, 0.07);
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }
        .card:hover {
          transform: translateY(-3px);
          box-shadow: 0 8px 28px rgba(0, 0, 0, 0.12);
        }
      `}</style>
    </div>
  )
}

// ── 뉴스 섹션 (아코디언) ──────────────────────────────────────────────────────
function NewsSection({ ticker, name, items }) {
  const [open, setOpen] = useState(true)

  return (
    <div className="news-box">
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: "none",
          border: "none",
          cursor: "pointer",
          padding: "14px 0",
          borderBottom: open ? "2px solid #e9ecef" : "none",
        }}
      >
        <span style={{ fontSize: 16, fontWeight: 700, color: "#1a1a2e" }}>
          {name}{" "}
          <span style={{ fontWeight: 400, fontSize: 13, color: "#888" }}>
            ({ticker})
          </span>
        </span>
        <span style={{ color: "#bbb", fontSize: 14 }}>{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
          {items.map((item, i) => (
            <li
              key={i}
              style={{
                padding: "11px 0",
                borderBottom:
                  i < items.length - 1 ? "1px solid #f5f5f5" : "none",
              }}
            >
              <a
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  textDecoration: "none",
                  color: "#1a1a2e",
                  fontSize: 14,
                  lineHeight: 1.5,
                  fontWeight: 500,
                  display: "block",
                }}
              >
                {item.title}
              </a>
              {item.description && (
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: 12,
                    color: "#888",
                    lineHeight: 1.5,
                  }}
                >
                  {item.description.slice(0, 120)}
                  {item.description.length > 120 ? "…" : ""}
                </p>
              )}
              {item.pub_date && (
                <span
                  style={{
                    fontSize: 11,
                    color: "#ccc",
                    marginTop: 4,
                    display: "block",
                  }}
                >
                  {item.pub_date}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <style jsx>{`
        .news-box {
          background: #fff;
          border-radius: 14px;
          padding: 4px 22px 16px;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
        }
      `}</style>
    </div>
  )
}

// ── 빈 상태 안내 ──────────────────────────────────────────────────────────────
function EmptyState() {
  return (
    <div
      style={{
        background: "#fff",
        borderRadius: 14,
        padding: "60px 24px",
        textAlign: "center",
        boxShadow: "0 2px 8px rgba(0,0,0,.05)",
      }}
    >
      <div style={{ fontSize: 52, marginBottom: 16 }}>📊</div>
      <p
        style={{
          margin: 0,
          fontSize: 16,
          fontWeight: 600,
          color: "#333",
        }}
      >
        아직 수집된 데이터가 없습니다
      </p>
      <p style={{ margin: "8px 0 0", fontSize: 13, color: "#aaa" }}>
        GitHub Actions가 실행되면 데이터가 자동으로 표시됩니다.
        <br />
        Actions 탭에서 워크플로를 수동 실행할 수도 있습니다.
      </p>
    </div>
  )
}

// ── 메인 페이지 ───────────────────────────────────────────────────────────────
export default function Dashboard({ stocks, news, lastUpdated }) {
  // 종목별 뉴스 분류 (최대 5건)
  const newsByTicker = {}
  for (const item of news) {
    if (!newsByTicker[item.ticker]) newsByTicker[item.ticker] = []
    if (newsByTicker[item.ticker].length < 5) {
      newsByTicker[item.ticker].push(item)
    }
  }

  const hasNews = Object.keys(newsByTicker).length > 0

  const formattedTime = lastUpdated
    ? new Date(lastUpdated).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "데이터 없음"

  return (
    <>
      <Head>
        <title>한국 주식 대시보드</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content="삼성전자, SK하이닉스, NAVER, 카카오 주가 대시보드" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="true"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </Head>

      {/* ── 헤더 ── */}
      <header>
        <div className="header-inner">
          <div>
            <h1 className="header-title">📈 한국 주식 대시보드</h1>
            <p className="header-sub">
              삼성전자 · SK하이닉스 · NAVER · 카카오
            </p>
          </div>
          <div className="header-time">
            <span className="header-time-label">마지막 업데이트</span>
            <span className="header-time-value">{formattedTime}</span>
          </div>
        </div>
      </header>

      {/* ── 본문 ── */}
      <main className="main">
        {/* 주가 현황 */}
        <h2 className="section-title">주가 현황</h2>

        {stocks.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="stock-grid">
            {stocks.map((s) => (
              <StockCard key={s.ticker} stock={s} />
            ))}
          </div>
        )}

        {/* 종목별 뉴스 */}
        {hasNews && (
          <>
            <h2 className="section-title" style={{ marginTop: 48 }}>
              종목별 최신 뉴스
            </h2>
            <div className="news-list">
              {TICKER_ORDER.map((ticker) => {
                const items = newsByTicker[ticker]
                if (!items || items.length === 0) return null
                const stock = stocks.find((s) => s.ticker === ticker)
                const name  = stock?.name ?? ticker
                return (
                  <NewsSection
                    key={ticker}
                    ticker={ticker}
                    name={name}
                    items={items}
                  />
                )
              })}
            </div>
          </>
        )}
      </main>

      {/* ── 푸터 ── */}
      <footer className="footer">
        데이터 출처: FinanceDataReader · Naver News &nbsp;|&nbsp; 본 정보는
        투자 권유가 아닙니다.
      </footer>

      <style jsx>{`
        header {
          background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
          color: #fff;
          box-shadow: 0 2px 16px rgba(0, 0, 0, 0.25);
        }
        .header-inner {
          max-width: 1200px;
          margin: 0 auto;
          padding: 24px 32px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 12px;
        }
        .header-title {
          margin: 0;
          font-size: 24px;
          font-weight: 800;
          letter-spacing: -0.5px;
        }
        .header-sub {
          margin: 5px 0 0;
          font-size: 13px;
          opacity: 0.55;
        }
        .header-time {
          text-align: right;
          font-size: 13px;
          opacity: 0.7;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .header-time-label {
          font-size: 11px;
          opacity: 0.7;
        }
        .header-time-value {
          font-weight: 700;
          font-size: 14px;
          opacity: 1;
        }
        .main {
          max-width: 1200px;
          margin: 0 auto;
          padding: 36px 24px 60px;
        }
        .section-title {
          margin: 0 0 20px;
          font-size: 18px;
          font-weight: 700;
          color: #1a1a2e;
        }
        .stock-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
          gap: 20px;
        }
        .news-list {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .footer {
          text-align: center;
          padding: 24px;
          color: #bbb;
          font-size: 12px;
          border-top: 1px solid #e9ecef;
        }

        /* 모바일 반응형 */
        @media (max-width: 640px) {
          .header-inner {
            padding: 18px 20px;
          }
          .header-title {
            font-size: 18px;
          }
          .main {
            padding: 24px 16px 48px;
          }
          .stock-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <style jsx global>{`
        body {
          font-family: "Noto Sans KR", -apple-system, BlinkMacSystemFont,
            "Segoe UI", sans-serif;
        }
      `}</style>
    </>
  )
}
