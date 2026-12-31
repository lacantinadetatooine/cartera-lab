#!/usr/bin/env python3
"""Fetch 2Y weekly market history, FX rates, and metrics from Yahoo Finance into market-data.json."""
import datetime as dt
import json
import math
import os
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UNIVERSE_PATH = os.path.join(ROOT, "universe.json")
OUT_PATH = os.path.join(ROOT, "market-data.json")

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
    "Accept": "application/json",
}


def fetch_chart(symbol: str, range_str: str = "2y", interval: str = "1wk"):
    enc = urllib.parse.quote(symbol, safe="")
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{enc}?range={range_str}&interval={interval}&events=div"
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    result = (data.get("chart") or {}).get("result") or []
    if not result:
        return None
    return result[0]


def pct_return(current: float, base: float):
    if base and base > 0 and current is not None:
        return round((current / base - 1.0) * 100.0, 2)
    return None


def find_price_at_or_before(points, target_ts: int):
    best = None
    for ts, close in points:
        if ts <= target_ts:
            best = close
        else:
            break
    return best if best is not None else (points[0][1] if points else None)


def compute_stats(points, current_price: float, meta: dict):
    if not points:
        return {}
    closes = [p[1] for p in points]
    now_ts = points[-1][0]
    now_dt = dt.datetime.fromtimestamp(now_ts, tz=dt.timezone.utc)
    jan1_ts = int(dt.datetime(now_dt.year, 1, 1, tzinfo=dt.timezone.utc).timestamp())

    p_1m = find_price_at_or_before(points, now_ts - 30 * 86400)
    p_3m = find_price_at_or_before(points, now_ts - 91 * 86400)
    p_6m = find_price_at_or_before(points, now_ts - 182 * 86400)
    p_1y = find_price_at_or_before(points, now_ts - 365 * 86400)
    p_ytd = find_price_at_or_before(points, jan1_ts)
    p_2y = points[0][1]

    prev_close = meta.get("previousClose")
    if (not isinstance(prev_close, (int, float)) or prev_close <= 0) and len(closes) >= 2:
        # Use previous trading day close (avoid chartPreviousClose which is 2y ago)
        prev_close = closes[-2]
    day_change = pct_return(current_price, prev_close) if isinstance(prev_close, (int, float)) and prev_close > 0 else None

    # Weekly returns for annualized volatility (last 52 weeks)
    one_year_closes = [c for ts, c in points if ts >= now_ts - 365 * 86400]
    if len(one_year_closes) < 8:
        one_year_closes = closes
    rets = []
    for i in range(1, len(one_year_closes)):
        prev_c, cur_c = one_year_closes[i - 1], one_year_closes[i]
        if prev_c > 0:
            rets.append((cur_c / prev_c) - 1.0)
    vol_1y = None
    if len(rets) >= 4:
        mean_r = sum(rets) / len(rets)
        var = sum((r - mean_r) ** 2 for r in rets) / (len(rets) - 1)
        vol_1y = round(math.sqrt(var) * math.sqrt(52) * 100.0, 2)

    # Max drawdown (1Y) & Drawdown from 52W high
    peak = 0.0
    max_dd = 0.0
    for c in one_year_closes:
        if c > peak:
            peak = c
        if peak > 0:
            dd = (c / peak - 1.0) * 100.0
            if dd < max_dd:
                max_dd = dd
    high_52w = max(one_year_closes) if one_year_closes else current_price
    low_52w = min(one_year_closes) if one_year_closes else current_price
    from_high = pct_return(current_price, high_52w)

    return {
        "r1m": pct_return(current_price, p_1m),
        "r3m": pct_return(current_price, p_3m),
        "r6m": pct_return(current_price, p_6m),
        "ytd": pct_return(current_price, p_ytd),
        "r1y": pct_return(current_price, p_1y),
        "r2y": pct_return(current_price, p_2y),
        "day": day_change,
        "vol1y": vol_1y,
        "maxDd1y": round(max_dd, 2),
        "fromHigh52w": from_high,
        "high52w": round(high_52w, 3),
        "low52w": round(low_52w, 3),
    }


def extract_points(result_obj):
    timestamps = result_obj.get("timestamp") or []
    quote_block = ((result_obj.get("indicators") or {}).get("quote") or [{}])[0]
    closes = quote_block.get("close") or []
    points = []
    for ts, c in zip(timestamps, closes):
        if isinstance(ts, (int, float)) and isinstance(c, (int, float)) and c > 0:
            points.append((int(ts), round(float(c), 4)))
    return points


def week_key(ts: int) -> str:
    # Friday/week bucket ISO YYYY-MM-DD (Monday start)
    d = dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).date()
    monday = d - dt.timedelta(days=d.weekday())
    return monday.isoformat()


EU_FALLBACK_SUFFIXES = (".DE", ".F", ".AS", ".PA", ".MC", ".MI", ".CO", ".L")


def fetch_chart_with_fallback(symbol: str, range_str: str = "2y", interval: str = "1d"):
    """Try exact symbol; if a European secondary ticker isn't found on Yahoo, probe common EU suffixes."""
    try:
        res = fetch_chart(symbol, range_str=range_str, interval=interval)
        if res:
            return res, symbol
    except Exception:
        pass
    # If symbol ends with .DE, also try Frankfurt .F (and vice-versa)
    candidates = []
    if symbol.endswith(".DE"):
        candidates.append(symbol[:-3] + ".F")
    elif symbol.endswith(".F"):
        candidates.append(symbol[:-2] + ".DE")
    elif "." not in symbol and "=" not in symbol and "^" not in symbol:
        candidates.extend([symbol + s for s in EU_FALLBACK_SUFFIXES])
    for cand in candidates:
        try:
            res = fetch_chart(cand, range_str=range_str, interval=interval)
            if res:
                print(f"FALLBACK {symbol} -> {cand}")
                return res, cand
        except Exception:
            continue
    return None, symbol


