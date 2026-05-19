#!/usr/bin/env python3
"""
Korean Stock Data Collector
매일 한국 관심종목의 주가, 재무지표, 뉴스를 수집해 Supabase에 저장하고 이메일 알림 발송
"""

import os
import re
import json
import smtplib
import logging
import urllib.request
import urllib.parse
from datetime import date, timedelta, datetime
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

import requests
from bs4 import BeautifulSoup
import FinanceDataReader as fdr
from supabase import create_client

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-7s  %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger(__name__)

# ── 환경변수 ──────────────────────────────────────────────────────────────────
SUPABASE_URL       = os.environ["SUPABASE_URL"]
SUPABASE_KEY       = os.environ["SUPABASE_KEY"]
NAVER_CLIENT_ID    = os.environ.get("NAVER_CLIENT_ID", "")
NAVER_CLIENT_SECRET = os.environ.get("NAVER_CLIENT_SECRET", "")
GMAIL_USER         = os.environ.get("GMAIL_USER", "")
GMAIL_PASSWORD     = os.environ.get("GMAIL_PASSWORD", "")
ALERT_EMAIL        = os.environ.get("ALERT_EMAIL", GMAIL_USER)

# ── 관심 종목 ─────────────────────────────────────────────────────────────────
STOCKS = {
    "005930": {"name": "삼성전자",   "yf": "005930.KS"},
    "000660": {"name": "SK하이닉스", "yf": "000660.KS"},
    "035420": {"name": "NAVER",      "yf": "035420.KS"},
    "035720": {"name": "카카오",     "yf": "035720.KS"},
}

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)


# ── 주가 수집 ─────────────────────────────────────────────────────────────────

def collect_stock_price(ticker: str, info: dict) -> dict | None:
    today     = date.today()
    start     = today - timedelta(days=370)

    try:
        df = fdr.DataReader(ticker, start=str(start), end=str(today))
        if df is None or df.empty:
            log.warning("[%s] 수집 결과 없음", ticker)
            return None

        latest        = df.iloc[-1]
        current_price = float(latest["Close"])
        trade_date    = df.index[-1].date()

        # 전일 종가로 등락 계산
        if len(df) >= 2:
            prev_close    = float(df.iloc[-2]["Close"])
            change_amount = current_price - prev_close
            change_pct    = (change_amount / prev_close) * 100 if prev_close else 0.0
        else:
            # Change 컬럼(등락비율) 활용
            change_ratio  = float(latest.get("Change", 0))
            change_pct    = change_ratio * 100
            prev_close    = current_price / (1 + change_ratio) if change_ratio != -1 else current_price
            change_amount = current_price - prev_close

        week52_high = float(df["High"].max())
        week52_low  = float(df["Low"].min())

        log.info(
            "[%s] %s  현재가 %s원  (%+.2f%%)",
            ticker, info["name"], f"{current_price:,.0f}", change_pct,
        )
        return {
            "ticker":        ticker,
            "name":          info["name"],
            "current_price": round(current_price, 2),
            "prev_close":    round(prev_close, 2),
            "change":        round(change_amount, 2),
            "change_pct":    round(change_pct, 4),
            "week52_high":   round(week52_high, 2),
            "week52_low":    round(week52_low, 2),
            "trade_date":    str(trade_date),
        }
    except Exception as exc:
        log.error("[%s] 주가 수집 오류: %s", ticker, exc)
        return None


# ── 재무지표 수집 ─────────────────────────────────────────────────────────────

def collect_financial_metrics(ticker: str) -> dict:
    """네이버 금융에서 PER, PBR, EPS 수집"""
    metrics = {"per": None, "pbr": None, "eps": None}
    try:
        url  = f"https://finance.naver.com/item/main.naver?code={ticker}"
        resp = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=10)
        soup = BeautifulSoup(resp.text, "html.parser")

        def _parse(elem_id: str):
            tag = soup.find("em", id=elem_id)
            if not tag:
                return None
            val = tag.get_text(strip=True).replace(",", "").replace("N/A", "")
            try:
                return round(float(val), 2) if val else None
            except ValueError:
                return None

        metrics["per"] = _parse("_per")
        metrics["pbr"] = _parse("_pbr")
        metrics["eps"] = _parse("_eps")
        log.info("[%s] PER=%s  PBR=%s  EPS=%s", ticker, metrics["per"], metrics["pbr"], metrics["eps"])
    except Exception as exc:
        log.warning("[%s] 재무지표 수집 오류: %s", ticker, exc)
    return metrics


# ── 뉴스 수집 ─────────────────────────────────────────────────────────────────

def _strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text or "")

def collect_news(ticker: str, name: str, count: int = 5) -> list:
    if not NAVER_CLIENT_ID:
        log.info("[%s] NAVER_CLIENT_ID 미설정 — 뉴스 수집 건너뜀", ticker)
        return []

    query = urllib.parse.quote(f"{name} 주가")
    url   = (
        f"https://openapi.naver.com/v1/search/news.json"
        f"?query={query}&display={count}&sort=date"
    )
    req = urllib.request.Request(url, headers={
        "X-Naver-Client-Id":     NAVER_CLIENT_ID,
        "X-Naver-Client-Secret": NAVER_CLIENT_SECRET,
    })
    items = []
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        for item in data.get("items", []):
            items.append({
                "ticker":      ticker,
                "title":       _strip_html(item.get("title", "")),
                "link":        item.get("originallink") or item.get("link", ""),
                "description": _strip_html(item.get("description", "")),
                "pub_date":    item.get("pubDate", ""),
            })
        log.info("[%s] 뉴스 %d건 수집", ticker, len(items))
    except Exception as exc:
        log.warning("[%s] 뉴스 수집 오류: %s", ticker, exc)
    return items


