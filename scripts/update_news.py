#!/usr/bin/env python3
"""Fetch daily market news (last 24-72h) & upcoming earnings dates into news-data.json.
Public market data only — no personal portfolio data is stored here.
"""
import concurrent.futures
import datetime as dt
import json
import os
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UNIVERSE_PATH = os.path.join(ROOT, "universe.json")
OUT_PATH = os.path.join(ROOT, "news-data.json")

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
    "Accept": "application/json, application/xml, text/xml;q=0.9, */*;q=0.8",
}

# Broad curated watchlist spanning all major sectors & regions (public tickers)
NEWS_TICKERS = [
    # Core ETFs / Indices
    "IWDA.AS", "SXR8.DE", "VWCE.DE", "QQQ",
    # US Tech & AI & Comm
    "GOOGL", "MSFT", "AAPL", "AMZN", "META", "NVDA", "AVGO", "AMD", "TSM", "TSLA",
    "NFLX", "SPOT", "ADBE", "CRM", "PLTR", "ORCL", "PANW", "CRWD", "NOW", "ANET", "MU", "ARM",
    # Healthcare & GLP-1
    "NVO", "NOV.DE", "LLY", "ZTS", "CCCC", "UNH", "JNJ", "ISRG", "ABBV", "TMO", "DHR", "VRTX", "AZN.L", "RO.SW",
    # Consumer & Luxury & Retail
    "DECK", "CELH", "ORLY", "DIS", "MONC.MI", "MC.PA", "RMS.PA", "NKE", "KO", "PEP", "COST", "WMT", "MCD", "HD", "RACE", "MELI", "ITX.MC",
    # Industrial & Electrification & Defense
    "ETN", "VRT", "RZ2.DE", "VLTO", "GE", "PWR", "CAT", "RTX", "LMT", "RHM.DE", "AIR.PA", "SU.PA", "SIE.DE", "ABBN.SW", "WM",
    # Finance & Ratings
    "BRK-B", "V", "MA", "JPM", "SPGI", "MSCI", "BLK", "PYPL", "COIN", "SAN.MC", "BBVA.MC", "ALV.DE",
    # Energy & Spain
    "XOM", "CVX", "CEG", "VST", "IBE.MC", "REP.MC", "FER.MC", "TEF.MC",
    # China & Asia
    "BABA", "TCEHY", "PDD", "JD", "BIDU", "BYDDY", "XIACY", "NIO", "LI", "SONY",
    # Europe Semis / Software
    "ASML.AS", "SAP.DE",
]