def main():
    with open(UNIVERSE_PATH, "r", encoding="utf-8") as f:
        universe = json.load(f)

    previous = {}
    if os.path.exists(OUT_PATH):
        try:
            with open(OUT_PATH, "r", encoding="utf-8") as f:
                previous = json.load(f) or {}
        except Exception:
            previous = {}

    fx_rates = dict(previous.get("fx") or {"EUR": 1.0, "USD": 1.08, "GBP": 0.85, "CHF": 0.94, "DKK": 7.46, "JPY": 165.0})
    fx_rates["EUR"] = 1.0

    for fx_sym in universe.get("fx", []):
        try:
            res = fetch_chart(fx_sym, range_str="5d", interval="1d")
            if res:
                meta = res.get("meta") or {}
                price = meta.get("regularMarketPrice")
                target = fx_sym.replace("EUR", "").replace("=X", "").upper()
                if isinstance(price, (int, float)) and price > 0:
                    fx_rates[target] = round(float(price), 5)
                    print(f"FX {fx_sym}: {price}")
        except Exception as exc:
            print(f"FX ERR {fx_sym}: {exc}")
        time.sleep(0.2)

    prev_assets = previous.get("assets") or {}
    assets_out = dict(prev_assets)

    all_symbols = []
    seen = set()
    for a in universe.get("assets", []):
        sym = a["ticker"].upper()
        if sym not in seen:
            seen.add(sym)
            all_symbols.append(sym)
    for b in universe.get("benchmarks", []):
        sym = b.upper()
        if sym not in seen:
            seen.add(sym)
            all_symbols.append(sym)

    ok = 0
    failed = []
    for sym in all_symbols:
        try:
            res, actual_sym = fetch_chart_with_fallback(sym, range_str="2y", interval="1d")
            if not res:
                failed.append(sym)
                print(f"SKIP {sym}: no result")
                continue
            meta = res.get("meta") or {}
            points = extract_points(res)
            price = meta.get("regularMarketPrice")
            if not isinstance(price, (int, float)) or price <= 0:
                price = points[-1][1] if points else None
            if not price or not points:
                failed.append(sym)
                print(f"SKIP {sym}: no price")
                continue

            raw_currency = meta.get("currency") or ""
            is_pence = raw_currency in ("GBp", "GBX") or raw_currency.upper() == "GBX"
            scale = 0.01 if is_pence else 1.0
            norm_currency = "GBP" if is_pence else raw_currency.upper()

            if is_pence:
                points = [(ts, round(c * scale, 4)) for ts, c in points]
                price = float(price) * scale

            # Downsample daily closes into weekly buckets while preserving exact latest price & daily stats
            now_ts = int(meta.get("regularMarketTime") or points[-1][0])
            series_map = {}
            for ts, c in points:
                series_map[week_key(ts)] = c
            series_map[week_key(now_ts)] = round(float(price), 4)
            ordered_dates = sorted(series_map.keys())
            series = [[d, series_map[d]] for d in ordered_dates[-108:]]

            # Compute weekly-sampled points for consistent annualized volatility
            weekly_points = []
            for d in ordered_dates:
                dt_obj = dt.datetime.fromisoformat(d).replace(tzinfo=dt.timezone.utc)
                weekly_points.append((int(dt_obj.timestamp()), series_map[d]))
            meta_scaled = dict(meta)
            if is_pence and isinstance(meta_scaled.get("previousClose"), (int, float)):
                meta_scaled["previousClose"] = meta_scaled["previousClose"] * scale
            stats = compute_stats(points, float(price), meta_scaled)
            # Use weekly volatility for cleaner noise filtering
            one_year_w = [c for ts, c in weekly_points if ts >= weekly_points[-1][0] - 365 * 86400]
            if len(one_year_w) >= 8:
                wrets = [(one_year_w[i] / one_year_w[i - 1]) - 1.0 for i in range(1, len(one_year_w)) if one_year_w[i - 1] > 0]
                if len(wrets) >= 4:
                    mean_r = sum(wrets) / len(wrets)
                    var = sum((r - mean_r) ** 2 for r in wrets) / (len(wrets) - 1)
                    stats["vol1y"] = round(math.sqrt(var) * math.sqrt(52) * 100.0, 2)
            assets_out[sym] = {
                "price": round(float(price), 4),
                "currency": norm_currency,
                "exchange": meta.get("exchangeName") or "",
                "stats": stats,
                "series": series,
            }
            ok += 1
            print(f"OK {sym}: {price} {meta.get('currency')} (1Y={stats.get('r1y')}%)")
        except Exception as exc:
            failed.append(sym)
            print(f"ERR {sym}: {exc}")
        time.sleep(0.08)

    now = dt.datetime.now(dt.timezone.utc)
    payload = {
        "updatedAt": now.isoformat().replace("+00:00", "Z"),
        "count": len(assets_out),
        "fx": fx_rates,
        "assets": assets_out,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"), ensure_ascii=False)
        f.write("\n")

    print(f"Done! {ok} updated, {len(failed)} failed: {failed}")


if __name__ == "__main__":
    main()