# ── Supabase 저장 ─────────────────────────────────────────────────────────────

def save_to_supabase(prices: list, news_list: list) -> None:
    if prices:
        for p in prices:
            supabase.table("stock_prices").upsert(
                p, on_conflict="ticker,trade_date"
            ).execute()
        log.info("주가 %d건 저장 완료", len(prices))

    if news_list:
        tickers = list({n["ticker"] for n in news_list})
        supabase.table("stock_news").delete().in_("ticker", tickers).execute()
        supabase.table("stock_news").insert(news_list).execute()
        log.info("뉴스 %d건 저장 완료", len(news_list))


# ── 이메일 알림 ───────────────────────────────────────────────────────────────

def send_email(prices: list, news_list: list) -> None:
    if not GMAIL_USER or not GMAIL_PASSWORD:
        log.info("Gmail 설정 없음 — 이메일 발송 건너뜀")
        return

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")

    # 주가 테이블 행 생성
    rows_html = ""
    for p in prices:
        color  = "#c0392b" if p["change_pct"] >= 0 else "#2471a3"
        sign   = "▲" if p["change_pct"] >= 0 else "▼"
        rows_html += f"""
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;">{p['ticker']}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;font-weight:600;">{p['name']}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;text-align:right;">
            {p['current_price']:,.0f}원
          </td>
          <td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;text-align:right;color:{color};font-weight:600;">
            {sign} {abs(p['change_pct']):.2f}%
          </td>
        </tr>"""

    # 뉴스 섹션 생성
    news_by_ticker: dict[str, list] = {}
    for n in news_list:
        news_by_ticker.setdefault(n["ticker"], []).append(n)

    news_html = ""
    for ticker, items in news_by_ticker.items():
        name = STOCKS.get(ticker, {}).get("name", ticker)
        news_html += f"<h3 style='margin:20px 0 8px;color:#1a1a2e;'>{name} ({ticker})</h3><ul style='padding-left:20px;margin:0;'>"
        for item in items[:5]:
            news_html += (
                f'<li style="margin-bottom:6px;">'
                f'<a href="{item["link"]}" style="color:#2471a3;text-decoration:none;">'
                f'{item["title"]}</a></li>'
            )
        news_html += "</ul>"

    html = f"""<!DOCTYPE html>
<html lang="ko"><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
  max-width:600px;margin:0 auto;padding:24px;background:#f8f9fa;">
  <div style="background:#1a1a2e;color:#fff;border-radius:10px 10px 0 0;padding:20px 24px;">
    <h2 style="margin:0;font-size:20px;">📈 한국 주식 일일 리포트</h2>
    <p style="margin:4px 0 0;opacity:.7;font-size:13px;">{now_str} 기준</p>
  </div>
  <div style="background:#fff;border-radius:0 0 10px 10px;padding:24px;box-shadow:0 2px 8px rgba(0,0,0,.08);">
    <h3 style="margin:0 0 12px;color:#1a1a2e;">주가 현황</h3>
    <table style="width:100%;border-collapse:collapse;font-size:14px;">
      <thead>
        <tr style="background:#f5f5f5;">
          <th style="padding:10px 12px;text-align:left;color:#555;">종목코드</th>
          <th style="padding:10px 12px;text-align:left;color:#555;">종목명</th>
          <th style="padding:10px 12px;text-align:right;color:#555;">현재가</th>
          <th style="padding:10px 12px;text-align:right;color:#555;">등락률</th>
        </tr>
      </thead>
      <tbody>{rows_html}</tbody>
    </table>
    <hr style="border:none;border-top:1px solid #e9ecef;margin:24px 0;">
    <h3 style="margin:0 0 4px;color:#1a1a2e;">📰 주요 뉴스</h3>
    {news_html}
    <p style="margin:24px 0 0;font-size:11px;color:#aaa;">
      본 메일은 자동으로 발송되었습니다. 투자 판단의 책임은 본인에게 있습니다.
    </p>
  </div>
</body></html>"""

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"[주식 알림] {now_str} 일일 리포트"
    msg["From"]    = GMAIL_USER
    msg["To"]      = ALERT_EMAIL
    msg.attach(MIMEText(html, "html", "utf-8"))

    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465) as server:
            server.login(GMAIL_USER, GMAIL_PASSWORD)
            server.sendmail(GMAIL_USER, ALERT_EMAIL, msg.as_string())
        log.info("이메일 발송 완료 → %s", ALERT_EMAIL)
    except Exception as exc:
        log.error("이메일 발송 오류: %s", exc)


# ── 메인 ──────────────────────────────────────────────────────────────────────

def main() -> None:
    log.info("=" * 55)
    log.info("한국 주식 데이터 수집 시작  (%s)", date.today())
    log.info("=" * 55)

    all_prices: list = []
    all_news:   list = []

    for ticker, info in STOCKS.items():
        log.info("\n[%s] %s 처리 중...", ticker, info["name"])

        price_data = collect_stock_price(ticker, info)
        if price_data:
            metrics = collect_financial_metrics(ticker)
            price_data.update(metrics)
            all_prices.append(price_data)

        news = collect_news(ticker, info["name"])
        all_news.extend(news)

    save_to_supabase(all_prices, all_news)
    send_email(all_prices, all_news)

    log.info("\n✅  전체 수집 완료!")


if __name__ == "__main__":
    main()