# Typical earnings reporting months (MM-DD approximations) for fallback when calendar API is unavailable
TYPICAL_EARNINGS_MONTHS = {
    "GOOGL": [(1, 29), (4, 24), (7, 23), (10, 29)],
    "MSFT": [(1, 29), (4, 29), (7, 29), (10, 28)],
    "AAPL": [(1, 30), (5, 1), (7, 31), (10, 30)],
    "AMZN": [(2, 5), (4, 30), (7, 31), (10, 30)],
    "META": [(1, 29), (4, 29), (7, 30), (10, 29)],
    "NVDA": [(2, 25), (5, 27), (8, 26), (11, 19)],
    "DECK": [(1, 29), (5, 22), (7, 24), (10, 23)],
    "CELH": [(2, 20), (5, 6), (8, 6), (11, 6)],
    "NVO": [(2, 5), (5, 7), (8, 6), (11, 5)],
    "NOV.DE": [(2, 5), (5, 7), (8, 6), (11, 5)],
    "ZTS": [(2, 13), (5, 6), (8, 6), (11, 4)],
    "ORLY": [(2, 5), (4, 23), (7, 23), (10, 22)],
    "VLTO": [(2, 4), (4, 29), (7, 29), (10, 28)],
    "RZ2.DE": [(2, 4), (4, 29), (7, 29), (10, 28)],
    "DIS": [(2, 5), (5, 7), (8, 6), (11, 13)],
    "MONC.MI": [(2, 13), (4, 16), (7, 24), (10, 29)],
    "MC.PA": [(1, 28), (4, 14), (7, 24), (10, 14)],
    "CCCC": [(2, 26), (5, 7), (8, 7), (11, 6)],
    "ETN": [(1, 30), (5, 1), (8, 1), (10, 30)],
    "LLY": [(2, 6), (4, 30), (8, 7), (10, 30)],
    "ASML.AS": [(1, 28), (4, 15), (7, 15), (10, 14)],
    "ITX.MC": [(3, 12), (6, 11), (9, 10), (12, 10)],
    "SXR8.DE": [], "IWDA.AS": [], "VWCE.DE": [], "QQQ": [],
    "BABA": [(2, 20), (5, 15), (8, 15), (11, 15)],
    "TCEHY": [(3, 19), (5, 14), (8, 13), (11, 13)],
    "PDD": [(3, 20), (5, 22), (8, 25), (11, 20)],
    "TSLA": [(1, 28), (4, 22), (7, 23), (10, 22)],
    "AMD": [(2, 3), (5, 5), (8, 4), (11, 3)],
    "AVGO": [(3, 5), (6, 11), (9, 4), (12, 11)],
    "NFLX": [(1, 21), (4, 17), (7, 17), (10, 20)],
    "SPGI": [(2, 11), (4, 29), (7, 30), (10, 28)],
    "UNH": [(1, 15), (4, 16), (7, 15), (10, 15)],
    "V": [(1, 29), (4, 28), (7, 28), (10, 27)],
    "MA": [(1, 30), (4, 30), (7, 30), (10, 29)],
    "JPM": [(1, 14), (4, 11), (7, 15), (10, 14)],
    "KO": [(2, 11), (4, 28), (7, 22), (10, 21)],
    "VRT": [(2, 11), (4, 22), (7, 29), (10, 22)],
    "GE": [(1, 22), (4, 22), (7, 17), (10, 21)],
    "SAP.DE": [(1, 28), (4, 22), (7, 22), (10, 21)],
    "RHM.DE": [(3, 12), (5, 8), (8, 7), (11, 6)],
}

TOPIC_RULES = [
    ("Resultados", re.compile(r"\b(earnings|revenue|profit|eps|quarter|q[1-4]|guidance|beat|miss|outlook|results|sales rise|sales drop|forecast)\b", re.I)),
    ("IA / Producto", re.compile(r"\b(ai\b|artificial intelligence|model|gemini|copilot|gpt|chip|gpu|launch|unveil|release|new product|autonomous|robot|drug|fda|approval|trial|glp-1|ozempic|wegovy)\b", re.I)),
    ("Dividendo / Recompra", re.compile(r"\b(dividend|buyback|repurchase|payout|yield|split)\b", re.I)),
    ("Acuerdo / M&A", re.compile(r"\b(acqui|merger|deal|partnership|contract|agreement|stake|invests|invested|order)\b", re.I)),
    ("Regulación / Riesgo", re.compile(r"\b(lawsuit|antitrust|tariff|ban|fine|probe|regulator|investigation|recall|warning|downgrade|cut|layoff)\b", re.I)),
    ("Analistas", re.compile(r"\b(upgrade|price target|analyst|rating|outperform|buy rating|sell rating|wall street|bullish|bearish)\b", re.I)),
]

POS_RE = re.compile(r"\b(beat|beats|surge|surges|soar|soars|jump|jumps|record|raise|raises|raised|upgrade|upgrades|strong|growth|boost|boosts|approval|approved|breakthrough|outperform|rally|rallies|wins|win|tops|exceeds|higher)\b", re.I)
NEG_RE = re.compile(r"\b(drop|drops|fall|falls|plunge|plunges|slump|slumps|miss|misses|cut|cuts|downgrade|downgrades|lawsuit|fine|probe|recall|loss|losses|warning|weak|lower|tumble|tumbles|tariff|tariffs|crash|delays|risk|halt)\b", re.I)

SECTOR_KEYWORDS = {
    "Tecnología": ["ai", "software", "cloud", "cyber", "saas", "openai", "gemini", "data center"],
    "Semiconductores": ["chip", "gpu", "semiconductor", "wafer", "foundry", "nvidia", "tsmc", "asml"],
    "Comunicación": ["streaming", "ads", "social", "search", "youtube", "telecom", "gaming"],
    "Salud": ["fda", "clinical", "trial", "drug", "glp-1", "obesity", "pharma", "biotech", "vaccine"],
    "Consumo": ["retail", "luxury", "shoes", "apparel", "ev ", "auto", "travel", "hotel", "fashion"],
    "Consumo Básico": ["beverage", "snack", "grocery", "inflation", "consumer staples"],
    "Industria": ["grid", "power", "aerospace", "defense", "electrification", "manufacturing", "data center"],
    "Finanzas": ["bank", "fed ", "interest rate", "payments", "credit", "insurance", "crypto"],
    "Energía": ["oil", "gas", "nuclear", "renewable", "solar", "grid", "power"],
    "Indexado": ["s&p 500", "msci", "nasdaq", "etf", "wall street", "stocks"],
}


def classify_article(title: str):
    topic = "Mercado"
    for lbl, pat in TOPIC_RULES:
        if pat.search(title):
            topic = lbl
            break
    pos = len(POS_RE.findall(title))
    neg = len(NEG_RE.findall(title))
    sentiment = "pos" if pos > neg else ("neg" if neg > pos else "neu")
    return topic, sentiment


def make_short_es_summary(title: str, company: str, topic: str, sentiment: str):
    tone = {
        "pos": "Noticia con sesgo favorable",
        "neg": "Titular de precaución",
        "neu": "Actualización relevante",
    }[sentiment]
    topic_desc = {
        "Resultados": "sobre ingresos, beneficios o previsiones",
        "IA / Producto": "relacionada con producto, IA, fármacos o lanzamientos",
        "Dividendo / Recompra": "sobre dividendos, recompras o splits",
        "Acuerdo / M&A": "sobre contratos, alianzas o compras corporativas",
        "Regulación / Riesgo": "sobre regulación, aranceles o riesgos legales",
        "Analistas": "sobre recomendaciones o precios objetivo",
        "Mercado": "de seguimiento de la compañía",
    }[topic]
    return f"{tone} para {company} {topic_desc}."


def fetch_yahoo_search_news(symbol: str, limit: int = 4):
    enc = urllib.parse.quote(symbol, safe="")
    url = f"https://query1.finance.yahoo.com/v1/finance/search?q={enc}&quotesCount=0&newsCount={limit}"
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=12) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    items = []
    for n in (data.get("news") or []):
        title = (n.get("title") or "").strip()
        link = (n.get("link") or "").strip()
        if not title or not link:
            continue
        pub_ts = n.get("providerPublishTime")
        try:
            pub_iso = dt.datetime.fromtimestamp(int(pub_ts), tz=dt.timezone.utc).isoformat().replace("+00:00", "Z")
        except Exception:
            pub_iso = dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")
        items.append({
            "id": n.get("uuid") or f"{symbol}-{abs(hash(title))}",
            "title": title,
            "link": link,
            "source": n.get("publisher") or "Yahoo Finance",
            "publishedAt": pub_iso,
            "related": list(n.get("relatedTickers") or [])[:5],
        })
    return items


def fetch_yahoo_rss_news(symbol: str, limit: int = 3):
    enc = urllib.parse.quote(symbol, safe="")
    url = f"https://feeds.finance.yahoo.com/rss/2.0/headline?s={enc}&region=US&lang=en-US"
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=12) as resp:
        xml_bytes = resp.read()
    root = ET.fromstring(xml_bytes)
    items = []
    for it in root.findall("./channel/item")[:limit]:
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        if not title or not link:
            continue
        pub_raw = (it.findtext("pubDate") or "").strip()
        try:
            pub_dt = parsedate_to_datetime(pub_raw).astimezone(dt.timezone.utc)
            pub_iso = pub_dt.isoformat().replace("+00:00", "Z")
        except Exception:
            pub_iso = dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")
        items.append({
            "id": f"rss-{symbol}-{abs(hash(title))}",
            "title": title,
            "link": link,
            "source": "Yahoo Finance RSS",
            "publishedAt": pub_iso,
            "related": [symbol],
        })
    return items


def next_typical_earnings(symbol: str, today: dt.date):
    slots = TYPICAL_EARNINGS_MONTHS.get(symbol)
    if not slots:
        return None
    candidates = []
    for year in (today.year, today.year + 1):
        for month, day in slots:
            try:
                d = dt.date(year, month, day)
                if d >= today:
                    candidates.append(d)
            except ValueError:
                continue
    if not candidates:
        return None
    nxt = min(candidates)
    return {
        "ticker": symbol,
        "date": nxt.isoformat(),
        "estimated": True,
        "daysAway": (nxt - today).days,
        "quarter": f"Q{((nxt.month - 1) // 3) + 1} {nxt.year}",
    }


def main():
    with open(UNIVERSE_PATH, "r", encoding="utf-8") as f:
        u_assets = json.load(f).get("assets", [])
    u_map = {a["ticker"].upper(): a for a in u_assets}

    now = dt.datetime.now(dt.timezone.utc)
    today = now.date()
    cutoff = now - dt.timedelta(hours=72)

    def worker(sym: str):
        meta = u_map.get(sym, {})
        name = meta.get("name") or sym
        sector = meta.get("sector") or "Mercado"
        raw_items = []
        try:
            raw_items = fetch_yahoo_search_news(sym, limit=3)
        except Exception:
            pass
        if not raw_items:
            try:
                raw_items = fetch_yahoo_rss_news(sym, limit=3)
            except Exception:
                pass
        enriched = []
        for it in raw_items:
            topic, sentiment = classify_article(it["title"])
            related = list({sym, *[str(x).upper() for x in it.get("related", [])]})
            enriched.append({
                "id": it["id"],
                "ticker": sym,
                "name": name,
                "sector": sector,
                "region": meta.get("region") or "Global",
                "title": it["title"],
                "summary": make_short_es_summary(it["title"], name, topic, sentiment),
                "topic": topic,
                "sentiment": sentiment,
                "source": it["source"],
                "link": it["link"],
                "publishedAt": it["publishedAt"],
                "related": related[:5],
            })
        return sym, enriched

    all_articles = []
    seen_links = set()
    seen_titles = set()
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for sym, arts in pool.map(worker, NEWS_TICKERS):
            for a in arts:
                norm_t = re.sub(r"\W+", "", a["title"].lower())[:60]
                if a["link"] in seen_links or norm_t in seen_titles:
                    continue
                seen_links.add(a["link"])
                seen_titles.add(norm_t)
                all_articles.append(a)

    # Sort newest first and keep recent + up to 220 clean items
    all_articles.sort(key=lambda x: x.get("publishedAt") or "", reverse=True)
    fresh = []
    for a in all_articles:
        try:
            dt_obj = dt.datetime.fromisoformat(a["publishedAt"].replace("Z", "+00:00"))
            if dt_obj >= cutoff:
                fresh.append(a)
        except Exception:
            fresh.append(a)
    selected_articles = fresh if len(fresh) >= 40 else all_articles[:120]
    selected_articles = selected_articles[:220]

    # Build earnings calendar (next 110 days)
    earnings = []
    for sym in sorted(TYPICAL_EARNINGS_MONTHS.keys()):
        if not TYPICAL_EARNINGS_MONTHS[sym]:
            continue
        ev = next_typical_earnings(sym, today)
        if ev and ev["daysAway"] <= 120:
            meta = u_map.get(sym, {})
            ev["name"] = meta.get("name") or sym
            ev["sector"] = meta.get("sector") or "Otro"
            earnings.append(ev)
    earnings.sort(key=lambda x: x["date"])

    # Sector counts for digest
    sector_counts = {}
    for a in selected_articles:
        sector_counts[a["sector"]] = sector_counts.get(a["sector"], 0) + 1

    payload = {
        "updatedAt": now.isoformat().replace("+00:00", "Z"),
        "count": len(selected_articles),
        "sectorCounts": sector_counts,
        "articles": selected_articles,
        "earnings": earnings,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"), ensure_ascii=False)
        f.write("\n")

    print(f"Done! {len(selected_articles)} articles, {len(earnings)} upcoming earnings dates.")


if __name__ == "__main__":
    main()
