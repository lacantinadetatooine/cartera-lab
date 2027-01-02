/* =================================================================
   CarteraLab — Portfolio Analytics, Company Comparator & Discovery
   ================================================================= */
(function () {
  "use strict";

  const STORAGE_KEY = "carteralab_state_v1";
  const COLORS = window.CLCharts.PALETTE;

  const BENCHMARKS = [
    { ticker: "ALL", name: "Todos los ETFs" },
    { ticker: "IWDA.AS", name: "MSCI World", color: "#94A3B8" },
    { ticker: "SXR8.DE", name: "S&P 500", color: "#F59E0B" },
    { ticker: "QQQ", name: "Nasdaq 100", color: "#AF52DE" }
  ];

  // Public corporate actions (reverse/forward splits often omitted by broker CSV exports)
  const KNOWN_CORPORATE_SPLITS = {
    "NKLAQ": { date: "2024-06-24", ratio: 1 / 30, label: "30 → 1", note: "Reverse split automático 1:30" }
  };

  const EU_SUFFIXES = [".DE", ".F", ".AS", ".PA", ".MC", ".MI", ".CO", ".L"];

  // Public ISIN -> Yahoo Finance ticker mapping (used by Trade Republic / Trading 212 / EU brokers)
  const ISIN_TO_TICKER = {
    "IT0004965148": "MONC.MI",
    "IE00B5BMR087": "SXR8.DE",
    "IE00B4L5Y983": "IWDA.AS",
    "IE00BK5BQT80": "VWCE.DE",
    "IE00B3WJKG14": "QDVE.DE",
    "IE00B579F325": "SGLD.MI",
    "LU0908500753": "MEUD.PA",
    "DK0062498333": "NOV.DE",
    "US92338C1036": "RZ2.DE",
    "US6701002056": "NVO",
    "US02079K3059": "GOOGL",
    "US5949181045": "MSFT",
    "US2435371073": "DECK",
    "US15118V2079": "CELH",
    "US98978V1035": "ZTS",
    "US67103H1077": "ORLY",
    "US12529R1077": "CCCC",
    "US2546871060": "DIS",
    "US6541061031": "NKE",
    "US7170811035": "PFE",
    "US0378331005": "AAPL",
    "US0231351067": "AMZN",
    "US67066G1040": "NVDA",
    "US30303M1027": "META",
    "US88160R1014": "TSLA",
    "US2780581022": "ETN",
    "US01609W1027": "BABA",
    "US88032Q1094": "TCEHY",
    "NL0010273215": "ASML.AS",
    "FR0000121014": "MC.PA",
    "FR0000120321": "OR.PA",
    "FR0000052292": "RMS.PA",
    "ES0148396007": "ITX.MC",
    "ES0144580Y14": "IBE.MC",
    "ES0113900J37": "SAN.MC",
    "ES0113211835": "BBVA.MC",
    "DE0007164600": "SAP.DE",
    "DE0007236101": "SIE.DE",
    "DE0008404005": "ALV.DE",
    "DE0007030009": "RHM.DE"
  };

  function resolveTickerAlias(ticker, currency = "") {
    const t = String(ticker || "").toUpperCase().trim();
    const c = String(currency || "").toUpperCase().trim();
    if (ISIN_TO_TICKER[t]) {
      if (t === "US92338C1036" && c === "USD") return "VLTO";
      return ISIN_TO_TICKER[t];
    }
    if (t === "BRK.B" || t === "BRKB") return "BRK-B";
    if (t === "RZ2" && (!c || c === "EUR")) return "RZ2.DE";
    if (t === "RZ2") return "VLTO";
    // Restore European Veralto trades that were earlier mapped to VLTO while priced in EUR
    if (t === "VLTO" && c === "EUR") return "RZ2.DE";
    if (t === "NOV" && (!c || c === "EUR")) return "NOV.DE";
    if (t === "MMC") return "MRSH";
    if (t === "ROG.SW") return "RO.SW";
    if (t === "ABB.SW") return "ABBN.SW";
    return t;
  }

  function migrateStateTrades() {
    if (!Array.isArray(state.trades) || !state.trades.length) return false;
    let changed = false;
    state.trades.forEach((tr) => {
      const nextSym = resolveTickerAlias(tr.ticker, tr.currency);
      if (nextSym !== tr.ticker) {
        tr.ticker = nextSym;
        changed = true;
      }
    });
    // Auto-apply well-known corporate splits if pre-split trades exist without a split entry
    // Also handles trades previously imported with fallback date if share ratio matches the split exactly
    Object.entries(KNOWN_CORPORATE_SPLITS).forEach(([sym, info]) => {
      const symTrades = state.trades.filter((t) => String(t.ticker || "").toUpperCase() === sym);
      if (!symTrades.length || symTrades.some((t) => t.side === "split")) return;
      const hasPre = symTrades.some((t) => t.side === "buy" && (t.date || "") <= info.date);
      const hasPostSell = symTrades.some((t) => t.side === "sell" && (t.date || "") > info.date);
      const buySh = symTrades.filter((t) => t.side === "buy").reduce((s, t) => s + (Number(t.shares) || 0), 0);
      const sellSh = symTrades.filter((t) => t.side === "sell").reduce((s, t) => s + (Number(t.shares) || 0), 0);
      const ratioMatch = buySh > 0 && sellSh > 0 && Math.abs(buySh * info.ratio - sellSh) < 1e-3;
      if ((hasPre && hasPostSell) || ratioMatch) {
        state.trades.push({
          id: `auto-split-${sym}`,
          side: "split",
          ticker: sym,
          date: info.date,
          shares: info.ratio,
          ratio: info.ratio,
          splitLabel: info.label,
          price: 0,
          currency: "USD",
          fee: 0,
          note: info.note
        });
        changed = true;
      }
    });
    if (changed) saveState();
    return changed;
  }

  const SECTOR_COLORS = {
    "Tecnología": "#0A84FF",
    "Semiconductores": "#5856D6",
    "Comunicación": "#AF52DE",
    "Consumo": "#FF9500",
    "Consumo Básico": "#F59E0B",
    "Finanzas": "#0891B2",
    "Salud": "#10B981",
    "Industria": "#64748B",
    "Energía": "#EAB308",
    "Indexado": "#34C759",
    "Defensivo": "#D97706",
    "Otro": "#94A3B8"
  };

  // Fallback synthetic baseline ONLY if market-data.json hasn't loaded yet
  const FALLBACK_BASE_PRICES = {
    "IWDA.AS": [99.4, "EUR", 16, 14], "VWCE.DE": [132.5, "EUR", 15, 13], "SXR8.DE": [612.0, "EUR", 19, 15],
    "CSPX.AS": [648.0, "USD", 19, 15], "QDVE.DE": [33.2, "EUR", 26, 25], "EUNL.DE": [101.2, "EUR", 16, 14],
    "MEUD.PA": [244.0, "EUR", 9, 14], "SGLD.MI": [268.0, "EUR", 24, 15], "AAPL": [242.0, "USD", 18, 22],
    "MSFT": [448.0, "USD", 21, 20], "GOOGL": [194.0, "USD", 26, 24], "AMZN": [219.0, "USD", 28, 26],
    "NVDA": [146.0, "USD", 48, 42], "META": [618.0, "USD", 34, 30], "TSLA": [388.0, "USD", 36, 56],
    "AVGO": [224.0, "USD", 42, 34], "AMD": [138.0, "USD", 8, 41], "TSM": [206.0, "USD", 38, 32],
    "ASML.AS": [725.0, "EUR", 11, 31], "PLTR": [76.0, "USD", 78, 54], "NFLX": [925.0, "USD", 44, 29],
    "SPOT": [468.0, "USD", 56, 35], "ADBE": [462.0, "USD", -6, 29], "CRM": [336.0, "USD", 22, 27],
    "SAP.DE": [238.0, "EUR", 31, 21], "UBER": [69.0, "USD", 12, 36], "ABNB": [138.0, "USD", 4, 31],
    "BKNG": [4980.0, "USD", 27, 23], "DIS": [112.0, "USD", 14, 26], "CELH": [31.5, "USD", -24, 52],
    "NKE": [78.0, "USD", -14, 28], "KO": [64.5, "USD", 10, 12], "COST": [938.0, "USD", 26, 17],
    "MCD": [298.0, "USD", 7, 15], "PG": [171.0, "USD", 9, 12], "MC.PA": [645.0, "EUR", -5, 25],
    "RMS.PA": [2290.0, "EUR", 16, 21], "ITX.MC": [51.2, "EUR", 24, 19], "IBE.MC": [13.9, "EUR", 19, 14],
    "SAN.MC": [4.95, "EUR", 27, 23], "BBVA.MC": [10.4, "EUR", 21, 24], "TEF.MC": [4.22, "EUR", 11, 16],
    "REP.MC": [12.1, "EUR", -4, 22], "BRK-B": [468.0, "USD", 22, 13], "V": [318.0, "USD", 19, 15],
    "MA": [532.0, "USD", 20, 16], "JPM": [244.0, "USD", 28, 20], "PYPL": [88.0, "USD", 25, 32],
    "ALV.DE": [301.0, "EUR", 22, 14], "NVO": [96.0, "USD", -10, 29], "NOVO-B.CO": [685.0, "DKK", -10, 29],
    "LLY": [798.0, "USD", 26, 27], "JNJ": [151.0, "USD", 3, 13], "ISRG": [538.0, "USD", 34, 24],
    "AIR.PA": [158.0, "EUR", 14, 22], "RHM.DE": [642.0, "EUR", 62, 37], "SIE.DE": [194.0, "EUR", 18, 20],
    "SU.PA": [246.0, "EUR", 28, 22], "SONY": [22.4, "USD", 18, 24], "XOM": [112.0, "USD", 8, 19],
    "NEE": [74.0, "USD", 17, 21], "MSTR": [345.0, "USD", 92, 68], "QQQ": [524.0, "USD", 22, 20]
  };

  const DEFAULT_TRADES = [
    { id: "d1", side: "buy", ticker: "IWDA.AS", date: "2024-03-14", shares: 48, price: 88.20, currency: "EUR", fee: 0, note: "Aportación base indexada (demo)" },
    { id: "d2", side: "buy", ticker: "IWDA.AS", date: "2025-01-20", shares: 22, price: 96.40, currency: "EUR", fee: 0, note: "Aportación periódica (demo)" },
    { id: "d3", side: "buy", ticker: "MSFT", date: "2024-05-08", shares: 6, price: 408.00, currency: "USD", fee: 1, note: "Core tech (demo)" },
    { id: "d4", side: "buy", ticker: "GOOGL", date: "2024-08-19", shares: 16, price: 166.50, currency: "USD", fee: 1, note: "Rebajas de verano (demo)" },
    { id: "d5", side: "buy", ticker: "NVDA", date: "2024-06-12", shares: 15, price: 121.00, currency: "USD", fee: 1, note: "Apuesta IA (demo)" },
    { id: "d6", side: "buy", ticker: "ITX.MC", date: "2024-09-10", shares: 42, price: 46.80, currency: "EUR", fee: 2, note: "Producto nacional (demo)" },
    { id: "d7", side: "buy", ticker: "NVO", date: "2025-03-04", shares: 14, price: 84.50, currency: "USD", fee: 1, note: "Salud GLP-1 (demo)" },
    { id: "d8", side: "buy", ticker: "MC.PA", date: "2025-02-11", shares: 2, price: 688.00, currency: "EUR", fee: 2, note: "Lujo europeo (demo)" },
    { id: "d9", side: "buy", ticker: "KO", date: "2024-11-18", shares: 18, price: 61.90, currency: "USD", fee: 1, note: "Dividendo tranquilo (demo)" }
  ];

  // State
  let universe = [];
  let universeMap = {};
  let market = { updatedAt: null, fx: { EUR: 1, USD: 1.08, GBP: 0.85, CHF: 0.94, DKK: 7.46, JPY: 165 }, assets: {}, isLive: false };
  let state = loadState();
  let currentTab = "portfolio";
  let portRange = "1y";
  let portMode = "pct"; // 'pct' | 'value'
  let portBench = "ALL";
  let donutMode = "holding"; // 'holding' | 'sector' | 'region' | 'type' | 'currency'
  let holdingsSort = "value";
  let compareRange = "1y";
  let compareAmount = 1000;
  let discoverFilters = { q: "", sector: "Todos", region: "Todas", style: "Todos", sort: "match", hideOwned: false, onlyWatch: false };
  let tradeFilters = { side: "all", q: "", ticker: "Todos", source: "Todos", from: "", to: "", sort: "date_desc" };
  let previewFilters = { side: "all", q: "" };
  let pendingScreenshots = [];
  let lastDeletedTrade = null;
  let newsData = { updatedAt: null, articles: [], earnings: [], sectorCounts: {}, isLive: false };
  let newsFilters = { scope: "sectors", topic: "Todas", q: "", earningsScope: "mine" };
  let alertBannerDismissed = false;
  let toastTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          trades: Array.isArray(parsed.trades) ? parsed.trades : [],
          watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : ["ASML.AS", "BRK-B", "LLY"],
          compareTickers: Array.isArray(parsed.compareTickers) && parsed.compareTickers.length ? parsed.compareTickers : ["MSFT", "GOOGL", "NVDA", "IWDA.AS"],
          cashEur: Number.isFinite(parsed.cashEur) ? parsed.cashEur : 0,
          displayCurrency: parsed.displayCurrency === "USD" ? "USD" : "EUR",
          theme: parsed.theme || "auto",
          privacy: !!parsed.privacy,
          isDemo: !!parsed.isDemo,
          customAssets: parsed.customAssets || {},
          alertSettings: {
            enabled: parsed.alertSettings?.enabled !== false,
            defaultThreshold: Number(parsed.alertSettings?.defaultThreshold) || 5,
            perTicker: parsed.alertSettings?.perTicker || {},
            mutedTickers: Array.isArray(parsed.alertSettings?.mutedTickers) ? parsed.alertSettings.mutedTickers : [],
            notifiedMap: parsed.alertSettings?.notifiedMap || {}
          },
          customEarnings: parsed.customEarnings || {}
        };
      }
    } catch (_) {}
    return {
      trades: DEFAULT_TRADES.map((t) => ({ ...t })),
      watchlist: ["ASML.AS", "BRK-B", "LLY", "RHM.DE"],
      compareTickers: ["MSFT", "GOOGL", "NVDA", "IWDA.AS"],
      cashEur: 1200,
      displayCurrency: "EUR",
      theme: "auto",
      privacy: false,
      isDemo: true,
      customAssets: {},
      alertSettings: {
        enabled: true,
        defaultThreshold: 5,
        perTicker: { "CCCC": 10 },
        mutedTickers: [],
        notifiedMap: {}
      },
      customEarnings: {}
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Deterministic pseudo-random series generator for offline/fallback preview
  function seededRand(seedStr) {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return () => {
      h += h << 13; h ^= h >>> 7; h += h << 3; h ^= h >>> 17; h += h << 5;
      return ((h >>> 0) % 10000) / 10000;
    };
  }

  function buildFallbackMarket() {
    const assets = {};
    const weeks = 105;
    const now = new Date();
    const dates = [];
    for (let i = weeks - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setUTCDate(d.getUTCDate() - i * 7);
      const day = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() - (day - 1));
      dates.push(d.toISOString().slice(0, 10));
    }
    Object.entries(FALLBACK_BASE_PRICES).forEach(([sym, [price, cur, ret1y, vol]]) => {
      const rng = seededRand(sym);
      const weeklyDrift = Math.pow(1 + ret1y / 100, 1 / 52) - 1;
      const weeklyVol = (vol / 100) / Math.sqrt(52);
      const values = [1];
      for (let i = 1; i < weeks; i++) {
        const z = (rng() + rng() + rng() - 1.5) * 1.45;
        values.push(values[i - 1] * Math.max(0.75, 1 + weeklyDrift + z * weeklyVol));
      }
      const scale = price / values[values.length - 1];
      const series = dates.map((d, i) => [d, Number((values[i] * scale).toFixed(3))]);
      const p1m = series[Math.max(0, weeks - 5)][1];
      const p3m = series[Math.max(0, weeks - 14)][1];
      const p6m = series[Math.max(0, weeks - 27)][1];
      const p1y = series[Math.max(0, weeks - 53)][1];
      const p2y = series[0][1];
      const y1 = series.slice(-52).map((p) => p[1]);
      let peak = 0, maxDd = 0;
      y1.forEach((v) => { if (v > peak) peak = v; const dd = (v / peak - 1) * 100; if (dd < maxDd) maxDd = dd; });
      const high52 = Math.max(...y1);
      const low52 = Math.min(...y1);
      assets[sym] = {
        price,
        currency: cur,
        exchange: "SIM",
        stats: {
          r1m: round2((price / p1m - 1) * 100),
          r3m: round2((price / p3m - 1) * 100),
          r6m: round2((price / p6m - 1) * 100),
          ytd: round2((price / p1y - 1) * 90),
          r1y: round2((price / p1y - 1) * 100),
          r2y: round2((price / p2y - 1) * 100),
          day: round2((rng() - 0.45) * 2.8),
          vol1y: vol,
          maxDd1y: round2(maxDd),
          fromHigh52w: round2((price / high52 - 1) * 100),
          high52w: round2(high52),
          low52w: round2(low52)
        },
        series
      };
    });
    return {
      updatedAt: null,
      fx: { EUR: 1, USD: 1.08, GBP: 0.85, CHF: 0.94, DKK: 7.46, JPY: 165 },
      assets,
      isLive: false
    };
  }

  function round2(n) {
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  function fxToEur(amount, currency) {
    const rawCur = String(currency || "EUR").trim();
    if (rawCur === "GBp" || rawCur.toUpperCase() === "GBX") {
      const gbpRate = market.fx.GBP || 0.85;
      return (amount / 100) / gbpRate;
    }
    const cur = rawCur.toUpperCase();
    if (cur === "EUR") return amount;
    const rate = market.fx[cur];
    if (!rate || rate <= 0) return amount;
    return amount / rate;
  }

  function eurToDisplay(amountEur) {
    if (state.displayCurrency === "USD") {
      return amountEur * (market.fx.USD || 1.08);
    }
    return amountEur;
  }

  function toDisplayFromCurrency(amount, currency) {
    return eurToDisplay(fxToEur(amount, currency));
  }

  function fmtMoney(val, currency = state.displayCurrency, opts = {}) {
    if (!Number.isFinite(val)) return "—";
    const sign = opts.signed && val > 0 ? "+" : "";
    const decimals = opts.decimals !== undefined ? opts.decimals : (Math.abs(val) >= 1000 ? 0 : 2);
    const formatted = new Intl.NumberFormat("es-ES", {
      style: "currency",
      currency: currency || "EUR",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(val);
    return sign + formatted;
  }

  function fmtPct(val, signed = true, dec = 1) {
    if (!Number.isFinite(val)) return "—";
    const s = signed && val > 0 ? "+" : "";
    return `${s}${val.toFixed(dec)}%`;
  }

  function fmtDateShort(iso, full = false) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    if (full) return `${d} ${months[(m || 1) - 1]} ${y}`;
    return `${months[(m || 1) - 1]} ${String(y).slice(2)}`;
  }

  function avatarColor(ticker) {
    let h = 0;
    for (let i = 0; i < ticker.length; i++) h = (h * 31 + ticker.charCodeAt(i)) % COLORS.length;
    return COLORS[h];
  }

  function getAssetMeta(ticker) {
    const sym = resolveTickerAlias(ticker);
    if (universeMap[sym]) return universeMap[sym];
    if (state.customAssets && state.customAssets[sym]) return state.customAssets[sym];
    const b = BENCHMARKS.find((x) => x.ticker === sym && x.ticker !== "ALL");
    if (b) return { ticker: sym, name: b.name, type: "ETF", sector: "Indexado", region: "Global", country: "Global", currency: (market.assets[sym]?.currency || "USD"), style: ["Core"], divYield: 0, pe: null, marketCap: "ETF", tagline: "Índice de referencia.", risk: "Riesgo de mercado general." };
    return {
      ticker: sym,
      name: sym,
      type: "Acción",
      sector: "Otro",
      region: "Global",
      country: "—",
      currency: market.assets[sym]?.currency || "EUR",
      style: ["Personal"],
      divYield: 0,
      pe: null,
      marketCap: "—",
      tagline: "Activo añadido manualmente a tu cartera.",
      risk: "Añade su precio manualmente si no está en el radar automático."
    };
  }

  function getMarketQuote(ticker) {
    const sym = resolveTickerAlias(ticker);
    if (market.assets[sym]) return market.assets[sym];
    // Secondary exchange fallback (e.g. Xetra .DE / Frankfurt .F / Euronext .AS/.PA)
    if (!sym.includes(".")) {
      for (const sfx of EU_SUFFIXES) {
        if (market.assets[sym + sfx]) return market.assets[sym + sfx];
      }
    } else if (sym.endsWith(".DE") && market.assets[sym.slice(0, -3) + ".F"]) {
      return market.assets[sym.slice(0, -3) + ".F"];
    } else if (sym.endsWith(".F") && market.assets[sym.slice(0, -2) + ".DE"]) {
      return market.assets[sym.slice(0, -2) + ".DE"];
    }
    const c = state.customAssets?.[sym];
    if (c && Number.isFinite(c.manualPrice) && c.manualPrice > 0) {
      return { price: c.manualPrice, currency: c.currency || "EUR", stats: {}, series: [] };
    }
    return null;
  }

  function allKnownAssets() {
    const list = [...universe];
    Object.values(state.customAssets || {}).forEach((ca) => {
      if (!universeMap[ca.ticker]) list.push(ca);
    });
    return list;
  }

  // Compute holdings from trades using weighted average cost
  function computePortfolio() {
    // Sort chronologically; on the same date: buys (0) -> splits (1) -> sells (2)
    const sideOrder = (s) => (s === "sell" ? 2 : (s === "split" ? 1 : 0));
    const sorted = [...state.trades].sort((a, b) => {
      const dc = (a.date || "").localeCompare(b.date || "");
      if (dc !== 0) return dc;
      return sideOrder(a.side) - sideOrder(b.side);
    });
    const book = {};

    sorted.forEach((tr) => {
      const sym = String(tr.ticker || "").toUpperCase().trim();
      const shares = Number(tr.shares);
      const price = Number(tr.price);
      const fee = Number(tr.fee) || 0;
      const cur = (tr.currency || getAssetMeta(sym).currency || "EUR").toUpperCase();
      if (!sym) return;

      if (tr.side === "split") {
        const ratio = Number(tr.ratio || tr.shares);
        if (book[sym] && Number.isFinite(ratio) && ratio > 0) {
          book[sym].shares *= ratio;
          book[sym].trades.push(tr);
        }
        return;
      }

      if (!Number.isFinite(shares) || shares <= 0 || !Number.isFinite(price) || price < 0) return;

      if (!book[sym]) {
        book[sym] = { ticker: sym, shares: 0, costEur: 0, realizedEur: 0, trades: [], lastPriceCur: cur };
      }
      const pos = book[sym];
      pos.trades.push(tr);
      const feeEur = fxToEur(fee, cur);

      if (tr.side === "sell") {
        if (pos.shares > 0) {
          const avgCostEur = pos.costEur / pos.shares;
          const soldShares = Math.min(shares, pos.shares);
          const hasExactEur = Number.isFinite(Number(tr.totalEur)) && Number(tr.totalEur) > 0;
          const proceedsEur = hasExactEur ? (Number(tr.totalEur) * (soldShares / shares)) : (fxToEur(soldShares * price, cur) - feeEur);
          pos.realizedEur += proceedsEur - avgCostEur * soldShares;
          pos.costEur -= avgCostEur * soldShares;
          pos.shares -= soldShares;
        }
      } else {
        pos.shares += shares;
        const hasExactEur = Number.isFinite(Number(tr.totalEur)) && Number(tr.totalEur) > 0;
        pos.costEur += hasExactEur ? Number(tr.totalEur) : (fxToEur(shares * price, cur) + feeEur);
        pos.lastPriceCur = cur;
      }
    });

    const holdings = [];
    let totalValueEur = 0;
    let totalCostEur = 0;
    let totalDayEur = 0;
    let totalDivEur = 0;

    Object.values(book).forEach((pos) => {
      if (pos.shares <= 1e-3 && pos.trades.some((t) => t.side === "split")) return;
      if (pos.shares <= 1e-6) return;
      const meta = getAssetMeta(pos.ticker);
      const q = getMarketQuote(pos.ticker);
      const cur = q?.currency || meta.currency || pos.lastPriceCur || "EUR";
      const price = q?.price || (pos.costEur / pos.shares) * (cur.toUpperCase() === "GBX" ? 100 * (market.fx.GBP || 0.85) : (market.fx[cur.toUpperCase()] || 1));
      const valueEur = fxToEur(pos.shares * price, cur);
      const pnlEur = valueEur - pos.costEur;
      const pnlPct = pos.costEur > 0 ? (pnlEur / pos.costEur) * 100 : 0;
      const dayPct = q?.stats?.day;
      const dayEur = Number.isFinite(dayPct) ? valueEur - valueEur / (1 + dayPct / 100) : 0;
      const divEur = valueEur * ((meta.divYield || 0) / 100);

      totalValueEur += valueEur;
      totalCostEur += pos.costEur;
      totalDayEur += dayEur;
      totalDivEur += divEur;

      holdings.push({
        ticker: pos.ticker,
        meta,
        quote: q,
        shares: pos.shares,
        avgCostEur: pos.costEur / pos.shares,
        costEur: pos.costEur,
        price,
        currency: cur.toUpperCase() === "GBX" ? "GBP" : cur.toUpperCase(),
        valueEur,
        pnlEur,
        pnlPct,
        dayPct: Number.isFinite(dayPct) ? dayPct : null,
        dayEur,
        divEur,
        trades: pos.trades
      });
    });

    holdings.forEach((h) => {
      h.weight = totalValueEur > 0 ? (h.valueEur / totalValueEur) * 100 : 0;
    });

    const totalPnlEur = totalValueEur - totalCostEur;
    const totalPnlPct = totalCostEur > 0 ? (totalPnlEur / totalCostEur) * 100 : 0;
    const totalDayPct = (totalValueEur - totalDayEur) > 0 ? (totalDayEur / (totalValueEur - totalDayEur)) * 100 : 0;
    const totalNetEur = totalValueEur + (state.cashEur || 0);

    return {
      holdings,
      totalValueEur,
      totalCostEur,
      totalPnlEur,
      totalPnlPct,
      totalDayEur,
      totalDayPct,
      totalDivEur,
      cashEur: state.cashEur || 0,
      totalNetEur
    };
  }

  function rangeWeeks(range) {
    return ({ "1m": 5, "3m": 14, "6m": 27, "ytd": "ytd", "1y": 53, "2y": 108, "max": 108 }[range]) || 53;
  }

  function sliceSeries(series, range) {
    if (!series || !series.length) return [];
    const rw = rangeWeeks(range);
    if (rw === "ytd") {
      const year = series[series.length - 1][0].slice(0, 4);
      const ytd = series.filter((p) => p[0].startsWith(year));
      return ytd.length >= 2 ? ytd : series.slice(-12);
    }
    return series.slice(-rw);
  }

  // Align multiple tickers on common weekly date grid
  function alignSeries(tickers, range) {
    const maps = {};
    let refDates = null;
    tickers.forEach((t) => {
      const s = sliceSeries(getMarketQuote(t)?.series || [], range);
      const m = {};
      s.forEach(([d, v]) => { m[d] = v; });
      maps[t] = { map: m, last: s[s.length - 1]?.[1] || null };
      if (!refDates || s.length > refDates.length) refDates = s.map((p) => p[0]);
    });
    if (!refDates || !refDates.length) return { dates: [], valuesByTicker: {} };
    const valuesByTicker = {};
    tickers.forEach((t) => {
      const m = maps[t].map;
      let prev = null;
      valuesByTicker[t] = refDates.map((d) => {
        if (m[d] !== undefined) prev = m[d];
        return prev;
      });
    });
    return { dates: refDates, valuesByTicker };
  }

  // Pearson correlation of weekly returns
  function computeCorrelation(t1, t2) {
    if (t1 === t2) return 1;
    const s1 = getMarketQuote(t1)?.series || [];
    const s2 = getMarketQuote(t2)?.series || [];
    if (s1.length < 12 || s2.length < 12) return null;
    const m2 = {};
    s2.forEach(([d, v]) => { m2[d] = v; });
    const paired = [];
    s1.forEach(([d, v]) => { if (m2[d] !== undefined) paired.push([v, m2[d]]); });
    if (paired.length < 12) return null;
    const r1 = [], r2 = [];
    for (let i = 1; i < paired.length; i++) {
      if (paired[i - 1][0] > 0 && paired[i - 1][1] > 0) {
        r1.push(paired[i][0] / paired[i - 1][0] - 1);
        r2.push(paired[i][1] / paired[i - 1][1] - 1);
      }
    }
    const n = r1.length;
    if (n < 8) return null;
    const m1 = r1.reduce((a, b) => a + b, 0) / n;
    const mean2 = r2.reduce((a, b) => a + b, 0) / n;
    let num = 0, d1 = 0, d2 = 0;
    for (let i = 0; i < n; i++) {
      const a = r1[i] - m1;
      const b = r2[i] - mean2;
      num += a * b; d1 += a * a; d2 += b * b;
    }
    const denom = Math.sqrt(d1 * d2);
    return denom > 0 ? Math.max(-1, Math.min(1, num / denom)) : null;
  }

  function avgCorrelationWithPortfolio(ticker, holdings) {
    if (!holdings.length) return null;
    let wSum = 0, cSum = 0;
    holdings.forEach((h) => {
      if (h.ticker === ticker) return;
      const c = computeCorrelation(ticker, h.ticker);
      if (c !== null) {
        cSum += c * h.weight;
        wSum += h.weight;
      }
    });
    return wSum > 0 ? cSum / wSum : null;
  }

  // Portfolio historical value curve (EUR) + Time-Weighted Return (TWR %) vs benchmarks
  function computePortfolioCurve(range) {
    const refTicker = getMarketQuote("IWDA.AS")?.series?.length ? "IWDA.AS" : (Object.keys(market.assets)[0] || "");
    const refSeries = sliceSeries(market.assets[refTicker]?.series || [], range);
    if (!refSeries.length || !state.trades.length) return { dates: [], portVal: [], portPct: [], benchLines: [] };

    const dates = refSeries.map((p) => p[0]);
    const sideOrder = (s) => (s === "sell" ? 2 : (s === "split" ? 1 : 0));
    const sortedTrades = [...state.trades].sort((a, b) => {
      const dc = (a.date || "").localeCompare(b.date || "");
      if (dc !== 0) return dc;
      return sideOrder(a.side) - sideOrder(b.side);
    });
    const tickers = [...new Set(sortedTrades.map((t) => resolveTickerAlias(t.ticker, t.currency)))];
    const priceMaps = {};
    tickers.forEach((t) => {
      const s = getMarketQuote(t)?.series || [];
      const m = {};
      s.forEach(([d, v]) => { m[d] = v; });
      priceMaps[t] = { series: s, map: m };
    });

    function priceOn(t, date) {
      const info = priceMaps[t];
      if (!info || !info.series.length) return null;
      if (info.map[date] !== undefined) return info.map[date];
      if (date < info.series[0][0]) return info.series[0][1];
      let best = info.series[0][1];
      for (let i = 0; i < info.series.length; i++) {
        if (info.series[i][0] <= date) best = info.series[i][1];
        else break;
      }
      return best;
    }

    function benchPriceOn(sym, date) {
      const s = getMarketQuote(sym)?.series || [];
      if (!s.length) return null;
      let best = s[0][1];
      for (let i = 0; i < s.length; i++) {
        if (s[i][0] <= date) best = s[i][1];
        else break;
      }
      return best;
    }

    const portValEur = [];
    const investedArr = [];
    const flowArr = [];
    let prevFlowTot = 0;

    dates.forEach((d) => {
      const sh = {};
      const costBySym = {};
      let netFlowEur = 0;

      sortedTrades.forEach((tr) => {
        if ((tr.date || "") > d) return;
        const sym = resolveTickerAlias(tr.ticker, tr.currency);
        const cur = (tr.currency || getAssetMeta(sym).currency || "EUR").toUpperCase();
        const qty = Number(tr.shares) || 0;
        const pr = Number(tr.price) || 0;
        const hasExactEur = Number.isFinite(Number(tr.totalEur)) && Number(tr.totalEur) > 0;

        if (tr.side === "split") {
          const ratio = Number(tr.ratio || tr.shares);
          if (sh[sym] > 0 && Number.isFinite(ratio) && ratio > 0) sh[sym] *= ratio;
        } else if (tr.side === "sell") {
          const prevSh = sh[sym] || 0;
          if (prevSh > 0) {
            const sold = Math.min(qty, prevSh);
            const avgCost = (costBySym[sym] || 0) / prevSh;
            const procEur = hasExactEur ? (Number(tr.totalEur) * (sold / qty)) : (fxToEur(sold * pr, cur) - fxToEur(Number(tr.fee) || 0, cur));
            costBySym[sym] = Math.max(0, (costBySym[sym] || 0) - avgCost * sold);
            sh[sym] = Math.max(0, prevSh - sold);
            netFlowEur -= procEur;
          }
        } else {
          const buyEur = hasExactEur ? Number(tr.totalEur) : fxToEur(qty * pr + (Number(tr.fee) || 0), cur);
          sh[sym] = (sh[sym] || 0) + qty;
          costBySym[sym] = (costBySym[sym] || 0) + buyEur;
          netFlowEur += buyEur;
        }
      });

      const invested = Object.values(costBySym).reduce((a, b) => a + b, 0);
      let valEur = 0;
      Object.entries(sh).forEach(([sym, qty]) => {
        if (qty <= 1e-6) return;
        const cur = getMarketQuote(sym)?.currency || getAssetMeta(sym).currency || "EUR";
        const px = priceOn(sym, d);
        if (px) valEur += fxToEur(qty * px, cur);
        else valEur += costBySym[sym] || 0;
      });

      portValEur.push(valEur);
      investedArr.push(invested);
      flowArr.push(netFlowEur - prevFlowTot);
      prevFlowTot = netFlowEur;
    });

    // Time-weighted return indexed to 0% at the first valid date inside the selected range
    const portPct = [];
    let twr = 1;
    let firstValidIdx = -1;
    for (let i = 0; i < dates.length; i++) {
      if (portValEur[i] <= 0) {
        portPct.push(null);
        continue;
      }
      if (firstValidIdx === -1) {
        firstValidIdx = i;
        portPct.push(0);
        continue;
      }
      const prevV = portValEur[i - 1];
      if (prevV > 0) {
        const weeklyFlow = flowArr[i];
        // Simple Dietz-style weekly return so deposits don't look like fake profits
        const denom = prevV + 0.5 * weeklyFlow;
        const r = denom > 0 ? (portValEur[i] - prevV - weeklyFlow) / denom : 0;
        if (Number.isFinite(r) && r > -0.6 && r < 0.8) twr *= (1 + r);
      }
      portPct.push((twr - 1) * 100);
    }

    const targets = portBench === "ALL"
      ? BENCHMARKS.filter((b) => b.ticker !== "ALL")
      : BENCHMARKS.filter((b) => b.ticker === portBench);

    const benchLines = targets.map((b) => {
      const startP = firstValidIdx >= 0 ? benchPriceOn(b.ticker, dates[firstValidIdx]) : null;
      const vals = dates.map((d, i) => {
        if (firstValidIdx === -1 || i < firstValidIdx || !startP) return null;
        const px = benchPriceOn(b.ticker, d);
        return px ? (px / startP - 1) * 100 : null;
      });
      return {
        label: b.name,
        shortLabel: b.name,
        values: vals,
        color: b.color || "#94A3B8",
        dashed: true
      };
    });

    return {
      dates,
      portVal: portValEur.map((v) => eurToDisplay(v)),
      portPct,
      benchLines
    };
  }

  // Compute Portfolio Affinity Match score (0-99) for Discovery
  function scoreCandidate(asset, portfolio) {
    const q = getMarketQuote(asset.ticker);
    const ownedTickers = new Set(portfolio.holdings.map((h) => h.ticker));
    const isOwned = ownedTickers.has(asset.ticker);
    const sectorWeights = {};
    const regionWeights = {};
    portfolio.holdings.forEach((h) => {
      sectorWeights[h.meta.sector] = (sectorWeights[h.meta.sector] || 0) + h.weight;
      regionWeights[h.meta.region] = (regionWeights[h.meta.region] || 0) + h.weight;
    });

    let score = 56;
    let reasons = [];

    const secW = sectorWeights[asset.sector] || 0;
    if (portfolio.holdings.length > 0) {
      if (secW < 5 && asset.sector !== "Indexado") {
        score += 18;
        reasons.push(`Cubre hueco en ${asset.sector}`);
      } else if (secW > 30) {
        score -= 10;
      }
      const regW = regionWeights[asset.region] || 0;
      if (regW < 15 && asset.region !== "Global") {
        score += 11;
        reasons.push(`Diversifica en ${asset.region}`);
      }
      const avgCorr = avgCorrelationWithPortfolio(asset.ticker, portfolio.holdings);
      if (avgCorr !== null) {
        if (avgCorr < 0.35) {
          score += 14;
          reasons.push(`Baja correlación (${avgCorr.toFixed(2)})`);
        } else if (avgCorr < 0.55) {
          score += 6;
        } else if (avgCorr > 0.78) {
          score -= 7;
        }
      }
    }

    const r1y = q?.stats?.r1y;
    const vol = q?.stats?.vol1y;
    if (Number.isFinite(r1y) && r1y > 12) score += 6;
    if (Number.isFinite(vol) && vol < 20) score += 5;
    if ((asset.divYield || 0) >= 2.5) {
      score += 5;
      if (!reasons.length) reasons.push(`Aporta dividendo (${asset.divYield.toFixed(1)}%)`);
    }
    if ((q?.stats?.fromHigh52w || 0) <= -15) {
      reasons.push(`A ${q.stats.fromHigh52w.toFixed(0)}% de máximos`);
    }
    if (isOwned) score = Math.min(score, 45);
    score = Math.max(20, Math.min(98, Math.round(score)));
    if (!reasons.length) reasons.push(isOwned ? "Ya la llevas en cartera" : (asset.style?.[0] ? `Perfil ${asset.style[0]}` : "Complemento equilibrado"));

    return { score, reason: reasons[0], isOwned, avgCorr: portfolio.holdings.length ? avgCorrelationWithPortfolio(asset.ticker, portfolio.holdings) : null };
  }

  // Toast
  function showToast(msg, undoFn = null) {
    const el = document.getElementById("toast");
    const msgEl = document.getElementById("toast-message");
    const act = document.getElementById("toast-action");
    msgEl.textContent = msg;
    if (undoFn) {
      act.hidden = false;
      act.onclick = () => { undoFn(); el.classList.remove("show"); };
    } else {
      act.hidden = true;
      act.onclick = null;
    }
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), undoFn ? 4500 : 2800);
  }

  // Header & Chrome sync
  function applyChrome() {
    document.body.classList.toggle("privacy-mode", !!state.privacy);
    document.getElementById("currency-toggle").textContent = state.displayCurrency;
    const root = document.documentElement;
    if (state.theme === "dark") root.setAttribute("data-theme", "dark");
    else if (state.theme === "light") root.setAttribute("data-theme", "light");
    else root.removeAttribute("data-theme");

    const dot = document.getElementById("market-status-dot");
    const lbl = document.getElementById("market-status-label");
    if (market.isLive && market.updatedAt) {
      dot.classList.add("live");
      const d = new Date(market.updatedAt);
      lbl.textContent = `Real · ${d.toLocaleDateString("es-ES", { day: "2-digit", month: "short" })}`;
    } else {
      dot.classList.remove("live");
      lbl.textContent = "Vista previa";
    }

    const demoBanner = document.getElementById("demo-banner");
    demoBanner.hidden = !(state.isDemo && state.trades.length > 0);
  }

  function switchTab(tab) {
    currentTab = tab;
    const titles = {
      portfolio: "Mi Cartera",
      compare: "Comparar Empresas",
      discover: "Descubrir",
      news: "Noticias & Resultados",
      trades: "Compras e Importar"
    };
    document.getElementById("page-title").textContent = titles[tab] || "CarteraLab";
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${tab}`));
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    renderActiveView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderActiveView() {
    if (currentTab === "portfolio") renderPortfolioView();
    else if (currentTab === "compare") renderCompareView();
    else if (currentTab === "discover") renderDiscoverView();
    else if (currentTab === "news") renderNewsView();
    else if (currentTab === "trades") renderTradesView();
  }

  /* ==================== PORTFOLIO VIEW ==================== */
  function renderPortfolioView() {
    const el = document.getElementById("view-portfolio");
    const p = computePortfolio();

    if (!p.holdings.length) {
      el.innerHTML = `
        <div class="card empty-state">
          <div class="empty-emoji">📊</div>
          <h2 class="empty-title">Tu cartera está vacía todavía</h2>
          <p class="empty-desc">Añade tus compras manualmente, pega un listado CSV o pásame capturas por el chat para que te prepare el archivo listo para importar.</p>
          <div class="flex-row mt-12">
            <button class="btn-primary" id="empty-add-trade">+ Añadir primera compra</button>
            <button class="btn-secondary" id="empty-load-demo">Probar con cartera demo</button>
          </div>
        </div>
      `;
      document.getElementById("empty-add-trade").onclick = () => openTradeModal();
      document.getElementById("empty-load-demo").onclick = () => {
        state.trades = DEFAULT_TRADES.map((t) => ({ ...t }));
        state.cashEur = 1200;
        state.isDemo = true;
        saveState();
        applyChrome();
        renderPortfolioView();
        showToast("Cartera de ejemplo cargada");
      };
      return;
    }

    const totalDisp = eurToDisplay(p.totalValueEur);
    const netDisp = eurToDisplay(p.totalNetEur);
    const pnlDisp = eurToDisplay(p.totalPnlEur);
    const costDisp = eurToDisplay(p.totalCostEur);
    const dayDisp = eurToDisplay(p.totalDayEur);
    const divDisp = eurToDisplay(p.totalDivEur);
    const cashDisp = eurToDisplay(p.cashEur);

    // Insights
    const byWeight = [...p.holdings].sort((a, b) => b.weight - a.weight);
    const top1 = byWeight[0];
    const etfWeight = p.holdings.filter((h) => h.meta.type === "ETF").reduce((a, h) => a + h.weight, 0);
    const sectors = new Set(p.holdings.map((h) => h.meta.sector));
    const missingBig = ["Salud", "Energía", "Consumo Básico", "Finanzas", "Industria"].filter((s) => !sectors.has(s));
    const insights = [];
    if (top1 && top1.weight > 26) {
      insights.push({ icon: "⚖️", title: `Peso alto en ${top1.ticker}`, desc: `Concentra el ${top1.weight.toFixed(1)}% de tus inversiones. Vigila si es un ETF global (normal) o una sola acción.` });
    } else {
      insights.push({ icon: "🛡️", title: "Buen reparto entre posiciones", desc: `Tu mayor posición (${top1.ticker}) pesa un ${top1.weight.toFixed(1)}%. Ninguna empresa te domina sola.` });
    }
    insights.push({
      icon: "🧩",
      title: `${etfWeight.toFixed(0)}% ETF · ${(100 - etfWeight).toFixed(0)}% acciones`,
      desc: etfWeight >= 35 ? "Base indexada sólida para dar estabilidad al resto." : "Cartera muy inclinada a stock picking (más emoción y más seguimiento)."
    });
    if (missingBig.length) {
      insights.push({ icon: "🔭", title: "Huecos para explorar", desc: `Ahora mismo no tienes exposición directa a ${missingBig.slice(0, 2).join(" ni ")}. Pásate por Descubrir.` });
    } else {
      insights.push({ icon: "🌍", title: "Cobertura sectorial amplia", desc: `Llevas ${sectors.size} sectores distintos trabajando a la vez.` });
    }

    // Sorted holdings
    const sortedHoldings = [...p.holdings].sort((a, b) => {
      if (holdingsSort === "pnlEur") return b.pnlEur - a.pnlEur;
      if (holdingsSort === "pnlPct") return b.pnlPct - a.pnlPct;
      if (holdingsSort === "day") return (b.dayPct ?? -999) - (a.dayPct ?? -999);
      return b.valueEur - a.valueEur;
    });

    el.innerHTML = `
      <div class="grid-bento">
        <div class="card hero-card">
          <div class="hero-top">
            <div>
              <div class="hero-label">Valor de la cartera ${p.cashEur > 0 ? `(total con liquidez: <span class="maskable">${fmtMoney(netDisp)}</span>)` : ""}</div>
              <div class="hero-value maskable">${fmtMoney(totalDisp)}</div>
              <div class="hero-pnl-row">
                <span class="badge ${p.totalPnlEur >= 0 ? "badge-pos" : "badge-neg"} maskable">
                  ${p.totalPnlEur >= 0 ? "▲" : "▼"} ${fmtMoney(pnlDisp, state.displayCurrency, { signed: true })} (${fmtPct(p.totalPnlPct)})
                </span>
                <span class="badge ${p.totalDayEur >= 0 ? "badge-pos" : "badge-neg"} maskable">
                  Hoy ${fmtPct(p.totalDayPct)}
                </span>
                <span class="badge badge-neutral">${p.holdings.length} posiciones</span>
                <span class="badge badge-neutral" title="Tipo de cambio usado para convertir USD a EUR">1€ = ${(market.fx.USD || 1.08).toFixed(3)}$</span>
              </div>
            </div>
            <button class="btn-primary" id="btn-hero-add">+ Añadir compra</button>
          </div>
          <div class="kpi-strip">
            <div class="kpi-mini">
              <div class="kpi-mini-label">Invertido</div>
              <div class="kpi-mini-val maskable">${fmtMoney(costDisp)}</div>
            </div>
            <div class="kpi-mini">
              <div class="kpi-mini-label">Variación hoy</div>
              <div class="kpi-mini-val maskable ${dayDisp >= 0 ? "text-pos" : "text-neg"}">${fmtMoney(dayDisp, state.displayCurrency, { signed: true })}</div>
            </div>
            <div class="kpi-mini">
              <div class="kpi-mini-label">Dividendos est./año</div>
              <div class="kpi-mini-val maskable">${fmtMoney(divDisp)}</div>
            </div>
            <div class="kpi-mini">
              <div class="kpi-mini-label">Liquidez</div>
              <div class="kpi-mini-val maskable">${fmtMoney(cashDisp)}</div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Distribución</div>
              <div class="card-subtitle">Toca un bloque para explorar</div>
            </div>
            <div class="seg-control">
              ${[["holding", "Empresas"], ["sector", "Sector"], ["region", "Región"], ["type", "Tipo"]].map(([k, l]) =>
                `<button class="seg-btn ${donutMode === k ? "active" : ""}" data-donut="${k}">${l}</button>`
              ).join("")}
            </div>
          </div>
          <div id="portfolio-donut"></div>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title">Evolución de tu cartera vs ${portBench === "ALL" ? "ETFs de referencia" : esc(BENCHMARKS.find((b) => b.ticker === portBench)?.name || portBench)}</div>
            <div class="card-subtitle">Calculada con las fechas reales de tus compras${market.isLive ? "" : " (cotizaciones en modo vista previa)"}</div>
          </div>
          <div class="flex-row">
            <div class="seg-control">
              ${[["pct", "%"], ["value", state.displayCurrency]].map(([k, l]) =>
                `<button class="seg-btn ${portMode === k ? "active" : ""}" data-pmode="${k}">${l}</button>`
              ).join("")}
            </div>
            <div class="seg-control">
              ${[["1m", "1M"], ["3m", "3M"], ["6m", "6M"], ["ytd", "YTD"], ["1y", "1A"], ["2y", "2A"]].map(([k, l]) =>
                `<button class="seg-btn ${portRange === k ? "active" : ""}" data-prange="${k}">${l}</button>`
              ).join("")}
            </div>
          </div>
        </div>
        <div class="chips-row mb-12">
          <span class="text-tiny" style="font-weight:700">Comparar con:</span>
          ${BENCHMARKS.map((b) => `<button class="chip ${portBench === b.ticker ? "active" : ""}" data-pbench="${b.ticker}">${b.name}</button>`).join("")}
        </div>
        <div class="chart-box tall" id="portfolio-line-chart"></div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title">Mapa de calor de rentabilidad</div>
            <div class="card-subtitle">Tamaño = peso en cartera · Color = ganancia/pérdida total</div>
          </div>
        </div>
        <div class="heatmap-grid" id="portfolio-heatmap">
          ${byWeight.map((h) => {
            const pct = h.pnlPct;
            const bg = pct >= 0
              ? `linear-gradient(135deg, rgba(22, 163, 74, ${Math.min(0.95, 0.45 + Math.abs(pct) / 80)}), rgba(16, 185, 129, ${Math.min(0.95, 0.35 + Math.abs(pct) / 90)}))`
              : `linear-gradient(135deg, rgba(225, 29, 72, ${Math.min(0.95, 0.45 + Math.abs(pct) / 50)}), rgba(244, 63, 94, ${Math.min(0.95, 0.35 + Math.abs(pct) / 60)}))`;
            return `<div class="heat-tile" style="flex:${Math.max(8, Math.round(h.weight))} 1 ${Math.max(92, Math.min(240, Math.round(h.weight * 4.8)))}px;background:${bg}" data-open-asset="${h.ticker}">
              <div class="flex-between">
                <span class="heat-ticker">${esc(h.ticker.replace(/\.(AS|DE|MC|PA|MI|CO)$/, ""))}</span>
                <span class="heat-weight">${h.weight.toFixed(1)}%</span>
              </div>
              <div class="heat-ret">${fmtPct(pct)}</div>
            </div>`;
          }).join("")}
        </div>
      </div>

      <div class="insights-grid mt-16">
        ${insights.map((it) => `
          <div class="insight-card">
            <div class="insight-icon">${it.icon}</div>
            <div>
              <div class="insight-title">${esc(it.title)}</div>
              <div class="insight-desc">${esc(it.desc)}</div>
            </div>
          </div>
        `).join("")}
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title">Mis posiciones</div>
            <div class="card-subtitle">Toca una empresa para ver su ficha, lotes y compararla</div>
          </div>
          <div class="seg-control">
            ${[["value", "Valor"], ["pnlPct", "% Total"], ["pnlEur", "€ Total"], ["day", "Hoy"]].map(([k, l]) =>
              `<button class="seg-btn ${holdingsSort === k ? "active" : ""}" data-hsort="${k}">${l}</button>`
            ).join("")}
          </div>
        </div>
        <div class="holdings-list">
          ${sortedHoldings.map((h) => {
            const sparkVals = (h.quote?.series || []).slice(-26).map((x) => x[1]);
            return `<div class="holding-row" data-open-asset="${h.ticker}">
              <div class="asset-identity">
                <div class="asset-avatar" style="background:${avatarColor(h.ticker)}">${esc(h.ticker.replace(/\..+$/, "").replace("-", "").slice(0, 4))}</div>
                <div class="asset-name-wrap">
                  <div class="asset-name">${esc(h.meta.name)}</div>
                  <div class="asset-meta">${esc(h.ticker)} · ${esc(h.meta.sector)} · ${h.shares.toFixed(h.shares % 1 ? 3 : 0)} acc.${!h.quote ? ` · <span class="text-amber" style="font-weight:750">Sin cotiz.</span>` : ""}</div>
                </div>
              </div>
              <div class="holding-spark">${window.CLCharts.makeSparkline(sparkVals)}</div>
              <div class="holding-val-col">
                <div class="holding-val-main maskable">${fmtMoney(eurToDisplay(h.valueEur))}</div>
                <div class="holding-val-sub">${fmtMoney(h.price, h.currency)} ${h.dayPct !== null ? `<span class="${h.dayPct >= 0 ? "text-pos" : "text-neg"}">${fmtPct(h.dayPct)}</span>` : ""}</div>
              </div>
              <div class="holding-val-col">
                <div class="holding-val-main maskable ${h.pnlEur >= 0 ? "text-pos" : "text-neg"}">${fmtMoney(eurToDisplay(h.pnlEur), state.displayCurrency, { signed: true })}</div>
                <div class="holding-val-sub ${h.pnlPct >= 0 ? "text-pos" : "text-neg"}">${fmtPct(h.pnlPct)}</div>
              </div>
              <div class="holding-weight-col">
                ${h.weight.toFixed(1)}%
                <div class="weight-bar"><span style="width:${Math.min(100, h.weight * 2)}%"></span></div>
              </div>
            </div>`;
          }).join("")}
        </div>
      </div>
    `;

    // Wire events
    document.getElementById("btn-hero-add").onclick = () => openTradeModal();
    el.querySelectorAll("[data-donut]").forEach((b) => b.onclick = () => { donutMode = b.dataset.donut; renderPortfolioDonut(p); el.querySelectorAll("[data-donut]").forEach((x) => x.classList.toggle("active", x === b)); });
    el.querySelectorAll("[data-prange]").forEach((b) => b.onclick = () => { portRange = b.dataset.prange; renderPortfolioView(); });
    el.querySelectorAll("[data-pmode]").forEach((b) => b.onclick = () => { portMode = b.dataset.pmode; renderPortfolioView(); });
    el.querySelectorAll("[data-pbench]").forEach((b) => b.onclick = () => { portBench = b.dataset.pbench; renderPortfolioView(); });
    el.querySelectorAll("[data-hsort]").forEach((b) => b.onclick = () => { holdingsSort = b.dataset.hsort; renderPortfolioView(); });
    el.querySelectorAll("[data-open-asset]").forEach((row) => row.onclick = () => openAssetModal(row.dataset.openAsset));

    renderPortfolioDonut(p);
    renderPortfolioCurve();
  }

  function renderPortfolioDonut(p) {
    const box = document.getElementById("portfolio-donut");
    if (!box) return;
    const groups = {};
    p.holdings.forEach((h) => {
      let key = h.ticker;
      let color = avatarColor(h.ticker);
      if (donutMode === "sector") { key = h.meta.sector; color = SECTOR_COLORS[key] || color; }
      else if (donutMode === "region") { key = h.meta.region; color = null; }
      else if (donutMode === "type") { key = h.meta.type; color = key === "ETF" ? "#34C759" : "#0A84FF"; }
      if (!groups[key]) groups[key] = { label: key, value: 0, color };
      groups[key].value += h.valueEur;
    });
    const items = Object.values(groups).sort((a, b) => b.value - a.value);
    const labelMap = { holding: "Posiciones", sector: "Sectores", region: "Regiones", type: "Tipos" };
    window.CLCharts.renderDonut(box, {
      items,
      centerValue: `${items.length}`,
      centerLabel: labelMap[donutMode],
      valueFormatter: (pct) => `${pct.toFixed(1)}%`,
      onSelect: (it) => { if (donutMode === "holding") openAssetModal(it.label); }
    });
  }

  function renderPortfolioCurve() {
    const box = document.getElementById("portfolio-line-chart");
    if (!box) return;
    const curve = computePortfolioCurve(portRange);
    if (!curve.dates.length) {
      box.innerHTML = `<div class="muted-box" style="text-align:center">No hay serie histórica suficiente para este periodo.</div>`;
      return;
    }
    if (portMode === "value") {
      window.CLCharts.renderLineChart(box, {
        labels: curve.dates,
        series: [{ label: "Tu cartera", shortLabel: "Cartera", values: curve.portVal, color: "#0A84FF", showLegend: false }],
        fillFirst: true,
        height: 270,
        yFormatter: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0),
        valueFormatter: (v) => fmtMoney(v, state.displayCurrency),
        dateFormatter: fmtDateShort
      });
    } else {
      window.CLCharts.renderLineChart(box, {
        labels: curve.dates,
        series: [
          { label: "Tu cartera (TWR)", shortLabel: "Cartera", values: curve.portPct, color: "#0A84FF" },
          ...(curve.benchLines || [])
        ],
        fillFirst: true,
        zeroLine: 0,
        height: 270,
        yFormatter: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(0)}%`,
        valueFormatter: (v) => fmtPct(v),
        dateFormatter: fmtDateShort
      });
    }
  }

  /* ==================== DROP ALERTS & NOTIFICATIONS ==================== */
  function getAlertThreshold(ticker) {
    const sym = resolveTickerAlias(ticker);
    const as = state.alertSettings || { defaultThreshold: 5, perTicker: {}, mutedTickers: [] };
    if ((as.mutedTickers || []).includes(sym)) return null;
    const custom = as.perTicker?.[sym];
    return Number.isFinite(Number(custom)) && Number(custom) > 0 ? Number(custom) : (Number(as.defaultThreshold) || 5);
  }

  function computeDropAlerts(portfolio = null) {
    const as = state.alertSettings || { enabled: true };
    if (as.enabled === false) return [];
    const p = portfolio || computePortfolio();
    const hits = [];
    p.holdings.forEach((h) => {
      const th = getAlertThreshold(h.ticker);
      if (th === null || h.dayPct === null) return;
      if (h.dayPct <= -th) {
        hits.push({
          ticker: h.ticker,
          name: h.meta.name,
          dayPct: h.dayPct,
          threshold: th,
          severe: h.dayPct <= -10,
          valueEur: h.valueEur,
          price: h.price,
          currency: h.currency
        });
      }
    });
    return hits.sort((a, b) => a.dayPct - b.dayPct);
  }

  function syncDropAlerts(triggerNative = false) {
    const alerts = computeDropAlerts();
    const navBadge = document.getElementById("nav-news-badge");
    const mobBadge = document.getElementById("mob-news-badge");
    if (navBadge) { navBadge.hidden = !alerts.length; navBadge.textContent = alerts.length; }
    if (mobBadge) { mobBadge.hidden = !alerts.length; }

    const banner = document.getElementById("drop-alert-banner");
    if (banner) {
      if (alerts.length && !alertBannerDismissed) {
        const summary = alerts.slice(0, 3).map((a) => `${esc(a.ticker)} (${a.dayPct.toFixed(1)}%)`).join(" · ");
        banner.hidden = false;
        banner.innerHTML = `
          <div><strong>⚠️ Alerta de caída (${alerts.length}):</strong> ${summary}${alerts.length > 3 ? ` y ${alerts.length - 3} más` : ""}</div>
          <div class="flex-row">
            <button type="button" class="btn-tiny btn-solid" id="alert-go-news" style="background:var(--red)">Ver en Noticias</button>
            <button type="button" class="btn-tiny btn-ghost" id="alert-dismiss">Ocultar</button>
          </div>
        `;
        document.getElementById("alert-go-news").onclick = () => switchTab("news");
        document.getElementById("alert-dismiss").onclick = () => { alertBannerDismissed = true; banner.hidden = true; };
      } else {
        banner.hidden = true;
      }
    }

    if (triggerNative && alerts.length && "Notification" in window && Notification.permission === "granted") {
      const dayKey = (market.updatedAt || new Date().toISOString()).slice(0, 10);
      const map = state.alertSettings.notifiedMap || {};
      let changed = false;
      alerts.forEach((a) => {
        const k = `${a.ticker}|${dayKey}`;
        if (map[k]) return;
        try {
          new Notification(`CarteraLab: ${a.name} (${a.ticker}) cae ${a.dayPct.toFixed(1)}%`, {
            body: `Superó tu aviso de -${a.threshold}%. Precio actual: ${fmtMoney(a.price, a.currency)}.`,
            icon: "./icon-192.png",
            tag: k
          });
          map[k] = true;
          changed = true;
        } catch (_) {}
      });
      if (changed) {
        state.alertSettings.notifiedMap = map;
        saveState();
      }
    }
    return alerts;
  }

  function googleCalendarUrl(ev) {
    const d = (ev.date || "").replace(/-/g, "");
    if (d.length !== 8) return "#";
    const dtObj = new Date(ev.date + "T00:00:00Z");
    dtObj.setUTCDate(dtObj.getUTCDate() + 1);
    const dEnd = dtObj.toISOString().slice(0, 10).replace(/-/g, "");
    const title = encodeURIComponent(`Resultados ${ev.name} (${ev.ticker}) ${ev.quarter || ""}`);
    const details = encodeURIComponent(`Presentación de resultados ${ev.estimated ? "(fecha estimada)" : "(confirmada)"} — seguido desde CarteraLab.`);
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${d}/${dEnd}&details=${details}`;
  }

  function timeAgoEs(iso) {
    if (!iso) return "";
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.max(1, Math.floor(diffMs / 60000));
    if (mins < 60) return `hace ${mins} min`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `hace ${hrs} h`;
    const days = Math.floor(hrs / 24);
    return `hace ${days} d`;
  }

  /* ==================== NEWS, ALERTS & EARNINGS VIEW ==================== */
  function renderNewsView() {
    const el = document.getElementById("view-news");
    const p = computePortfolio();
    const ownedSet = new Set(p.holdings.map((h) => h.ticker));
    const ownedSectors = new Set(p.holdings.map((h) => h.meta.sector));
    const watchSet = new Set(state.watchlist || []);
    const alerts = syncDropAlerts(false);
    const as = state.alertSettings || { enabled: true, defaultThreshold: 5, perTicker: {}, mutedTickers: [] };
    const notifPerm = ("Notification" in window) ? Notification.permission : "unsupported";

    // Filter articles
    const allArts = newsData.articles || [];
    const scopedArts = allArts.filter((a) => {
      const sym = resolveTickerAlias(a.ticker);
      const rel = (a.related || []).map((r) => resolveTickerAlias(r));
      const inMine = ownedSet.has(sym) || rel.some((r) => ownedSet.has(r));
      const inWatch = watchSet.has(sym) || rel.some((r) => watchSet.has(r));
      const inSector = inMine || ownedSectors.has(a.sector);
      if (newsFilters.scope === "mine") return inMine;
      if (newsFilters.scope === "sectors") return inSector;
      if (newsFilters.scope === "watch") return inWatch;
      return true;
    });

    const nq = newsFilters.q.trim().toLowerCase();
    const filteredArts = scopedArts.filter((a) => {
      if (newsFilters.topic !== "Todas" && a.topic !== newsFilters.topic) return false;
      if (nq && !`${a.title} ${a.name} ${a.ticker} ${a.sector} ${a.summary}`.toLowerCase().includes(nq)) return false;
      return true;
    });

    // Digest (last 24-48h for user's portfolio & sectors)
    const digestPool = allArts.filter((a) => ownedSet.has(resolveTickerAlias(a.ticker)) || ownedSectors.has(a.sector));
    const posCount = digestPool.filter((a) => a.sentiment === "pos").length;
    const negCount = digestPool.filter((a) => a.sentiment === "neg").length;
    const neuCount = digestPool.length - posCount - negCount;
    const secTallies = {};
    digestPool.forEach((a) => { secTallies[a.sector] = (secTallies[a.sector] || 0) + 1; });
    const topSectorsTxt = Object.entries(secTallies).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(" · ") || "Sin datos aún";

    // Merge earnings calendar (automatic + user custom dates)
    const todayStr = new Date().toISOString().slice(0, 10);
    const earnMap = {};
    (newsData.earnings || []).forEach((ev) => { earnMap[ev.ticker] = { ...ev }; });
    Object.entries(state.customEarnings || {}).forEach(([sym, dStr]) => {
      if (!dStr) return;
      const meta = getAssetMeta(sym);
      const days = Math.ceil((new Date(dStr + "T00:00:00Z") - new Date(todayStr + "T00:00:00Z")) / 86400000);
      earnMap[sym] = { ticker: sym, name: meta.name, sector: meta.sector, date: dStr, estimated: false, daysAway: days, quarter: "" };
    });
    const allEarnings = Object.values(earnMap).filter((e) => e.daysAway >= -2).sort((a, b) => a.date.localeCompare(b.date));
    const shownEarnings = newsFilters.earningsScope === "mine" ? allEarnings.filter((e) => ownedSet.has(resolveTickerAlias(e.ticker))) : allEarnings;
    const nextEarn = allEarnings.find((e) => ownedSet.has(resolveTickerAlias(e.ticker))) || allEarnings[0];

    const topics = ["Todas", "Resultados", "IA / Producto", "Regulación / Riesgo", "Dividendo / Recompra", "Acuerdo / M&A", "Analistas"];
    const monthsEs = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

    el.innerHTML = `
      <div class="grid-bento">
        <div class="card digest-card">
          <div class="card-header">
            <div>
              <span class="modal-kicker">Resumen diario (24h)</span>
              <div class="card-title" style="font-size:18px;margin-top:2px">Lo clave para tus empresas y sectores</div>
              <div class="card-subtitle">${newsData.updatedAt ? `Actualizado: ${new Date(newsData.updatedAt).toLocaleString("es-ES")}` : "Pendiente de la primera descarga de noticias."}</div>
            </div>
            <span class="badge badge-accent">${digestPool.length} titulares</span>
          </div>
          <div class="kpi-strip">
            <div class="kpi-mini"><div class="kpi-mini-label">Sesgo favorable</div><div class="kpi-mini-val text-pos">🟢 ${posCount}</div></div>
            <div class="kpi-mini"><div class="kpi-mini-label">Informativas</div><div class="kpi-mini-val">⚪ ${neuCount}</div></div>
            <div class="kpi-mini"><div class="kpi-mini-label">Precaución</div><div class="kpi-mini-val text-neg">🔴 ${negCount}</div></div>
            <div class="kpi-mini"><div class="kpi-mini-label">Próximo resultado</div><div class="kpi-mini-val" style="font-size:13.5px">${nextEarn ? `${esc(nextEarn.ticker)} · ${esc(fmtDateShort(nextEarn.date, true))}` : "—"}</div></div>
          </div>
          <div class="muted-box mt-12"><strong>Focos principales:</strong> ${esc(topSectorsTxt)}</div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">🔔 Alertas de caída diaria</div>
              <div class="card-subtitle">Aviso automático si alguna de tus acciones cae en el día</div>
            </div>
            <label class="flex-row text-tiny" style="font-weight:750;cursor:pointer">
              <input type="checkbox" id="al-enabled" ${as.enabled !== false ? "checked" : ""}/> Activas
            </label>
          </div>
          <div class="flex-row mb-12">
            <span class="text-tiny" style="font-weight:700">Umbral general:</span>
            <div class="seg-control">
              ${[3, 5, 7, 10].map((v) => `<button type="button" class="seg-btn ${Number(as.defaultThreshold) === v ? "active" : ""}" data-alth="${v}">-${v}%</button>`).join("")}
            </div>
          </div>
          <div class="flex-row mb-12">
            ${notifPerm === "granted"
              ? `<span class="badge badge-pos">Notificaciones permitidas ✓</span>`
              : (notifPerm === "denied"
                ? `<span class="badge badge-neg">Bloqueadas en el navegador</span>`
                : `<button type="button" class="btn-secondary" id="al-req-perm">Activar avisos del navegador</button>`)}
            <button type="button" class="btn-tiny btn-ghost" id="al-test-btn">Probar aviso</button>
          </div>
          ${alerts.length ? `
            <div style="display:flex;flex-direction:column;gap:6px">
              ${alerts.map((a) => `
                <div class="trade-row" style="padding:8px 11px;border-color:rgba(225,29,72,.35)">
                  <span><strong>${esc(a.ticker)}</strong> ${esc(a.name)}</span>
                  <strong class="text-neg">${a.dayPct.toFixed(1)}% (umbral -${a.threshold}%)</strong>
                </div>
              `).join("")}
            </div>
          ` : `<div class="muted-box" style="font-size:12px">Ninguna posición cae por debajo de tu umbral hoy. <br/><em>Nota: al ser una web/PWA gratuita sin servidor push, los avisos saltan al abrir o refrescar la app.</em></div>`}

          ${p.holdings.length ? `
            <div class="divider"></div>
            <div class="text-tiny mb-12" style="font-weight:700">Umbral personalizado por acción (ej. poner -10% o silenciar CCCC):</div>
            <div class="flex-row" style="gap:6px">
              <select id="al-tick-sel" class="filter-select" style="flex:1;min-width:110px">
                ${p.holdings.map((h) => `<option value="${esc(h.ticker)}">${esc(h.ticker)} (actual: ${(as.mutedTickers || []).includes(h.ticker) ? "silenciada" : `-${getAlertThreshold(h.ticker)}%`})</option>`).join("")}
              </select>
              <select id="al-tick-val" class="filter-select">
                <option value="default">General (-${as.defaultThreshold}%)</option>
                <option value="3">-3%</option>
                <option value="5">-5%</option>
                <option value="7">-7%</option>
                <option value="10">-10%</option>
                <option value="15">-15%</option>
                <option value="mute">Silenciar</option>
              </select>
              <button type="button" class="btn-secondary" id="al-tick-save">OK</button>
            </div>
          ` : ""}
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title">📅 Calendario de resultados</div>
            <div class="card-subtitle">Próximas presentaciones de resultados (con botón para guardar en Google Calendar)</div>
          </div>
          <div class="seg-control">
            <button type="button" class="seg-btn ${newsFilters.earningsScope === "mine" ? "active" : ""}" data-escope="mine">Mi cartera</button>
            <button type="button" class="seg-btn ${newsFilters.earningsScope === "all" ? "active" : ""}" data-escope="all">Todo el radar</button>
          </div>
        </div>
        ${shownEarnings.length ? `
          <div class="grid-3">
            ${shownEarnings.slice(0, 12).map((ev) => {
              const parts = (ev.date || "").split("-").map(Number);
              const day = parts[2] || "";
              const mon = monthsEs[(parts[1] || 1) - 1] || "";
              return `<div class="earnings-row">
                <div class="flex-row" style="min-width:0;flex:1">
                  <div class="earnings-date-box">
                    <div class="earnings-date-day">${day}</div>
                    <div class="earnings-date-mon">${mon}</div>
                  </div>
                  <div style="min-width:0">
                    <div style="font-weight:780;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ev.name)} <span class="text-tiny">${esc(ev.ticker)}</span></div>
                    <div class="text-tiny">${ev.daysAway === 0 ? "Hoy" : (ev.daysAway > 0 ? `En ${ev.daysAway} días` : `Hace ${Math.abs(ev.daysAway)} d`)} · ${ev.estimated ? "Estimado" : "Confirmado"}</div>
                  </div>
                </div>
                <a href="${googleCalendarUrl(ev)}" target="_blank" rel="noopener" class="btn-tiny btn-ghost" style="text-decoration:none">+ Cal</a>
              </div>`;
            }).join("")}
          </div>
        ` : `<div class="muted-box">No hay fechas de resultados próximas para este filtro.</div>`}
        <div class="flex-row mt-12">
          <input id="earn-add-ticker" class="filter-select" placeholder="Ticker (ej: GOOGL)" style="width:130px"/>
          <input id="earn-add-date" class="filter-select" type="date"/>
          <button type="button" class="btn-secondary" id="earn-add-btn">Guardar fecha confirmada</button>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title">📰 Noticias filtradas (${filteredArts.length})</div>
            <div class="card-subtitle">Actualización automática cada 24h desde fuentes públicas de mercado</div>
          </div>
        </div>
        <div class="chips-row mb-12">
          ${[["mine", "Mi cartera"], ["sectors", "Mis sectores"], ["watch", "Watchlist"], ["all", "Todo"]].map(([k, l]) =>
            `<button type="button" class="chip ${newsFilters.scope === k ? "active" : ""}" data-nscope="${k}">${l}</button>`
          ).join("")}
        </div>
        <div class="flex-row mb-12">
          <div class="search-bar" style="min-width:200px">
            <span>🔍</span>
            <input id="news-q" type="text" value="${esc(newsFilters.q)}" placeholder="Buscar por empresa, sector o tema (ej: IA, Ozempic, Moncler)..."/>
          </div>
          <div class="chips-row">
            ${topics.map((tp) => `<button type="button" class="chip ${newsFilters.topic === tp ? "active" : ""}" data-ntopic="${esc(tp)}">${esc(tp)}</button>`).join("")}
          </div>
        </div>

        ${filteredArts.length ? `
          <div class="grid-3">
            ${filteredArts.slice(0, 60).map((a) => {
              const sentCls = a.sentiment === "pos" ? "badge-pos" : (a.sentiment === "neg" ? "badge-neg" : "badge-neutral");
              const sentLbl = a.sentiment === "pos" ? "Positiva" : (a.sentiment === "neg" ? "Ojo" : "Neutra");
              return `<article class="news-card">
                <div class="flex-between">
                  <span class="badge badge-accent">${esc(a.ticker)} · ${esc(a.sector)}</span>
                  <span class="badge ${sentCls}">${sentLbl}</span>
                </div>
                <a class="news-title" href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.title)}</a>
                <p class="news-summary">${esc(a.summary)}</p>
                <div class="news-footer">
                  <span>${esc(a.topic)} · ${esc(a.source)}</span>
                  <span>${timeAgoEs(a.publishedAt)}</span>
                </div>
              </article>`;
            }).join("")}
          </div>
        ` : `<div class="muted-box">No hay noticias para este filtro todavía. Prueba con <strong>Mis sectores</strong> o <strong>Todo</strong>.</div>`}
      </div>
    `;

    // Wire events
    document.getElementById("al-enabled").onchange = (e) => {
      state.alertSettings.enabled = e.target.checked;
      saveState();
      syncDropAlerts(false);
      renderNewsView();
    };
    el.querySelectorAll("[data-alth]").forEach((b) => b.onclick = () => {
      state.alertSettings.defaultThreshold = Number(b.dataset.alth);
      saveState();
      syncDropAlerts(false);
      renderNewsView();
      showToast(`Umbral general fijado en -${b.dataset.alth}%`);
    });
    const reqBtn = document.getElementById("al-req-perm");
    if (reqBtn) reqBtn.onclick = async () => {
      if (!("Notification" in window)) return showToast("Este navegador no soporta notificaciones");
      const res = await Notification.requestPermission();
      renderNewsView();
      if (res === "granted") {
        showToast("Notificaciones activadas ✓");
        syncDropAlerts(true);
      } else {
        showToast("Permiso no concedido");
      }
    };
    document.getElementById("al-test-btn").onclick = () => {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("CarteraLab · Aviso de prueba", {
          body: "Si alguna acción cae por debajo de tu umbral, te avisaré así al abrir la app.",
          icon: "./icon-192.png"
        });
      }
      showToast("Alerta de prueba enviada (simula caída -5%) 🔔");
    };
    const saveTickBtn = document.getElementById("al-tick-save");
    if (saveTickBtn) saveTickBtn.onclick = () => {
      const tk = document.getElementById("al-tick-sel").value;
      const val = document.getElementById("al-tick-val").value;
      state.alertSettings.mutedTickers = (state.alertSettings.mutedTickers || []).filter((x) => x !== tk);
      if (val === "default") { delete state.alertSettings.perTicker[tk]; }
      else if (val === "mute") { state.alertSettings.mutedTickers.push(tk); delete state.alertSettings.perTicker[tk]; }
      else { state.alertSettings.perTicker[tk] = Number(val); }
      saveState();
      syncDropAlerts(false);
      renderNewsView();
      showToast(`Regla actualizada para ${tk}`);
    };

    el.querySelectorAll("[data-escope]").forEach((b) => b.onclick = () => { newsFilters.earningsScope = b.dataset.escope; renderNewsView(); });
    document.getElementById("earn-add-btn").onclick = () => {
      const tk = resolveTickerAlias(document.getElementById("earn-add-ticker").value);
      const dt = document.getElementById("earn-add-date").value;
      if (!tk || !dt) return showToast("Pon un ticker y una fecha");
      state.customEarnings[tk] = dt;
      saveState();
      renderNewsView();
      showToast(`Fecha de resultados guardada para ${tk}`);
    };

    el.querySelectorAll("[data-nscope]").forEach((b) => b.onclick = () => { newsFilters.scope = b.dataset.nscope; renderNewsView(); });
    el.querySelectorAll("[data-ntopic]").forEach((b) => b.onclick = () => { newsFilters.topic = b.dataset.ntopic; renderNewsView(); });
    const nqEl = document.getElementById("news-q");
    if (nqEl) nqEl.oninput = () => {
      newsFilters.q = nqEl.value;
      const pos = nqEl.selectionStart;
      renderNewsView();
      const next = document.getElementById("news-q");
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    };
  }

  /* ==================== COMPARE VIEW ==================== */
  function renderCompareView() {
    const el = document.getElementById("view-compare");
    const p = computePortfolio();
    const selected = state.compareTickers.filter((t) => !!t).slice(0, 5);
    const ownedSet = new Set(p.holdings.map((h) => h.ticker));
    const aligned = alignSeries(selected, compareRange);

    // Base 100 / Investment amount simulation
    const lineSeries = selected.map((t, idx) => {
      const vals = aligned.valuesByTicker[t] || [];
      const firstValid = vals.find((v) => Number.isFinite(v) && v > 0);
      const scaled = vals.map((v) => (firstValid && Number.isFinite(v) ? (v / firstValid) * compareAmount : null));
      return {
        label: `${getAssetMeta(t).name} (${t})`,
        shortLabel: t,
        values: scaled,
        color: COLORS[idx % COLORS.length]
      };
    });

    // Scatter points (selected + user holdings lightly)
    const scatterPool = [...new Set([...selected, ...p.holdings.map((h) => h.ticker)])].slice(0, 12);
    const scatterPoints = scatterPool.map((t) => {
      const q = getMarketQuote(t);
      const selIdx = selected.indexOf(t);
      return {
        ticker: t,
        label: t.replace(/\.(AS|DE|MC|PA|MI|CO)$/, ""),
        x: q?.stats?.vol1y,
        y: q?.stats?.r1y,
        radius: selIdx >= 0 ? 11 : 7,
        color: selIdx >= 0 ? COLORS[selIdx % COLORS.length] : "rgba(148,163,184,0.65)"
      };
    });

    // Radar normalized scores (0-100)
    const radarSeries = selected.map((t, idx) => {
      const m = getAssetMeta(t);
      const s = getMarketQuote(t)?.stats || {};
      const retScore = Math.max(10, Math.min(100, 50 + (s.r1y ?? 0) * 1.1));
      const stabScore = Math.max(10, Math.min(100, 100 - (s.vol1y ?? 25) * 1.45));
      const divScore = Math.max(8, Math.min(100, (m.divYield || 0) * 20));
      const momScore = Math.max(10, Math.min(100, 50 + (s.r3m ?? 0) * 1.8));
      const valScore = m.pe ? Math.max(15, Math.min(100, 115 - m.pe * 1.7)) : 55;
      return { label: t, color: COLORS[idx % COLORS.length], values: [retScore, stabScore, divScore, momScore, valScore] };
    });

    // Correlation Matrix
    const corrCols = `repeat(${selected.length + 1}, minmax(56px, 1fr))`;

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Selector cara a cara (hasta 5)</div>
            <div class="card-subtitle">Mezcla tus empresas con candidatas nuevas o ETFs para ver quién gana y quién diversifica</div>
          </div>
          <button class="btn-secondary" id="btn-random-duel">🎲 Duelo al azar</button>
        </div>

        <div class="chips-row mb-12">
          ${selected.map((t, idx) => `
            <span class="chip active">
              <span class="chip-dot" style="background:${COLORS[idx % COLORS.length]}"></span>
              <strong>${esc(t)}</strong>
              <span class="text-tiny" style="color:inherit;opacity:.8">${esc(getAssetMeta(t).name.slice(0, 16))}</span>
              ${selected.length > 1 ? `<button class="chip-remove" data-crem="${t}" aria-label="Quitar ${t}">✕</button>` : ""}
            </span>
          `).join("")}
        </div>

        <div class="flex-row mb-12">
          <div class="search-dropdown" style="flex:1;min-width:220px">
            <div class="search-bar">
              <span>🔍</span>
              <input id="compare-search" type="text" placeholder="Añadir empresa o ETF (ej: ASML, Apple, Coca-Cola, RHM)..." autocomplete="off"/>
            </div>
            <div class="search-results" id="compare-search-results" hidden></div>
          </div>
        </div>

        <div class="chips-row">
          <span class="text-tiny" style="font-weight:700">Rápidos:</span>
          ${[...new Set([...p.holdings.map((h) => h.ticker), "IWDA.AS", "SXR8.DE", "ASML.AS", "BRK-B", "LLY", "RHM.DE"])].filter((t) => !selected.includes(t)).slice(0, 8).map((t) =>
            `<button class="chip" data-cadd="${t}">+ ${esc(t)}</button>`
          ).join("")}
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title" id="compare-sim-title">¿Qué habría pasado con ${fmtMoney(compareAmount, state.displayCurrency, { decimals: 0 })}?</div>
            <div class="card-subtitle">Comparativa normalizada desde el inicio del periodo elegido</div>
          </div>
          <div class="flex-row">
            <label class="flex-row text-tiny" style="font-weight:700">
              <span>Simular:</span>
              <input id="compare-amount-slider" type="range" min="500" max="20000" step="500" value="${compareAmount}" style="width:110px"/>
            </label>
            <div class="seg-control">
              ${[["1m", "1M"], ["3m", "3M"], ["6m", "6M"], ["ytd", "YTD"], ["1y", "1A"], ["2y", "2A"]].map(([k, l]) =>
                `<button class="seg-btn ${compareRange === k ? "active" : ""}" data-crange="${k}">${l}</button>`
              ).join("")}
            </div>
          </div>
        </div>
        <div class="chart-box tall" id="compare-line-chart"></div>
      </div>

      <div class="grid-2 mt-16">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Perfil en Radar</div>
              <div class="card-subtitle">Retorno · Estabilidad · Dividendo · Momento · Precio/PER</div>
            </div>
          </div>
          <div class="chart-box radar" id="compare-radar-chart"></div>
        </div>
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Riesgo vs Rentabilidad (1 año)</div>
              <div class="card-subtitle">Las de arriba a la izquierda dan más alegría con menos susto</div>
            </div>
          </div>
          <div class="chart-box" id="compare-scatter-chart"></div>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title">Tabla lado a lado</div>
            <div class="card-subtitle">Toca una fila para abrir la ficha detallada</div>
          </div>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Empresa</th><th>Precio</th><th>1M</th><th>3M</th><th>1A</th><th>2A</th>
                <th>Volatilidad</th><th>Caída máx.</th><th>Div.</th><th>PER</th><th>Sector</th><th>Cartera</th>
              </tr>
            </thead>
            <tbody>
              ${selected.map((t, idx) => {
                const m = getAssetMeta(t);
                const q = getMarketQuote(t);
                const s = q?.stats || {};
                return `<tr style="cursor:pointer" data-open-asset="${t}">
                  <td><span class="chip-dot" style="display:inline-block;margin-right:7px;background:${COLORS[idx % COLORS.length]}"></span>${esc(m.name)} <span class="text-tiny">${esc(t)}</span></td>
                  <td>${q ? fmtMoney(q.price, q.currency || m.currency) : "—"}</td>
                  <td class="${(s.r1m ?? 0) >= 0 ? "text-pos" : "text-neg"}">${fmtPct(s.r1m)}</td>
                  <td class="${(s.r3m ?? 0) >= 0 ? "text-pos" : "text-neg"}">${fmtPct(s.r3m)}</td>
                  <td class="${(s.r1y ?? 0) >= 0 ? "text-pos" : "text-neg"}"><strong>${fmtPct(s.r1y)}</strong></td>
                  <td class="${(s.r2y ?? 0) >= 0 ? "text-pos" : "text-neg"}">${fmtPct(s.r2y)}</td>
                  <td>${Number.isFinite(s.vol1y) ? `${s.vol1y.toFixed(1)}%` : "—"}</td>
                  <td class="text-neg">${Number.isFinite(s.maxDd1y) ? `${s.maxDd1y.toFixed(1)}%` : "—"}</td>
                  <td>${m.divYield ? `${m.divYield.toFixed(1)}%` : "—"}</td>
                  <td>${m.pe ? m.pe.toFixed(1) : "—"}</td>
                  <td><span class="badge badge-neutral">${esc(m.sector)}</span></td>
                  <td>${ownedSet.has(t) ? `<span class="badge badge-pos">Sí</span>` : `<span class="badge badge-neutral">No</span>`}</td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>

      ${selected.length >= 2 ? `
      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title">Matriz de correlación</div>
            <div class="card-subtitle">Verde/baja (&lt; 0.35) = diversifican genial · Roja/alta (&gt; 0.70) = se mueven casi igual</div>
          </div>
        </div>
        <div class="table-scroll">
          <div class="corr-grid" style="grid-template-columns:${corrCols}">
            <div class="corr-header"></div>
            ${selected.map((t) => `<div class="corr-header">${esc(t.replace(/\..+$/, ""))}</div>`).join("")}
            ${selected.map((r) => `
              <div class="corr-header" style="display:grid;place-items:center">${esc(r.replace(/\..+$/, ""))}</div>
              ${selected.map((c) => {
                const v = computeCorrelation(r, c);
                if (v === null) return `<div class="corr-cell" style="background:var(--fill)">—</div>`;
                const bg = r === c
                  ? "var(--fill)"
                  : v >= 0.72
                    ? "rgba(225, 29, 72, 0.22)"
                    : v >= 0.40
                      ? "rgba(245, 158, 11, 0.18)"
                      : "rgba(16, 185, 129, 0.24)";
                return `<div class="corr-cell" style="background:${bg}">${v.toFixed(2)}</div>`;
              }).join("")}
            `).join("")}
          </div>
        </div>
      </div>` : ""}
    `;

    // Render charts
    window.CLCharts.renderLineChart(document.getElementById("compare-line-chart"), {
      labels: aligned.dates,
      series: lineSeries,
      height: 280,
      zeroLine: compareAmount,
      yFormatter: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0),
      valueFormatter: (v) => fmtMoney(v, state.displayCurrency, { decimals: 0 }),
      dateFormatter: fmtDateShort
    });
    window.CLCharts.renderRadar(document.getElementById("compare-radar-chart"), {
      axes: ["Retorno", "Estabilidad", "Dividendo", "Momento", "Valoración"],
      series: radarSeries
    });
    window.CLCharts.renderScatter(document.getElementById("compare-scatter-chart"), {
      points: scatterPoints,
      onSelect: (pt) => openAssetModal(pt.ticker)
    });

    // Bindings
    el.querySelectorAll("[data-crem]").forEach((b) => b.onclick = () => {
      state.compareTickers = state.compareTickers.filter((t) => t !== b.dataset.crem);
      saveState();
      renderCompareView();
    });
    el.querySelectorAll("[data-cadd]").forEach((b) => b.onclick = () => addCompareTicker(b.dataset.cadd));
    el.querySelectorAll("[data-crange]").forEach((b) => b.onclick = () => { compareRange = b.dataset.crange; renderCompareView(); });
    el.querySelectorAll("[data-open-asset]").forEach((r) => r.onclick = () => openAssetModal(r.dataset.openAsset));
    document.getElementById("compare-amount-slider").oninput = (e) => {
      compareAmount = Number(e.target.value);
      const tEl = document.getElementById("compare-sim-title");
      if (tEl) tEl.textContent = `¿Qué habría pasado con ${fmtMoney(compareAmount, state.displayCurrency, { decimals: 0 })}?`;
      const updSeries = selected.map((t, idx) => {
        const vals = aligned.valuesByTicker[t] || [];
        const firstValid = vals.find((v) => Number.isFinite(v) && v > 0);
        return {
          label: `${getAssetMeta(t).name} (${t})`,
          shortLabel: t,
          values: vals.map((v) => (firstValid && Number.isFinite(v) ? (v / firstValid) * compareAmount : null)),
          color: COLORS[idx % COLORS.length]
        };
      });
      window.CLCharts.renderLineChart(document.getElementById("compare-line-chart"), {
        labels: aligned.dates,
        series: updSeries,
        height: 280,
        zeroLine: compareAmount,
        yFormatter: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0),
        valueFormatter: (v) => fmtMoney(v, state.displayCurrency, { decimals: 0 }),
        dateFormatter: fmtDateShort
      });
    };
    document.getElementById("btn-random-duel").onclick = () => {
      const pool = universe.filter((a) => !!getMarketQuote(a.ticker));
      if (pool.length < 3) return;
      const pick = [];
      while (pick.length < 3) {
        const a = pool[Math.floor(Math.random() * pool.length)].ticker;
        if (!pick.includes(a)) pick.push(a);
      }
      state.compareTickers = pick;
      saveState();
      renderCompareView();
      showToast(`Duelo servido: ${pick.join(" vs ")} 🎲`);
    };

    wireAssetSearch("compare-search", "compare-search-results", (ticker) => addCompareTicker(ticker));
  }

  function addCompareTicker(ticker) {
    const sym = String(ticker || "").toUpperCase();
    if (state.compareTickers.includes(sym)) return;
    if (state.compareTickers.length >= 5) {
      showToast("Máximo 5 empresas a la vez; quita una primero");
      return;
    }
    state.compareTickers.push(sym);
    saveState();
    renderCompareView();
  }

  function wireAssetSearch(inputId, resultsId, onPick) {
    const inp = document.getElementById(inputId);
    const box = document.getElementById(resultsId);
    if (!inp || !box) return;
    inp.addEventListener("input", () => {
      const q = inp.value.trim().toLowerCase();
      if (!q) { box.hidden = true; return; }
      const hits = allKnownAssets().filter((a) =>
        a.ticker.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || (a.sector || "").toLowerCase().includes(q)
      ).slice(0, 8);
      if (!hits.length) {
        box.innerHTML = `<div class="muted-box" style="margin:4px">Sin coincidencias en el radar.</div>`;
      } else {
        box.innerHTML = hits.map((a) => `
          <button type="button" class="search-result-item" data-pick="${esc(a.ticker)}">
            <span><strong>${esc(a.name)}</strong> <span class="text-tiny">${esc(a.ticker)}</span></span>
            <span class="badge badge-neutral">${esc(a.sector)}</span>
          </button>
        `).join("");
      }
      box.hidden = false;
      box.querySelectorAll("[data-pick]").forEach((b) => {
        b.onclick = () => {
          inp.value = "";
          box.hidden = true;
          onPick(b.dataset.pick);
        };
      });
    });
  }

  /* ==================== DISCOVER VIEW ==================== */
  function renderDiscoverView() {
    const el = document.getElementById("view-discover");
    const p = computePortfolio();
    const sectors = ["Todos", ...new Set(universe.map((a) => a.sector))];
    const regions = ["Todas", "EEUU", "Europa", "España", "China", "Asia", "Global"];
    const styles = ["Todos", "Calidad", "Growth", "Value", "Dividendo", "Defensivo", "Jajas"];

    const enriched = universe.map((a) => {
      const q = getMarketQuote(a.ticker);
      const match = scoreCandidate(a, p);
      return { asset: a, quote: q, stats: q?.stats || {}, match };
    });

    // Spotlights
    const onSale = [...enriched].filter((e) => !e.match.isOwned && (e.stats.fromHigh52w ?? 0) < -8)
      .sort((a, b) => (a.stats.fromHigh52w ?? 0) - (b.stats.fromHigh52w ?? 0))[0];
    const lowCorr = [...enriched].filter((e) => !e.match.isOwned && e.match.avgCorr !== null)
      .sort((a, b) => a.match.avgCorr - b.match.avgCorr)[0];
    const divKing = [...enriched].filter((e) => !e.match.isOwned && (e.asset.divYield || 0) >= 3)
      .sort((a, b) => (b.asset.divYield || 0) - (a.asset.divYield || 0))[0];
    const jajasPick = [...enriched].filter((e) => (e.asset.style || []).includes("Jajas"))
      .sort((a, b) => (b.stats.vol1y || 0) - (a.stats.vol1y || 0))[0];

    const spotlights = [
      onSale && { tag: "🏷️ En rebajas desde máximos", item: onSale, metric: `${onSale.stats.fromHigh52w.toFixed(1)}% vs máx.` },
      lowCorr && { tag: "🧊 Baja correlación contigo", item: lowCorr, metric: `Corr. ${lowCorr.match.avgCorr.toFixed(2)}` },
      divKing && { tag: "💸 Máquina de dividendos", item: divKing, metric: `${divKing.asset.divYield.toFixed(1)}% div.` },
      jajasPick && { tag: "🚀 Modo montaña rusa", item: jajasPick, metric: `Vol. ${jajasPick.stats.vol1y?.toFixed(0) || "—"}%` }
    ].filter(Boolean);

    // Filtered grid
    const f = discoverFilters;
    let list = enriched.filter((e) => {
      const a = e.asset;
      if (f.q) {
        const q = f.q.toLowerCase();
        if (!(a.ticker.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.tagline.toLowerCase().includes(q) || a.sector.toLowerCase().includes(q))) return false;
      }
      if (f.sector !== "Todos" && a.sector !== f.sector) return false;
      if (f.region !== "Todas" && a.region !== f.region) return false;
      if (f.style !== "Todos" && !(a.style || []).includes(f.style)) return false;
      if (f.hideOwned && e.match.isOwned) return false;
      if (f.onlyWatch && !state.watchlist.includes(a.ticker)) return false;
      return true;
    });

    list.sort((a, b) => {
      if (f.sort === "r1y") return (b.stats.r1y ?? -999) - (a.stats.r1y ?? -999);
      if (f.sort === "div") return (b.asset.divYield || 0) - (a.asset.divYield || 0);
      if (f.sort === "lowVol") return (a.stats.vol1y ?? 999) - (b.stats.vol1y ?? 999);
      if (f.sort === "discount") return (a.stats.fromHigh52w ?? 999) - (b.stats.fromHigh52w ?? 999);
      return b.match.score - a.match.score;
    });

    el.innerHTML = `
      <div class="spotlight-strip">
        ${spotlights.map((sp) => `
          <div class="spotlight-card" data-open-asset="${sp.item.asset.ticker}">
            <div class="spotlight-tag">${sp.tag}</div>
            <div class="spotlight-name">${esc(sp.item.asset.name)} <span class="text-tiny">${esc(sp.item.asset.ticker)}</span></div>
            <div class="spotlight-sub">${esc(sp.item.asset.sector)} · ${esc(sp.item.asset.country)}</div>
            <div class="spotlight-bottom">
              <span class="badge badge-accent">${esc(sp.metric)}</span>
              ${window.CLCharts.makeSparkline((sp.item.quote?.series || []).slice(-26).map((x) => x[1]), { width: 70, height: 24 })}
            </div>
          </div>
        `).join("")}
      </div>

      <div class="card mt-16">
        <div class="flex-row mb-12">
          <div class="search-bar">
            <span>🔍</span>
            <input id="disc-search" type="text" value="${esc(f.q)}" placeholder="Buscar por nombre, ticker, sector o idea (ej: IA, lujo, España, robot)..."/>
          </div>
          <select id="disc-sort" class="icon-pill" style="padding:0 12px;height:40px;border-radius:14px">
            <option value="match" ${f.sort === "match" ? "selected" : ""}>Ordenar: Afinidad con mi cartera</option>
            <option value="r1y" ${f.sort === "r1y" ? "selected" : ""}>Ordenar: Mejor año (1A)</option>
            <option value="discount" ${f.sort === "discount" ? "selected" : ""}>Ordenar: Mayor caída desde máx.</option>
            <option value="div" ${f.sort === "div" ? "selected" : ""}>Ordenar: Mayor dividendo</option>
            <option value="lowVol" ${f.sort === "lowVol" ? "selected" : ""}>Ordenar: Más tranquilas</option>
          </select>
        </div>

        <div class="chips-row mb-12">
          ${regions.map((r) => `<button class="chip ${f.region === r ? "active" : ""}" data-dregion="${r}">${r}</button>`).join("")}
          <button class="chip ${f.hideOwned ? "active" : ""}" id="disc-hide-owned">Ocultar las mías</button>
          <button class="chip ${f.onlyWatch ? "active" : ""}" id="disc-only-watch">★ Watchlist (${state.watchlist.length})</button>
        </div>

        <div class="chips-row mb-12">
          ${styles.map((s) => `<button class="chip ${f.style === s ? "active" : ""}" data-dstyle="${s}">${s === "Jajas" ? "🚀 Jajas" : s}</button>`).join("")}
        </div>

        <div class="chips-row">
          ${sectors.map((s) => `<button class="chip ${f.sector === s ? "active" : ""}" data-dsector="${s}">${s}</button>`).join("")}
        </div>
      </div>

      <div class="section-eyebrow">
        <h3>${list.length} ideas en el radar</h3>
        <span class="text-tiny">La afinidad premia sectores, regiones y activos poco correlados con lo que ya llevas</span>
      </div>

      <div class="grid-3">
        ${list.map(({ asset, quote, stats, match }) => {
          const isWatch = state.watchlist.includes(asset.ticker);
          const sparkVals = (quote?.series || []).slice(-26).map((x) => x[1]);
          return `
            <article class="discover-card">
              <div class="discover-top">
                <div class="asset-identity" style="cursor:pointer" data-open-asset="${asset.ticker}">
                  <div class="asset-avatar" style="background:${avatarColor(asset.ticker)}">${esc(asset.ticker.replace(/\..+$/, "").replace("-", "").slice(0, 4))}</div>
                  <div class="asset-name-wrap">
                    <div class="asset-name">${esc(asset.name)}</div>
                    <div class="asset-meta">${esc(asset.ticker)} · ${esc(asset.country)} · ${esc(asset.sector)}</div>
                  </div>
                </div>
                <span class="match-pill ${match.score >= 76 ? "high" : ""}">${match.isOwned ? "En cartera" : `${match.score}% match`}</span>
              </div>

              <div class="flex-between">
                <div>
                  <div style="font-size:18px;font-weight:820;font-variant-numeric:tabular-nums">${quote ? fmtMoney(quote.price, quote.currency || asset.currency) : "—"}</div>
                  <div class="discover-reason">${esc(match.reason)}</div>
                </div>
                ${window.CLCharts.makeSparkline(sparkVals, { width: 88, height: 32 })}
              </div>

              <p class="discover-tagline">${esc(asset.tagline)}</p>
              <div class="discover-risk"><strong>Ojo:</strong> ${esc(asset.risk)}</div>

              <div class="discover-stats">
                <div class="d-stat"><div class="d-stat-l">1A</div><div class="d-stat-v ${(stats.r1y ?? 0) >= 0 ? "text-pos" : "text-neg"}">${fmtPct(stats.r1y, true, 0)}</div></div>
                <div class="d-stat"><div class="d-stat-l">Vol.</div><div class="d-stat-v">${stats.vol1y ? `${stats.vol1y.toFixed(0)}%` : "—"}</div></div>
                <div class="d-stat"><div class="d-stat-l">Div.</div><div class="d-stat-v">${asset.divYield ? `${asset.divYield.toFixed(1)}%` : "0%"}</div></div>
                <div class="d-stat"><div class="d-stat-l">PER</div><div class="d-stat-v">${asset.pe ? asset.pe.toFixed(0) : "—"}</div></div>
              </div>

              <div class="discover-actions">
                <button class="btn-secondary" data-dcomp="${asset.ticker}">+ Comparar</button>
                <button class="btn-primary" data-dbuy="${asset.ticker}">+ Compra</button>
                <button class="star-btn ${isWatch ? "active" : ""}" data-dwatch="${asset.ticker}" title="Watchlist">${isWatch ? "★" : "☆"}</button>
              </div>
            </article>
          `;
        }).join("")}
      </div>
    `;

    const si = document.getElementById("disc-search");
    si.addEventListener("input", () => {
      discoverFilters.q = si.value;
      const pos = si.selectionStart;
      renderDiscoverView();
      const next = document.getElementById("disc-search");
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    document.getElementById("disc-sort").onchange = (e) => { discoverFilters.sort = e.target.value; renderDiscoverView(); };
    document.getElementById("disc-hide-owned").onclick = () => { discoverFilters.hideOwned = !discoverFilters.hideOwned; renderDiscoverView(); };
    document.getElementById("disc-only-watch").onclick = () => { discoverFilters.onlyWatch = !discoverFilters.onlyWatch; renderDiscoverView(); };
    el.querySelectorAll("[data-dregion]").forEach((b) => b.onclick = () => { discoverFilters.region = b.dataset.dregion; renderDiscoverView(); });
    el.querySelectorAll("[data-dstyle]").forEach((b) => b.onclick = () => { discoverFilters.style = b.dataset.dstyle; renderDiscoverView(); });
    el.querySelectorAll("[data-dsector]").forEach((b) => b.onclick = () => { discoverFilters.sector = b.dataset.dsector; renderDiscoverView(); });
    el.querySelectorAll("[data-open-asset]").forEach((b) => b.onclick = () => openAssetModal(b.dataset.openAsset));
    el.querySelectorAll("[data-dcomp]").forEach((b) => b.onclick = () => {
      addCompareTicker(b.dataset.dcomp);
      switchTab("compare");
    });
    el.querySelectorAll("[data-dbuy]").forEach((b) => b.onclick = () => openTradeModal(b.dataset.dbuy));
    el.querySelectorAll("[data-dwatch]").forEach((b) => b.onclick = () => {
      const t = b.dataset.dwatch;
      if (state.watchlist.includes(t)) state.watchlist = state.watchlist.filter((x) => x !== t);
      else state.watchlist.push(t);
      saveState();
      renderDiscoverView();
    });
  }

  // Smart CSV / Broker parser (Trading 212, Revolut, or simple TICKER;FECHA;ACCIONES;PRECIO)
  function splitCsvLine(line, sep) {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  function parseFlexibleNum(raw) {
    if (raw === null || raw === undefined) return NaN;
    let s = String(raw).replace(/[\s$€£¥]/g, "").replace(/^[A-Z]{3}/i, "").trim();
    if (!s) return NaN;
    if (s.includes(",") && s.includes(".")) {
      if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
      else s = s.replace(/,/g, "");
    } else if (s.includes(",")) {
      s = s.replace(",", ".");
    }
    return Number(s);
  }

  function normalizeBrokerTicker(rawTicker, name = "", currency = "") {
    let t = String(rawTicker || "").trim().toUpperCase();
    const n = String(name || "").toLowerCase();
    const c = String(currency || "").trim().toUpperCase();
    const alwaysMap = {
      "BRK.B": "BRK-B", "BRKB": "BRK-B",
      "VWCE": "VWCE.DE", "IWDA": "IWDA.AS", "SXR8": "SXR8.DE", "EUNL": "EUNL.DE",
      "CSPX": "CSPX.AS", "QDVE": "QDVE.DE", "MEUD": "MEUD.PA", "SGLD": "SGLD.MI",
      "NOVOB": "NOVO-B.CO", "NOVO.B": "NOVO-B.CO"
    };
    if (alwaysMap[t]) return alwaysMap[t];
    // Ambiguous tickers that also exist in the US: only map to EU suffix when EUR or company name clearly matches
    const euMap = {
      "RZ2": ["RZ2.DE", "veralto"],
      "NOV": ["NOV.DE", "novo"],
      "ASML": ["ASML.AS", "asml"],
      "SAP": ["SAP.DE", "sap"],
      "ALV": ["ALV.DE", "allianz"],
      "RHM": ["RHM.DE", "rheinmetall"],
      "SIE": ["SIE.DE", "siemens"],
      "ITX": ["ITX.MC", "inditex"],
      "IBE": ["IBE.MC", "iberdrola"],
      "SAN": ["SAN.MC", "santander"],
      "BBVA": ["BBVA.MC", "bbva"],
      "TEF": ["TEF.MC", "telefonica", "telefónica"],
      "REP": ["REP.MC", "repsol"],
      "MC": ["MC.PA", "lvmh"],
      "RMS": ["RMS.PA", "hermes", "hermès"],
      "AIR": ["AIR.PA", "airbus"],
      "SU": ["SU.PA", "schneider"]
    };
    if (euMap[t]) {
      const [euTicker, ...kw] = euMap[t];
      if (c === "EUR" || kw.some((k) => n.includes(k))) return euTicker;
    }
    return t;
  }

  function parseFlexibleDate(raw) {
    const s = String(raw || "").trim();
    const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const dmy = s.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return new Date().toISOString().slice(0, 10);
  }

  function parseAnyTradesText(text) {
    const cleanText = String(text || "").replace(/^\uFEFF/, "").trim();
    if (!cleanText) return { rows: [], format: "vacío", skipped: 0 };

    // 1) JSON array or backup object
    if (cleanText.startsWith("[") || cleanText.startsWith("{")) {
      try {
        const data = JSON.parse(cleanText);
        const arr = Array.isArray(data) ? data : (Array.isArray(data.trades) ? data.trades : null);
        if (arr) {
          const rows = arr.filter((t) => t && t.ticker && Number(t.shares) > 0).map((t) => ({
            id: t.id || ("t" + Math.random().toString(36).slice(2, 9)),
            side: t.side === "sell" ? "sell" : "buy",
            ticker: normalizeBrokerTicker(t.ticker),
            date: parseFlexibleDate(t.date),
            shares: Number(t.shares),
            price: Number(t.price) || 0,
            currency: (t.currency || getAssetMeta(t.ticker).currency || "EUR").toUpperCase(),
            fee: Number(t.fee) || 0,
            note: t.note || "Importado JSON"
          }));
          return { rows, format: "JSON", skipped: arr.length - rows.length, rawState: Array.isArray(data) ? null : data };
        }
      } catch (_) {}
    }

    // Split concatenated multi-year Trading 212 headers glued onto the end of a line without a newline
    const normalizedText = cleanText.replace(/([^\r\n])(Action,Time(?:\s*\(UTC\))?,)/g, "$1\n$2");
    const lines = normalizedText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return { rows: [], format: "vacío", skipped: 0 };

    const first = lines[0];
    const sep = (first.split(";").length > first.split(",").length) ? ";" : ((first.split("\t").length > first.split(",").length) ? "\t" : ",");
    const header = splitCsvLine(first, sep).map((h) => h.toLowerCase());

    const rows = [];
    let skipped = 0;

    // 2) Trading 212 CSV (supports multiple concatenated yearly headers with differing columns!)
    if (header.includes("action") && header.some((h) => h.includes("no. of shares")) && header.includes("ticker")) {
      const buildT212Idx = (hdr) => {
        const find = (pred) => hdr.findIndex(pred);
        return {
          iAct: find((h) => h === "action"),
          iTime: find((h) => h === "time" || h === "time (utc)" || h === "date"),
          iTick: find((h) => h === "ticker"),
          iName: find((h) => h === "name"),
          iShares: find((h) => h.includes("no. of shares")),
          iPrice: find((h) => h === "price / share"),
          iCur: find((h) => h === "currency (price / share)"),
          iTotal: find((h) => h === "total"),
          iTotalCur: find((h) => h === "currency (total)"),
          iFxFee: find((h) => h.includes("currency conversion fee") && !h.includes("currency (")),
          iStamp: find((h) => h.includes("stamp duty")),
          iFinra: find((h) => h.includes("finra"))
        };
      };
      let map = buildT212Idx(header);

      for (let r = 1; r < lines.length; r++) {
        const cols = splitCsvLine(lines[r], sep);
        const colLow0 = (cols[0] || "").toLowerCase();
        // Refresh column mapping when a new year's header appears mid-file
        if (colLow0 === "action") {
          map = buildT212Idx(cols.map((h) => h.toLowerCase()));
          continue;
        }
        const act = (cols[map.iAct] || "").toLowerCase();
        const isBuy = act.includes("buy");
        const isSell = act.includes("sell");
        if (!isBuy && !isSell) { skipped++; continue; }
        const name = map.iName >= 0 ? cols[map.iName] : "";
        const rawCur = (map.iCur >= 0 ? cols[map.iCur] : "").trim();
        const currency = (rawCur || getAssetMeta(cols[map.iTick]).currency || "EUR").toUpperCase();
        const ticker = normalizeBrokerTicker(cols[map.iTick], name, currency);
        const shares = parseFlexibleNum(cols[map.iShares]);
        let price = parseFlexibleNum(cols[map.iPrice]);
        let finalCur = currency;
        if (rawCur === "GBp" || currency === "GBX") {
          price = price / 100;
          finalCur = "GBP";
        }
        const totalAmt = map.iTotal >= 0 ? parseFlexibleNum(cols[map.iTotal]) : NaN;
        const totalCur = (map.iTotalCur >= 0 ? cols[map.iTotalCur] : "").trim().toUpperCase();
        const totalEur = (totalCur === "EUR" && Number.isFinite(totalAmt) && totalAmt > 0) ? totalAmt : undefined;
        const fee = [map.iFxFee, map.iStamp, map.iFinra].reduce((sum, k) => sum + (k >= 0 ? (parseFlexibleNum(cols[k]) || 0) : 0), 0);
        if (ticker && Number.isFinite(shares) && shares > 0 && Number.isFinite(price) && price > 0) {
          rows.push({
            id: "t" + Math.random().toString(36).slice(2, 9),
            side: isSell ? "sell" : "buy",
            ticker,
            date: parseFlexibleDate(cols[map.iTime]),
            shares,
            price,
            currency: finalCur,
            totalEur,
            fee: round2(fee) || 0,
            note: "Trading 212"
          });
        } else {
          skipped++;
        }
      }
      return { rows, format: "Trading 212 CSV", skipped };
    }

    // 3) Trade Republic CSV (datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,...)
    if (header.includes("category") && header.includes("type") && header.includes("shares") && header.includes("price") && (header.includes("symbol") || header.includes("isin"))) {
      const idx = (pred) => header.findIndex(pred);
      const iCat = idx((h) => h === "category");
      const iType = idx((h) => h === "type");
      const iDate = idx((h) => h === "date");
      const iDt = idx((h) => h === "datetime");
      const iName = idx((h) => h === "name");
      const iSym = idx((h) => h === "symbol" || h === "isin");
      const iShares = idx((h) => h === "shares");
      const iPrice = idx((h) => h === "price");
      const iAmt = idx((h) => h === "amount");
      const iFee = idx((h) => h === "fee");
      const iTax = idx((h) => h === "tax");
      const iCur = idx((h) => h === "currency");

      for (let r = 1; r < lines.length; r++) {
        const cols = splitCsvLine(lines[r], sep);
        const cat = (iCat >= 0 ? cols[iCat] : "").toUpperCase();
        const typ = (cols[iType] || "").toUpperCase();
        const isBuy = typ === "BUY" || typ.includes("BUY");
        const isSell = typ === "SELL" || typ.includes("SELL");
        if ((cat && cat !== "TRADING") || (!isBuy && !isSell)) { skipped++; continue; }

        const rawSym = (iSym >= 0 ? cols[iSym] : "").trim().toUpperCase();
        const name = iName >= 0 ? cols[iName] : "";
        const currency = ((iCur >= 0 ? cols[iCur] : "") || "EUR").toUpperCase();
        let ticker = resolveTickerAlias(rawSym, currency);
        if (ticker === rawSym && !ISIN_TO_TICKER[rawSym]) {
          // Friendly fallback by company name if an unknown ISIN appears
          const nmLow = name.toLowerCase();
          if (nmLow.includes("moncler")) ticker = "MONC.MI";
          else if (nmLow.includes("core s&p 500") && currency === "EUR") ticker = "SXR8.DE";
          else if (nmLow.includes("msci world") && currency === "EUR") ticker = "IWDA.AS";
          else if (nmLow.includes("all-world") && currency === "EUR") ticker = "VWCE.DE";
          else ticker = normalizeBrokerTicker(rawSym, name, currency);
        }

        const shares = Math.abs(parseFlexibleNum(cols[iShares]));
        const price = Math.abs(parseFlexibleNum(cols[iPrice]));
        const rawAmt = iAmt >= 0 ? parseFlexibleNum(cols[iAmt]) : NaN;
        const feeVal = (iFee >= 0 && cols[iFee]) ? Math.abs(parseFlexibleNum(cols[iFee]) || 0) : 0;
        const taxVal = (iTax >= 0 && cols[iTax]) ? Math.abs(parseFlexibleNum(cols[iTax]) || 0) : 0;
        const totalFee = round2(feeVal + taxVal) || 0;
        const baseAmt = Number.isFinite(rawAmt) ? Math.abs(rawAmt) : (shares * price);
        const totalEur = currency === "EUR"
          ? round2(isSell ? Math.max(0, baseAmt - totalFee) : (baseAmt + totalFee))
          : undefined;
        const dateStr = (iDate >= 0 && cols[iDate]) ? cols[iDate] : (iDt >= 0 ? cols[iDt] : "");

        if (ticker && Number.isFinite(shares) && shares > 0 && Number.isFinite(price) && price > 0) {
          rows.push({
            id: "t" + Math.random().toString(36).slice(2, 9),
            side: isSell ? "sell" : "buy",
            ticker,
            date: parseFlexibleDate(dateStr),
            shares,
            price,
            currency,
            totalEur,
            fee: totalFee,
            note: "Trade Republic"
          });
        } else {
          skipped++;
        }
      }
      return { rows, format: "Trade Republic CSV", skipped };
    }

    // 4) Revolut CSV
    if (header.includes("ticker") && header.includes("type") && header.some((h) => h.includes("quantity")) && header.some((h) => h.includes("price per share"))) {
      const idx = (pred) => header.findIndex(pred);
      const iDate = idx((h) => h === "date");
      const iTick = idx((h) => h === "ticker");
      const iType = idx((h) => h === "type");
      const iQty = idx((h) => h.includes("quantity"));
      const iPrice = idx((h) => h.includes("price per share"));
      const iCur = idx((h) => h === "currency");

      for (let r = 1; r < lines.length; r++) {
        const cols = splitCsvLine(lines[r], sep);
        const typ = (cols[iType] || "").toLowerCase();
        const isBuy = typ.includes("buy");
        const isSell = typ.includes("sell");
        if (!isBuy && !isSell) { skipped++; continue; }
        const shares = parseFlexibleNum(cols[iQty]);
        const rawPrice = cols[iPrice] || "";
        const price = parseFlexibleNum(rawPrice);
        const currency = ((iCur >= 0 ? cols[iCur] : "") || (rawPrice.includes("€") ? "EUR" : "USD")).toUpperCase();
        const ticker = normalizeBrokerTicker(cols[iTick], "", currency);
        if (ticker && Number.isFinite(shares) && shares > 0 && Number.isFinite(price) && price > 0) {
          rows.push({
            id: "t" + Math.random().toString(36).slice(2, 9),
            side: isSell ? "sell" : "buy",
            ticker,
            date: parseFlexibleDate(cols[iDate]),
            shares,
            price,
            currency,
            fee: 0,
            note: "Revolut"
          });
        } else {
          skipped++;
        }
      }
      return { rows, format: "Revolut CSV", skipped };
    }

    // 4) Simple generic CSV (TICKER;FECHA;ACCIONES;PRECIO;[DIVISA];[COMISION];[BUY/SELL])
    lines.forEach((line) => {
      const parts = line.split(/[;\t,]+/).map((x) => x.trim());
      if (parts.length < 4) { skipped++; return; }
      const firstLow = parts[0].toLowerCase();
      if (firstLow === "ticker" || firstLow === "symbol" || firstLow === "action") return;
      const ticker = normalizeBrokerTicker(parts[0]);
      const date = parseFlexibleDate(parts[1]);
      const shares = parseFlexibleNum(parts[2]);
      const price = parseFlexibleNum(parts[3]);
      const currency = (parts[4] || getAssetMeta(ticker).currency || "EUR").toUpperCase();
      const fee = parseFlexibleNum(parts[5]) || 0;
      const sideLow = (parts[6] || "").toLowerCase();
      const side = sideLow.includes("split") ? "split" : (sideLow.includes("sell") || sideLow.includes("vent") ? "sell" : "buy");
      if (side === "split") {
        const ratio = parseFlexibleNum(parts[2]);
        if (ticker && Number.isFinite(ratio) && ratio > 0) {
          rows.push({ id: "t" + Math.random().toString(36).slice(2, 9), side: "split", ticker, date, shares: ratio, ratio, price: 0, currency, fee: 0, note: "Split CSV" });
        } else { skipped++; }
        return;
      }
      if (ticker && Number.isFinite(shares) && shares > 0 && Number.isFinite(price) && price > 0) {
        rows.push({ id: "t" + Math.random().toString(36).slice(2, 9), side, ticker, date, shares, price, currency, fee, note: "Importado CSV" });
      } else {
        skipped++;
      }
    });
    return { rows, format: "CSV genérico", skipped };
  }

  /* ==================== TRADES & IMPORT VIEW ==================== */
  function tradeFingerprint(tr) {
    return `${String(tr.side || "buy")}|${String(tr.ticker || "").toUpperCase()}|${tr.date || ""}|${Number(tr.shares).toFixed(4)}|${Number(tr.price).toFixed(3)}`;
  }

  function renderTradesView() {
    const el = document.getElementById("view-trades");
    const allSorted = [...state.trades].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const uniqueTickers = [...new Set(allSorted.map((t) => String(t.ticker || "").toUpperCase()).filter(Boolean))].sort();
    const uniqueSources = [...new Set(allSorted.map((t) => (t.note || "Manual").trim()).filter(Boolean))].sort();
    const totalBuysCount = allSorted.filter((t) => t.side !== "sell" && t.side !== "split").length;
    const totalSellsCount = allSorted.filter((t) => t.side === "sell").length;
    const totalSplitsCount = allSorted.filter((t) => t.side === "split").length;

    el.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Añadir compra / venta</div>
              <div class="card-subtitle">Mete operaciones sueltas en segundos</div>
            </div>
          </div>
          <div id="inline-trade-form"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Capturas &amp; Backup rápido</div>
              <div class="card-subtitle">Pensado para cuando me pases tus capturas del broker</div>
            </div>
          </div>
          <div class="dropzone" id="screenshot-zone">
            <div style="font-size:28px">📸</div>
            <strong>Capturas de tus brókers (opcional)</strong>
            <span>Las imágenes se quedan solo en tu navegador para revisarlas. Para que entren solas, pásame las capturas por el chat y te devuelvo el JSON listo para importar abajo.</span>
            <input type="file" id="screenshot-input" class="sr-file-input" accept="image/*" multiple/>
            <label for="screenshot-input" class="btn-secondary mt-12" style="cursor:pointer">Elegir imágenes</label>
            <div class="dropzone-preview" id="screenshot-preview"></div>
          </div>

          <div class="divider"></div>
          <div class="flex-between mb-12">
            <div>
              <div style="font-size:13.5px;font-weight:750">Liquidez disponible (€)</div>
              <div class="text-tiny">Opcional, se suma al total de la cartera</div>
            </div>
            <div class="flex-row">
              <input id="cash-input" type="number" step="10" value="${state.cashEur || 0}" style="width:110px;padding:8px 10px;border-radius:12px;background:var(--glass-subtle);border:1px solid var(--glass-border-outer)"/>
              <button class="btn-secondary" id="btn-save-cash">Guardar</button>
            </div>
          </div>

          <div class="flex-row">
            <button class="btn-secondary" id="btn-export-json">⬇️ Exportar JSON</button>
            <input type="file" id="input-import-json" class="sr-file-input" accept=".json,.csv,.txt,application/json,text/csv,text/plain"/>
            <label for="input-import-json" class="btn-secondary" style="cursor:pointer">⬆️ Subir JSON o CSV</label>
            <button class="btn-secondary" id="btn-load-demo2">Cargar demo</button>
            <button class="btn-danger" id="btn-clear-all">Vaciar cartera</button>
          </div>
          <div class="text-tiny mt-12" id="upload-feedback">Compatible desde móvil con archivos <strong>.json</strong>, <strong>Trading 212 CSV</strong>, <strong>Trade Republic CSV</strong> y <strong>Revolut CSV</strong>. Todo pasa por vista previa antes de guardarse.</div>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <div class="card-title">Importar archivo o pegar (Trading 212, Trade Republic, Revolut, CSV o JSON)</div>
            <div class="card-subtitle">Sube el <code>.csv</code> / <code>.json</code> o pega el contenido abajo para <strong>revisar, filtrar y marcar</strong> compras/ventas antes de guardar.</div>
          </div>
          <div class="flex-row">
            <input type="file" id="input-import-csv" class="sr-file-input" accept=".csv,.txt,.json,text/csv,text/plain,application/json"/>
            <label for="input-import-csv" class="btn-secondary" style="cursor:pointer">📄 Elegir CSV / JSON</label>
          </div>
        </div>
        <div class="field">
          <textarea id="csv-paste" placeholder="Pega aquí un CSV de Trading 212, Trade Republic, Revolut, un JSON o líneas simples:&#10;IWDA.AS;2025-02-10;15;99.50;EUR;0&#10;NVDA;2025-03-14;5;118.20;USD;1&#10;ITX.MC;2025-04-02;20;48.90;EUR;2"></textarea>
        </div>
        <div class="flex-between mt-12">
          <span class="text-tiny" id="csv-status">Sube un archivo o pega texto para revisar las operaciones.</span>
          <button class="btn-primary" id="btn-csv-import" disabled>Importar seleccionadas</button>
        </div>
        <div id="csv-preview" class="mt-12"></div>
      </div>

      <div class="card mt-16" id="history-card">
        <div class="card-header">
          <div>
            <div class="card-title">Historial de operaciones (<span id="hist-count">${allSorted.length}</span>)</div>
            <div class="card-subtitle">Filtra por compras/ventas, empresa, bróker o fechas. Toca «Compra/Venta» para cambiar el tipo o «Borrar» para eliminar.</div>
          </div>
          <button class="btn-secondary" id="hist-reset-filters">Limpiar filtros</button>
        </div>

        <div class="chips-row mb-12">
          <button class="chip ${tradeFilters.side === "all" ? "active" : ""}" data-hside="all">Todas (${allSorted.length})</button>
          <button class="chip ${tradeFilters.side === "buy" ? "active" : ""}" data-hside="buy">Compras (${totalBuysCount})</button>
          <button class="chip ${tradeFilters.side === "sell" ? "active" : ""}" data-hside="sell">Ventas (${totalSellsCount})</button>
          ${totalSplitsCount ? `<button class="chip ${tradeFilters.side === "split" ? "active" : ""}" data-hside="split">Splits (${totalSplitsCount})</button>` : ""}
        </div>

        <div class="filter-toolbar mb-12">
          <div class="search-bar" style="min-width:170px">
            <span>🔍</span>
            <input id="hist-q" type="text" value="${esc(tradeFilters.q)}" placeholder="Buscar ticker, nombre o nota..."/>
          </div>
          <select id="hist-ticker" class="filter-select">
            <option value="Todos">Todas las empresas</option>
            ${uniqueTickers.map((t) => `<option value="${esc(t)}" ${tradeFilters.ticker === t ? "selected" : ""}>${esc(t)} · ${esc(getAssetMeta(t).name.slice(0, 18))}</option>`).join("")}
          </select>
          <select id="hist-source" class="filter-select">
            <option value="Todos">Todos los orígenes</option>
            ${uniqueSources.map((s) => `<option value="${esc(s)}" ${tradeFilters.source === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
          </select>
          <select id="hist-sort" class="filter-select">
            <option value="date_desc" ${tradeFilters.sort === "date_desc" ? "selected" : ""}>Fecha (recientes)</option>
            <option value="date_asc" ${tradeFilters.sort === "date_asc" ? "selected" : ""}>Fecha (antiguas)</option>
            <option value="amount_desc" ${tradeFilters.sort === "amount_desc" ? "selected" : ""}>Importe (mayor)</option>
            <option value="ticker_asc" ${tradeFilters.sort === "ticker_asc" ? "selected" : ""}>Ticker (A-Z)</option>
          </select>
          <input id="hist-from" class="filter-select" type="date" value="${esc(tradeFilters.from)}" title="Desde fecha" aria-label="Desde fecha"/>
          <input id="hist-to" class="filter-select" type="date" value="${esc(tradeFilters.to)}" title="Hasta fecha" aria-label="Hasta fecha"/>
        </div>

        <div id="hist-summary" class="kpi-strip mb-12"></div>
        <div id="hist-list"></div>
      </div>
    `;

    buildTradeForm(document.getElementById("inline-trade-form"), null, false);

    // Screenshot previews
    const sz = document.getElementById("screenshot-zone");
    const si = document.getElementById("screenshot-input");
    const sp = document.getElementById("screenshot-preview");
    const drawShots = () => {
      sp.innerHTML = pendingScreenshots.length
        ? `${pendingScreenshots.map((src) => `<img class="dropzone-thumb" src="${src}" alt="captura"/>`).join("")}
           <div class="text-tiny" style="width:100%;margin-top:4px">${pendingScreenshots.length} imagen${pendingScreenshots.length === 1 ? "" : "es"} cargada${pendingScreenshots.length === 1 ? "" : "s"} en local · <button type="button" id="btn-clear-shots" style="color:var(--accent);font-weight:700">Limpiar</button></div>`
        : "";
      const clr = document.getElementById("btn-clear-shots");
      if (clr) clr.onclick = () => { pendingScreenshots = []; drawShots(); };
    };
    const handleFiles = (files) => {
      const arr = Array.from(files || []).slice(0, 6);
      if (!arr.length) return;
      arr.forEach((f) => {
        if (f.type && !f.type.startsWith("image/")) return;
        const r = new FileReader();
        r.onload = () => { pendingScreenshots.push(r.result); drawShots(); };
        r.onerror = () => showToast("No se pudo abrir la imagen en este dispositivo");
        r.readAsDataURL(f);
      });
      si.value = "";
    };
    si.onchange = () => handleFiles(si.files);
    sz.ondragover = (e) => { e.preventDefault(); sz.classList.add("dragover"); };
    sz.ondragleave = () => sz.classList.remove("dragover");
    sz.ondrop = (e) => { e.preventDefault(); sz.classList.remove("dragover"); handleFiles(e.dataTransfer.files); };
    drawShots();

    // Cash & Backup
    document.getElementById("btn-save-cash").onclick = () => {
      state.cashEur = Number(document.getElementById("cash-input").value) || 0;
      saveState();
      showToast("Liquidez actualizada");
    };
    document.getElementById("btn-export-json").onclick = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `carteralab-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast("Backup descargado");
    };

    // Interactive Import Review Preview
    const uploadFeedback = document.getElementById("upload-feedback");
    const csvBox = document.getElementById("csv-paste");
    const csvBtn = document.getElementById("btn-csv-import");
    const csvStatus = document.getElementById("csv-status");
    const csvPrev = document.getElementById("csv-preview");
    let parsedResult = { rows: [], format: "", skipped: 0, rawState: null };

    function renderPreviewPanel() {
      const { rows, format, skipped } = parsedResult;
      if (!rows.length) {
        csvStatus.textContent = csvBox.value.trim() ? "No se detectaron operaciones válidas en ese texto/archivo." : "Sube un archivo o pega texto para revisar las operaciones.";
        csvBtn.disabled = true;
        csvBtn.textContent = "Importar seleccionadas";
        csvPrev.innerHTML = "";
        return;
      }

      const buyRows = rows.filter((r) => r.side !== "sell");
      const sellRows = rows.filter((r) => r.side === "sell");
      const dupRows = rows.filter((r) => r._isDup);
      const selectedRows = rows.filter((r) => r._selected);
      const selBuysEur = selectedRows.filter((r) => r.side !== "sell").reduce((s, r) => s + fxToEur(r.shares * r.price + (r.fee || 0), r.currency), 0);
      const selSellsEur = selectedRows.filter((r) => r.side === "sell").reduce((s, r) => s + fxToEur(r.shares * r.price - (r.fee || 0), r.currency), 0);

      csvStatus.textContent = `${format}: ${rows.length} detectadas (${selectedRows.length} marcadas)${skipped ? ` · ${skipped} filas ignoradas` : ""}`;
      csvBtn.disabled = !selectedRows.length;
      csvBtn.textContent = `Importar ${selectedRows.length} seleccionada${selectedRows.length === 1 ? "" : "s"}`;

      const pq = previewFilters.q.trim().toLowerCase();
      const visible = rows.filter((r) => {
        if (previewFilters.side === "buy" && r.side === "sell") return false;
        if (previewFilters.side === "sell" && r.side !== "sell") return false;
        if (previewFilters.side === "dup" && !r._isDup) return false;
        if (pq) {
          const hay = `${r.ticker} ${getAssetMeta(r.ticker).name} ${r.date} ${r.note || ""}`.toLowerCase();
          if (!hay.includes(pq)) return false;
        }
        return true;
      });

      csvPrev.innerHTML = `
        <div class="kpi-strip mb-12">
          <div class="kpi-mini"><div class="kpi-mini-label">Compras</div><div class="kpi-mini-val text-pos">${buyRows.length} · <span class="maskable">${fmtMoney(eurToDisplay(selBuysEur))}</span></div></div>
          <div class="kpi-mini"><div class="kpi-mini-label">Ventas</div><div class="kpi-mini-val text-neg">${sellRows.length} · <span class="maskable">${fmtMoney(eurToDisplay(selSellsEur))}</span></div></div>
          <div class="kpi-mini"><div class="kpi-mini-label">Posibles duplicadas</div><div class="kpi-mini-val ${dupRows.length ? "text-amber" : ""}">${dupRows.length}</div></div>
          <div class="kpi-mini"><div class="kpi-mini-label">Filas ignoradas</div><div class="kpi-mini-val">${skipped}</div></div>
        </div>

        <div class="flex-between mb-12">
          <div class="chips-row">
            <button type="button" class="chip ${previewFilters.side === "all" ? "active" : ""}" data-pside="all">Todas (${rows.length})</button>
            <button type="button" class="chip ${previewFilters.side === "buy" ? "active" : ""}" data-pside="buy">Compras (${buyRows.length})</button>
            <button type="button" class="chip ${previewFilters.side === "sell" ? "active" : ""}" data-pside="sell">Ventas (${sellRows.length})</button>
            ${dupRows.length ? `<button type="button" class="chip ${previewFilters.side === "dup" ? "active" : ""}" data-pside="dup">Duplicadas (${dupRows.length})</button>` : ""}
          </div>
          <div class="flex-row">
            <button type="button" class="btn-tiny btn-ghost" id="prev-sel-all">Marcar visibles</button>
            <button type="button" class="btn-tiny btn-ghost" id="prev-sel-none">Desmarcar visibles</button>
          </div>
        </div>

        <div class="search-bar mb-12">
          <span>🔍</span>
          <input id="prev-q" type="text" value="${esc(previewFilters.q)}" placeholder="Filtrar vista previa por ticker, fecha o nombre..."/>
        </div>

        <div class="review-list">
          ${visible.length ? visible.map((r) => `
            <div class="trade-row ${r._selected ? "" : "row-dimmed"}">
              <div class="flex-row">
                <input type="checkbox" class="row-check" data-pcheck="${r._idx}" ${r._selected ? "checked" : ""} aria-label="Incluir operación"/>
                <button type="button" class="side-pill side-toggle ${r.side === "sell" ? "side-sell" : "side-buy"}" data-pflip="${r._idx}" title="Toca para cambiar Compra/Venta">${r.side === "sell" ? "Venta" : "Compra"}</button>
                <strong>${esc(r.ticker)}</strong>
                <span class="text-muted">${esc(getAssetMeta(r.ticker).name)}</span>
                <span class="text-tiny">${esc(r.date)}</span>
                ${r._isDup ? `<span class="badge badge-amber">Duplicada</span>` : ""}
              </div>
              <div class="trade-row-right">
                <span class="maskable">${Number(r.shares).toFixed(r.shares % 1 ? 3 : 0)} × ${fmtMoney(Number(r.price), r.currency)}${r.fee ? ` <span class="text-tiny">(com. ${fmtMoney(Number(r.fee), r.currency)})</span>` : ""}</span>
                <strong class="maskable">${fmtMoney(eurToDisplay(fxToEur(r.shares * r.price, r.currency)))}</strong>
              </div>
            </div>
          `).join("") : `<div class="muted-box">Ninguna fila coincide con ese filtro.</div>`}
        </div>
      `;

      csvPrev.querySelectorAll("[data-pside]").forEach((b) => b.onclick = () => {
        previewFilters.side = b.dataset.pside;
        renderPreviewPanel();
      });
      const pqEl = document.getElementById("prev-q");
      if (pqEl) {
        pqEl.oninput = () => {
          previewFilters.q = pqEl.value;
          const pos = pqEl.selectionStart;
          renderPreviewPanel();
          const next = document.getElementById("prev-q");
          if (next) { next.focus(); next.setSelectionRange(pos, pos); }
        };
      }
      csvPrev.querySelectorAll("[data-pcheck]").forEach((cb) => cb.onchange = () => {
        const row = parsedResult.rows[Number(cb.dataset.pcheck)];
        if (row) { row._selected = cb.checked; renderPreviewPanel(); }
      });
      csvPrev.querySelectorAll("[data-pflip]").forEach((btn) => btn.onclick = () => {
        const row = parsedResult.rows[Number(btn.dataset.pflip)];
        if (row) { row.side = row.side === "sell" ? "buy" : "sell"; renderPreviewPanel(); }
      });
      document.getElementById("prev-sel-all").onclick = () => {
        visible.forEach((r) => { r._selected = true; });
        renderPreviewPanel();
      };
      document.getElementById("prev-sel-none").onclick = () => {
        visible.forEach((r) => { r._selected = false; });
        renderPreviewPanel();
      };
    }

    function updateParsedPreview(text) {
      const res = parseAnyTradesText(text);
      const existing = new Set(state.isDemo ? [] : state.trades.map(tradeFingerprint));
      res.rows = res.rows.map((r, i) => {
        const isDup = existing.has(tradeFingerprint(r));
        return { ...r, _idx: i, _isDup: isDup, _selected: !isDup };
      });
      parsedResult = res;
      previewFilters = { side: "all", q: "" };
      renderPreviewPanel();
    }

    function readUploadedFile(fileInput) {
      const file = fileInput.files?.[0];
      if (!file) return;
      const r = new FileReader();
      r.onload = () => {
        const text = String(r.result || "");
        csvBox.value = text;
        updateParsedPreview(text);
        if (uploadFeedback) {
          uploadFeedback.textContent = parsedResult.rows.length
            ? `Archivo leído (${file.name}): ${parsedResult.rows.length} operaciones (${parsedResult.format}). Revisa, filtra y marca abajo antes de importar.`
            : `Leído ${file.name}, pero no encontré compras/ventas reconocibles. Si es un PDF, pásamelo por el chat.`;
        }
        csvPrev.scrollIntoView({ behavior: "smooth", block: "start" });
        if (parsedResult.rows.length) showToast(`${parsedResult.format}: ${parsedResult.rows.length} listas para revisar`);
        else showToast("No pude detectar operaciones en ese archivo");
      };
      r.onerror = () => showToast("El navegador no pudo leer ese archivo");
      r.readAsText(file, "UTF-8");
      fileInput.value = "";
    }

    document.getElementById("input-import-json").onchange = (e) => readUploadedFile(e.target);
    document.getElementById("input-import-csv").onchange = (e) => readUploadedFile(e.target);

    document.getElementById("btn-load-demo2").onclick = () => {
      state.trades = DEFAULT_TRADES.map((t) => ({ ...t }));
      state.cashEur = 1200;
      state.isDemo = true;
      saveState();
      applyChrome();
      renderTradesView();
      showToast("Cartera demo cargada");
    };
    document.getElementById("btn-clear-all").onclick = () => {
      if (!confirm("¿Vaciar todas las operaciones guardadas en este navegador?")) return;
      state.trades = [];
      state.cashEur = 0;
      state.isDemo = false;
      saveState();
      applyChrome();
      renderTradesView();
      showToast("Cartera vaciada");
    };

    csvBox.addEventListener("input", () => updateParsedPreview(csvBox.value));
    csvBtn.onclick = () => {
      const chosen = parsedResult.rows.filter((r) => r._selected).map(({ _idx, _isDup, _selected, ...clean }) => clean);
      if (!chosen.length) return;
      if (state.isDemo) { state.trades = []; state.cashEur = 0; state.isDemo = false; }
      if (parsedResult.rawState && parsedResult.format === "JSON") {
        state = { ...state, ...parsedResult.rawState, trades: chosen, isDemo: false };
      } else {
        state.trades.push(...chosen);
      }
      migrateStateTrades();
      saveState();
      applyChrome();
      showToast(`Guardadas ${chosen.length} operaciones (${parsedResult.format})`);
      renderTradesView();
    };

    // History Filtering & Rendering
    function renderFilteredHistory() {
      const f = tradeFilters;
      const q = f.q.trim().toLowerCase();
      let list = [...state.trades].filter((tr) => {
        if (f.side === "buy" && (tr.side === "sell" || tr.side === "split")) return false;
        if (f.side === "sell" && tr.side !== "sell") return false;
        if (f.side === "split" && tr.side !== "split") return false;
        if (f.ticker !== "Todos" && String(tr.ticker || "").toUpperCase() !== f.ticker) return false;
        if (f.source !== "Todos" && ((tr.note || "Manual").trim()) !== f.source) return false;
        if (f.from && (tr.date || "") < f.from) return false;
        if (f.to && (tr.date || "") > f.to) return false;
        if (q) {
          const hay = `${tr.ticker} ${getAssetMeta(tr.ticker).name} ${tr.date || ""} ${tr.note || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      list.sort((a, b) => {
        if (f.sort === "date_asc") return (a.date || "").localeCompare(b.date || "");
        if (f.sort === "ticker_asc") return String(a.ticker || "").localeCompare(String(b.ticker || ""));
        if (f.sort === "amount_desc") {
          const va = fxToEur((Number(a.shares) || 0) * (Number(a.price) || 0), a.currency);
          const vb = fxToEur((Number(b.shares) || 0) * (Number(b.price) || 0), b.currency);
          return vb - va;
        }
        return (b.date || "").localeCompare(a.date || "");
      });

      const buys = list.filter((t) => t.side !== "sell" && t.side !== "split");
      const sells = list.filter((t) => t.side === "sell");
      const buysEur = buys.reduce((s, t) => s + fxToEur((Number(t.shares) || 0) * (Number(t.price) || 0), t.currency), 0);
      const sellsEur = sells.reduce((s, t) => s + fxToEur((Number(t.shares) || 0) * (Number(t.price) || 0), t.currency), 0);
      const feesEur = list.reduce((s, t) => s + fxToEur(Number(t.fee) || 0, t.currency), 0);

      document.getElementById("hist-count").textContent = list.length;
      document.getElementById("hist-summary").innerHTML = `
        <div class="kpi-mini"><div class="kpi-mini-label">Mostradas</div><div class="kpi-mini-val">${list.length} ops</div></div>
        <div class="kpi-mini"><div class="kpi-mini-label">Total compras (${buys.length})</div><div class="kpi-mini-val text-pos maskable">${fmtMoney(eurToDisplay(buysEur))}</div></div>
        <div class="kpi-mini"><div class="kpi-mini-label">Total ventas (${sells.length})</div><div class="kpi-mini-val text-neg maskable">${fmtMoney(eurToDisplay(sellsEur))}</div></div>
        <div class="kpi-mini"><div class="kpi-mini-label">Comisiones</div><div class="kpi-mini-val maskable">${fmtMoney(eurToDisplay(feesEur))}</div></div>
      `;

      const listEl = document.getElementById("hist-list");
      listEl.innerHTML = list.length ? `
        <div style="display:flex;flex-direction:column;gap:8px">
          ${list.map((tr) => {
            const isSplit = tr.side === "split";
            const pillCls = isSplit ? "side-split" : (tr.side === "sell" ? "side-sell" : "side-buy");
            const pillLbl = isSplit ? "Split" : (tr.side === "sell" ? "Venta" : "Compra");
            const ratioTxt = isSplit ? `×${Number(tr.ratio || tr.shares).toFixed(4).replace(/\.?0+$/, "")}${tr.splitLabel ? ` (${esc(tr.splitLabel)})` : ""}` : "";
            return `
            <div class="trade-row">
              <div class="flex-row">
                ${isSplit
                  ? `<span class="side-pill ${pillCls}">${pillLbl}</span>`
                  : `<button type="button" class="side-pill side-toggle ${pillCls}" data-flip-trade="${esc(tr.id)}" title="Toca para cambiar Compra/Venta">${pillLbl}</button>`}
                <strong style="cursor:pointer" data-open-hist-asset="${esc(tr.ticker)}">${esc(tr.ticker)}</strong>
                <span class="text-muted">${esc(getAssetMeta(tr.ticker).name)}</span>
                <span class="text-tiny">${esc(tr.date || "")}</span>
                ${tr.note ? `<span class="badge badge-neutral">${esc(tr.note)}</span>` : ""}
              </div>
              <div class="trade-row-right">
                ${isSplit
                  ? `<strong>Factor ${ratioTxt}</strong>`
                  : `<span class="maskable">${Number(tr.shares).toFixed(tr.shares % 1 ? 3 : 0)} × ${fmtMoney(Number(tr.price), tr.currency || "EUR")}</span>
                     <strong class="maskable">${fmtMoney(eurToDisplay(fxToEur((Number(tr.shares) || 0) * (Number(tr.price) || 0), tr.currency || "EUR")))}</strong>`}
                <button class="btn-danger" data-del-trade="${esc(tr.id)}">Borrar</button>
              </div>
            </div>`;
          }).join("")}
        </div>
      ` : `<div class="muted-box">No hay operaciones que coincidan con los filtros elegidos.</div>`;

      listEl.querySelectorAll("[data-open-hist-asset]").forEach((elA) => elA.onclick = () => openAssetModal(elA.dataset.openHistAsset));
      listEl.querySelectorAll("[data-flip-trade]").forEach((b) => b.onclick = () => {
        const tr = state.trades.find((t) => t.id === b.dataset.flipTrade);
        if (!tr) return;
        tr.side = tr.side === "sell" ? "buy" : "sell";
        saveState();
        renderTradesView();
        showToast(`${tr.ticker} cambiado a ${tr.side === "sell" ? "Venta" : "Compra"}`);
      });
      listEl.querySelectorAll("[data-del-trade]").forEach((b) => b.onclick = () => {
        const id = b.dataset.delTrade;
        const idx = state.trades.findIndex((t) => t.id === id);
        if (idx === -1) return;
        lastDeletedTrade = { trade: state.trades[idx], idx };
        state.trades.splice(idx, 1);
        saveState();
        applyChrome();
        renderTradesView();
        showToast("Operación eliminada", () => {
          if (!lastDeletedTrade) return;
          state.trades.splice(lastDeletedTrade.idx, 0, lastDeletedTrade.trade);
          lastDeletedTrade = null;
          saveState();
          applyChrome();
          renderActiveView();
        });
      });
    }

    el.querySelectorAll("[data-hside]").forEach((b) => b.onclick = () => {
      tradeFilters.side = b.dataset.hside;
      el.querySelectorAll("[data-hside]").forEach((x) => x.classList.toggle("active", x === b));
      renderFilteredHistory();
    });
    document.getElementById("hist-q").oninput = (e) => { tradeFilters.q = e.target.value; renderFilteredHistory(); };
    document.getElementById("hist-ticker").onchange = (e) => { tradeFilters.ticker = e.target.value; renderFilteredHistory(); };
    document.getElementById("hist-source").onchange = (e) => { tradeFilters.source = e.target.value; renderFilteredHistory(); };
    document.getElementById("hist-sort").onchange = (e) => { tradeFilters.sort = e.target.value; renderFilteredHistory(); };
    document.getElementById("hist-from").onchange = (e) => { tradeFilters.from = e.target.value; renderFilteredHistory(); };
    document.getElementById("hist-to").onchange = (e) => { tradeFilters.to = e.target.value; renderFilteredHistory(); };
    document.getElementById("hist-reset-filters").onclick = () => {
      tradeFilters = { side: "all", q: "", ticker: "Todos", source: "Todos", from: "", to: "", sort: "date_desc" };
      renderTradesView();
    };

    renderFilteredHistory();
  }

  function buildTradeForm(container, prefillTicker = null, inModal = false) {
    const today = new Date().toISOString().slice(0, 10);
    const meta = prefillTicker ? getAssetMeta(prefillTicker) : null;
    const q = prefillTicker ? getMarketQuote(prefillTicker) : null;
    const uid = inModal ? "m" : "i";

    container.innerHTML = `
      <form id="tf-${uid}" class="form-grid">
        <div class="seg-control" style="justify-self:start">
          <button type="button" class="seg-btn active" data-side="buy">Compra</button>
          <button type="button" class="seg-btn" data-side="sell">Venta</button>
          <button type="button" class="seg-btn" data-side="split">Split</button>
        </div>
        <div class="form-grid cols-2">
          <div class="field search-dropdown">
            <label>Empresa o ticker</label>
            <input id="tf-ticker-${uid}" type="text" value="${esc(prefillTicker || "")}" placeholder="Ej: IWDA.AS, NVDA, NKLAQ" required autocomplete="off"/>
            <div class="search-results" id="tf-res-${uid}" hidden></div>
          </div>
          <div class="field">
            <label>Fecha</label>
            <input id="tf-date-${uid}" type="date" value="${today}" required/>
          </div>
        </div>

        <div id="tf-trade-fields-${uid}" class="form-grid">
          <div class="form-grid cols-3">
            <div class="field">
              <label>Acciones / títulos</label>
              <input id="tf-shares-${uid}" type="number" step="any" min="0.0001" placeholder="Ej: 10" required/>
            </div>
            <div class="field">
              <label>Precio unitario</label>
              <input id="tf-price-${uid}" type="number" step="any" min="0" value="${q ? q.price.toFixed(2) : ""}" placeholder="Ej: 120.50" required/>
            </div>
            <div class="field">
              <label>Divisa</label>
              <select id="tf-cur-${uid}">
                ${["EUR", "USD", "GBP", "CHF", "DKK", "JPY"].map((c) => `<option value="${c}" ${(q?.currency || meta?.currency || "EUR") === c ? "selected" : ""}>${c}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="form-grid cols-2">
            <div class="field">
              <label>Comisión (opcional)</label>
              <input id="tf-fee-${uid}" type="number" step="any" min="0" value="0"/>
            </div>
            <div class="field">
              <label>Nota / motivo (opcional)</label>
              <input id="tf-note-${uid}" type="text" placeholder="Ej: Aportación mensual"/>
            </div>
          </div>
        </div>

        <div id="tf-split-fields-${uid}" class="form-grid" hidden>
          <div class="form-grid cols-2">
            <div class="field">
              <label>Por cada X acc. antiguas...</label>
              <input id="tf-split-old-${uid}" type="number" step="any" min="0.0001" value="30" placeholder="Ej: 30 (reverse) o 1 (split)"/>
            </div>
            <div class="field">
              <label>...pasan a ser Y acc. nuevas</label>
              <input id="tf-split-new-${uid}" type="number" step="any" min="0.0001" value="1" placeholder="Ej: 1 (reverse) o 10 (split)"/>
            </div>
          </div>
          <div class="muted-box" id="tf-split-preview-${uid}">Ejemplo: <strong>30 → 1</strong> es un <em>reverse split 1:30</em> (factor ×0.0333) · <strong>1 → 10</strong> es un <em>split 10:1</em> (factor ×10). El importe invertido no cambia.</div>
        </div>

        <div class="flex-between">
          <button type="button" class="btn-secondary" id="tf-use-mkt-${uid}">Usar precio actual</button>
          <button type="submit" class="btn-primary">Guardar operación</button>
        </div>
      </form>
    `;

    let side = "buy";
    const form = container.querySelector(`#tf-${uid}`);
    const tradeFields = document.getElementById(`tf-trade-fields-${uid}`);
    const splitFields = document.getElementById(`tf-split-fields-${uid}`);
    const sInput = document.getElementById(`tf-shares-${uid}`);
    const pInput = document.getElementById(`tf-price-${uid}`);
    const useMktBtn = document.getElementById(`tf-use-mkt-${uid}`);
    const spOld = document.getElementById(`tf-split-old-${uid}`);
    const spNew = document.getElementById(`tf-split-new-${uid}`);
    const spPrev = document.getElementById(`tf-split-preview-${uid}`);

    const updateSplitPreview = () => {
      const o = Number(spOld.value);
      const n = Number(spNew.value);
      if (o > 0 && n > 0) {
        const factor = n / o;
        const kind = factor >= 1 ? "Split" : "Reverse split";
        spPrev.innerHTML = `<strong>${kind} (${o} → ${n})</strong> · Factor <strong>×${factor.toFixed(6).replace(/\.?0+$/, "")}</strong>. Tu importe invertido total se mantiene intacto.`;
      }
    };
    spOld.oninput = updateSplitPreview;
    spNew.oninput = updateSplitPreview;

    form.querySelectorAll("[data-side]").forEach((b) => {
      b.onclick = () => {
        side = b.dataset.side;
        form.querySelectorAll("[data-side]").forEach((x) => x.classList.toggle("active", x === b));
        const isSplit = side === "split";
        tradeFields.hidden = isSplit;
        splitFields.hidden = !isSplit;
        useMktBtn.hidden = isSplit;
        sInput.required = !isSplit;
        pInput.required = !isSplit;
        if (isSplit) updateSplitPreview();
      };
    });

    const tInput = document.getElementById(`tf-ticker-${uid}`);
    const cSelect = document.getElementById(`tf-cur-${uid}`);

    wireAssetSearch(`tf-ticker-${uid}`, `tf-res-${uid}`, (sym) => {
      tInput.value = sym;
      const mq = getMarketQuote(sym);
      const mm = getAssetMeta(sym);
      if (mq) pInput.value = mq.price.toFixed(2);
      cSelect.value = mq?.currency || mm.currency || "EUR";
    });

    document.getElementById(`tf-use-mkt-${uid}`).onclick = () => {
      const sym = tInput.value.trim().toUpperCase();
      const mq = getMarketQuote(sym);
      if (mq) {
        pInput.value = mq.price.toFixed(2);
        cSelect.value = mq.currency || getAssetMeta(sym).currency || "EUR";
      } else {
        showToast("Ese ticker no tiene cotización cargada aún");
      }
    };

    form.onsubmit = (e) => {
      e.preventDefault();
      const ticker = tInput.value.trim().toUpperCase();
      const date = document.getElementById(`tf-date-${uid}`).value;
      if (!ticker) return;

      if (side === "split") {
        const oldN = Number(spOld.value);
        const newN = Number(spNew.value);
        if (!Number.isFinite(oldN) || oldN <= 0 || !Number.isFinite(newN) || newN <= 0) return;
        const ratio = newN / oldN;
        if (state.isDemo) { state.trades = []; state.cashEur = 0; state.isDemo = false; }
        state.trades.push({
          id: "t" + Date.now() + Math.random().toString(36).slice(2, 5),
          side: "split",
          ticker,
          date,
          shares: ratio,
          ratio,
          splitLabel: `${oldN} → ${newN}`,
          price: 0,
          currency: cSelect.value || "USD",
          fee: 0,
          note: newN >= oldN ? `Split ${oldN}:${newN}` : `Reverse split ${oldN}:${newN}`
        });
        saveState();
        applyChrome();
        closeModals();
        showToast(`Split guardado: ${ticker} (${oldN} → ${newN})`);
        renderActiveView();
        return;
      }

      const shares = Number(sInput.value);
      const price = Number(pInput.value);
      const currency = cSelect.value;
      const fee = Number(document.getElementById(`tf-fee-${uid}`).value) || 0;
      const note = document.getElementById(`tf-note-${uid}`).value.trim();

      if (!Number.isFinite(shares) || shares <= 0 || !Number.isFinite(price)) return;

      // Register custom ticker if unknown
      if (!universeMap[ticker] && !market.assets[ticker]) {
        state.customAssets[ticker] = {
          ticker, name: ticker, type: "Acción", sector: "Otro", region: "Global", country: "—",
          currency, style: ["Personal"], divYield: 0, pe: null, marketCap: "—",
          tagline: "Activo añadido manualmente.", risk: "Usa tu último precio manual para valorarlo.",
          manualPrice: price
        };
      }
      if (state.isDemo) {
        state.trades = [];
        state.cashEur = 0;
        state.isDemo = false;
      }
      state.trades.push({ id: "t" + Date.now() + Math.random().toString(36).slice(2, 5), side, ticker, date, shares, price, currency, fee, note });
      saveState();
      applyChrome();
      closeModals();
      showToast(`${side === "buy" ? "Compra" : "Venta"} guardada: ${ticker}`);
      renderActiveView();
    };
  }

  // ==================== PER-ASSET EXCEL / CSV VAULT (IndexedDB) ====================
  const EXCEL_DB_NAME = "carteralab_excel_vault_v1";
  const EXCEL_STORE = "files";
  let xlsxLoadPromise = null;
  let excelCounts = {};

  function openExcelDB() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB no disponible"));
      const req = indexedDB.open(EXCEL_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(EXCEL_STORE)) {
          const st = db.createObjectStore(EXCEL_STORE, { keyPath: "id" });
          st.createIndex("by_ticker", "ticker", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function excelSaveFile(ticker, file) {
    const buf = await file.arrayBuffer();
    const db = await openExcelDB();
    const rec = {
      id: "xl_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      ticker: String(ticker).toUpperCase(),
      name: file.name,
      type: file.type || "application/octet-stream",
      size: file.size || buf.byteLength,
      uploadedAt: new Date().toISOString(),
      data: buf
    };
    await new Promise((res, rej) => {
      const tx = db.transaction(EXCEL_STORE, "readwrite");
      tx.objectStore(EXCEL_STORE).put(rec);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    await refreshExcelCounts();
    return rec;
  }

  async function excelListByTicker(ticker) {
    try {
      const db = await openExcelDB();
      const sym = String(ticker).toUpperCase();
      return await new Promise((res, rej) => {
        const tx = db.transaction(EXCEL_STORE, "readonly");
        const idx = tx.objectStore(EXCEL_STORE).index("by_ticker");
        const req = idx.getAll(sym);
        req.onsuccess = () => res((req.result || []).sort((a, b) => (b.uploadedAt || "").localeCompare(a.uploadedAt || "")));
        req.onerror = () => rej(req.error);
      });
    } catch (_) { return []; }
  }

  async function excelDeleteFile(id) {
    const db = await openExcelDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(EXCEL_STORE, "readwrite");
      tx.objectStore(EXCEL_STORE).delete(id);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    await refreshExcelCounts();
  }

  async function refreshExcelCounts() {
    try {
      const db = await openExcelDB();
      const all = await new Promise((res, rej) => {
        const tx = db.transaction(EXCEL_STORE, "readonly");
        const req = tx.objectStore(EXCEL_STORE).getAll();
        req.onsuccess = () => res(req.result || []);
        req.onerror = () => rej(req.error);
      });
      const counts = {};
      all.forEach((f) => { counts[f.ticker] = (counts[f.ticker] || 0) + 1; });
      excelCounts = counts;
    } catch (_) { excelCounts = {}; }
  }

  function loadSheetJS() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (xlsxLoadPromise) return xlsxLoadPromise;
    xlsxLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
      s.onload = () => resolve(window.XLSX);
      s.onerror = () => { xlsxLoadPromise = null; reject(new Error("No se pudo cargar el lector Excel")); };
      document.head.appendChild(s);
    });
    return xlsxLoadPromise;
  }

  function fmtBytes(b) {
    if (!Number.isFinite(b)) return "";
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  }

  /* ==================== MODALS ==================== */
  function openAssetModal(ticker) {
    const sym = String(ticker || "").toUpperCase();
    const meta = getAssetMeta(sym);
    const q = getMarketQuote(sym);
    const s = q?.stats || {};
    const p = computePortfolio();
    const holding = p.holdings.find((h) => h.ticker === sym);
    const avgCorr = avgCorrelationWithPortfolio(sym, p.holdings);
    const isWatch = state.watchlist.includes(sym);

    document.getElementById("asset-modal-title").innerHTML = `
      <div class="asset-identity">
        <div class="asset-avatar" style="background:${avatarColor(sym)};width:44px;height:44px;font-size:13px">${esc(sym.replace(/\..+$/, "").replace("-", "").slice(0, 4))}</div>
        <div>
          <span class="modal-kicker">${esc(sym)} · ${esc(meta.sector)} · ${esc(meta.country)}</span>
          <h2>${esc(meta.name)}</h2>
        </div>
      </div>
    `;

    const body = document.getElementById("asset-modal-body");
    body.innerHTML = `
      <div class="flex-between mb-12">
        <div>
          <div style="font-size:28px;font-weight:820;letter-spacing:-.03em">${q ? fmtMoney(q.price, q.currency || meta.currency) : "Sin cotización"}</div>
          <div class="flex-row mt-12">
            ${s.day !== undefined ? `<span class="badge ${s.day >= 0 ? "badge-pos" : "badge-neg"}">Hoy ${fmtPct(s.day)}</span>` : ""}
            ${s.r1y !== undefined ? `<span class="badge ${s.r1y >= 0 ? "badge-pos" : "badge-neg"}">1A ${fmtPct(s.r1y)}</span>` : ""}
            ${holding ? `<span class="badge badge-accent">Llevas ${holding.shares.toFixed(holding.shares % 1 ? 2 : 0)} (${holding.weight.toFixed(1)}%)</span>` : ""}
          </div>
        </div>
        <div class="flex-row">
          <button class="star-btn ${isWatch ? "active" : ""}" id="am-watch">${isWatch ? "★" : "☆"}</button>
          <button class="btn-secondary" id="am-compare">+ Comparar</button>
          <button class="btn-primary" id="am-buy">+ Compra</button>
        </div>
      </div>

      <div class="chart-box" id="am-chart"></div>

      <div class="kpi-strip mt-16">
        <div class="kpi-mini"><div class="kpi-mini-label">Volatilidad 1A</div><div class="kpi-mini-val">${s.vol1y ? `${s.vol1y.toFixed(1)}%` : "—"}</div></div>
        <div class="kpi-mini"><div class="kpi-mini-label">Desde máximos</div><div class="kpi-mini-val ${s.fromHigh52w < -10 ? "text-neg" : ""}">${fmtPct(s.fromHigh52w)}</div></div>
        <div class="kpi-mini"><div class="kpi-mini-label">Dividendo / PER</div><div class="kpi-mini-val">${meta.divYield ? `${meta.divYield.toFixed(1)}%` : "0%"} · ${meta.pe ? meta.pe.toFixed(0) : "—"}</div></div>
        <div class="kpi-mini"><div class="kpi-mini-label">Corr. cartera</div><div class="kpi-mini-val">${avgCorr !== null ? avgCorr.toFixed(2) : "—"}</div></div>
      </div>

      <div class="muted-box mt-16">
        <strong>Qué es:</strong> ${esc(meta.tagline)}<br/>
        <strong>Riesgo a vigilar:</strong> ${esc(meta.risk)}
      </div>

      ${holding ? `
        <div class="divider"></div>
        <div class="card-title mb-12">Tus lotes de ${esc(sym)}</div>
        <div class="flex-between mb-12 muted-box">
          <span>Valor actual: <strong class="maskable">${fmtMoney(eurToDisplay(holding.valueEur))}</strong></span>
          <span>Ganancia: <strong class="maskable ${holding.pnlEur >= 0 ? "text-pos" : "text-neg"}">${fmtMoney(eurToDisplay(holding.pnlEur), state.displayCurrency, { signed: true })} (${fmtPct(holding.pnlPct)})</strong></span>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${holding.trades.map((tr) => `
            <div class="trade-row">
              <span><span class="side-pill ${tr.side === "split" ? "side-split" : (tr.side === "sell" ? "side-sell" : "side-buy")}">${tr.side === "split" ? "Split" : (tr.side === "sell" ? "Venta" : "Compra")}</span> ${esc(tr.date)} ${tr.note ? `· ${esc(tr.note)}` : ""}</span>
              <strong class="maskable">${tr.side === "split" ? `Factor ×${Number(tr.ratio || tr.shares).toFixed(4).replace(/\.?0+$/, "")}` : `${tr.shares} × ${fmtMoney(Number(tr.price), tr.currency)}`}</strong>
            </div>
          `).join("")}
        </div>
      ` : ""}

      <div class="divider"></div>
      <div class="flex-between mb-12">
        <div>
          <div class="card-title">📊 Archivos Excel / Análisis (${esc(sym)})</div>
          <div class="card-subtitle">Guarda los Excels de análisis (ej. preparados con Gemini) solo en tu navegador.</div>
        </div>
        <div>
          <input type="file" id="am-excel-input" class="sr-file-input" accept=".xlsx,.xls,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/plain" multiple/>
          <label for="am-excel-input" class="btn-secondary" style="cursor:pointer">📎 Subir Excel / CSV</label>
        </div>
      </div>
      <div id="am-excel-list" class="muted-box">Cargando archivos guardados...</div>
      <div id="am-excel-preview" class="mt-12"></div>
    `;

    // Wire per-asset Excel attachments
    const exInput = document.getElementById("am-excel-input");
    const exList = document.getElementById("am-excel-list");
    const exPrev = document.getElementById("am-excel-preview");

    async function renderExcelPreview(rec, sheetIdx = 0) {
      exPrev.innerHTML = `<div class="muted-box">Abriendo hoja de cálculo...</div>`;
      try {
        const lower = (rec.name || "").toLowerCase();
        let sheetNames = [];
        let rows = [];
        if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
          const text = new TextDecoder("utf-8").decode(rec.data);
          const lines = text.split(/\r?\n/).filter(Boolean).slice(0, 80);
          const sep = (lines[0] || "").includes(";") ? ";" : ((lines[0] || "").includes("\t") ? "\t" : ",");
          rows = lines.map((l) => splitCsvLine(l, sep));
          sheetNames = ["CSV"];
        } else {
          const XLSX = await loadSheetJS();
          const wb = XLSX.read(rec.data, { type: "array" });
          sheetNames = wb.SheetNames || [];
          const target = sheetNames[sheetIdx] || sheetNames[0];
          const ws = wb.Sheets[target];
          rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }).slice(0, 80);
        }
        if (!rows.length) {
          exPrev.innerHTML = `<div class="muted-box">Esa hoja está vacía.</div>`;
          return;
        }
        const maxCols = Math.min(12, Math.max(...rows.map((r) => r.length)));
        const headerRow = rows[0] || [];
        const bodyRows = rows.slice(1);
        exPrev.innerHTML = `
          <div class="flex-between mb-12">
            <div class="chips-row">
              ${sheetNames.map((sn, i) => `<button type="button" class="chip ${i === sheetIdx ? "active" : ""}" data-xlsheet="${i}">${esc(sn)}</button>`).join("")}
            </div>
            <button type="button" class="btn-tiny btn-ghost" id="am-xl-close">Cerrar tabla</button>
          </div>
          <div class="table-scroll" style="max-height:300px;overflow:auto;border:1px solid var(--separator);border-radius:14px">
            <table class="data-table">
              <thead><tr>${Array.from({ length: maxCols }, (_, c) => `<th>${esc(headerRow[c] ?? "")}</th>`).join("")}</tr></thead>
              <tbody>
                ${bodyRows.map((r) => `<tr>${Array.from({ length: maxCols }, (_, c) => `<td>${esc(r[c] ?? "")}</td>`).join("")}</tr>`).join("")}
              </tbody>
            </table>
          </div>
          <div class="text-tiny mt-12">Vista previa de <strong>${esc(rec.name)}</strong> (primeras ${Math.min(79, bodyRows.length)} filas).</div>
        `;
        exPrev.querySelectorAll("[data-xlsheet]").forEach((b) => b.onclick = () => renderExcelPreview(rec, Number(b.dataset.xlsheet)));
        document.getElementById("am-xl-close").onclick = () => { exPrev.innerHTML = ""; };
      } catch (err) {
        exPrev.innerHTML = `<div class="muted-box">No se pudo previsualizar este archivo (${esc(err?.message || "error")}). Puedes descargarlo igualmente.</div>`;
      }
    }

    async function drawExcelFiles() {
      const files = await excelListByTicker(sym);
      if (!files.length) {
        exList.className = "muted-box";
        exList.innerHTML = `Todavía no hay Excels guardados para <strong>${esc(sym)}</strong>. Cuando tengas la plantilla de análisis, súbela aquí y quedará guardada en tu dispositivo.`;
        return;
      }
      exList.className = "";
      exList.innerHTML = `<div style="display:flex;flex-direction:column;gap:7px">
        ${files.map((f) => `
          <div class="trade-row">
            <div>
              <strong>📄 ${esc(f.name)}</strong>
              <div class="text-tiny">${fmtBytes(f.size)} · ${esc((f.uploadedAt || "").slice(0, 10))}</div>
            </div>
            <div class="flex-row">
              <button type="button" class="btn-tiny btn-ghost" data-xlview="${esc(f.id)}">Ver tabla</button>
              <button type="button" class="btn-tiny btn-ghost" data-xldl="${esc(f.id)}">Descargar</button>
              <button type="button" class="btn-danger" data-xldel="${esc(f.id)}" style="padding:5px 10px;font-size:11.5px">Borrar</button>
            </div>
          </div>
        `).join("")}
      </div>`;
      exList.querySelectorAll("[data-xlview]").forEach((b) => b.onclick = () => {
        const rec = files.find((x) => x.id === b.dataset.xlview);
        if (rec) renderExcelPreview(rec, 0);
      });
      exList.querySelectorAll("[data-xldl]").forEach((b) => b.onclick = () => {
        const rec = files.find((x) => x.id === b.dataset.xldl);
        if (!rec) return;
        const blob = new Blob([rec.data], { type: rec.type });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = rec.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
      exList.querySelectorAll("[data-xldel]").forEach((b) => b.onclick = async () => {
        await excelDeleteFile(b.dataset.xldel);
        exPrev.innerHTML = "";
        showToast("Archivo eliminado");
        drawExcelFiles();
      });
    }

    exInput.onchange = async () => {
      const picked = Array.from(exInput.files || []);
      if (!picked.length) return;
      for (const f of picked) {
        try { await excelSaveFile(sym, f); } catch (_) { showToast("No se pudo guardar " + f.name); }
      }
      exInput.value = "";
      showToast(`${picked.length} archivo${picked.length === 1 ? "" : "s"} guardado${picked.length === 1 ? "" : "s"} en ${sym}`);
      drawExcelFiles();
    };
    drawExcelFiles();

    const ser = q?.series || [];
    window.CLCharts.renderLineChart(document.getElementById("am-chart"), {
      labels: ser.map((x) => x[0]),
      series: [{ label: sym, values: ser.map((x) => x[1]), color: avatarColor(sym), showLegend: false }],
      fillFirst: true,
      height: 210,
      yFormatter: (v) => v.toFixed(v >= 100 ? 0 : 1),
      valueFormatter: (v) => fmtMoney(v, q?.currency || meta.currency),
      dateFormatter: fmtDateShort
    });

    document.getElementById("am-compare").onclick = () => { closeModals(); addCompareTicker(sym); switchTab("compare"); };
    document.getElementById("am-buy").onclick = () => { closeModals(); openTradeModal(sym); };
    document.getElementById("am-watch").onclick = () => {
      if (state.watchlist.includes(sym)) state.watchlist = state.watchlist.filter((x) => x !== sym);
      else state.watchlist.push(sym);
      saveState();
      openAssetModal(sym);
    };

    document.getElementById("modal-backdrop").hidden = false;
    document.getElementById("asset-modal").hidden = false;
  }

  function openTradeModal(prefillTicker = null) {
    document.getElementById("modal-backdrop").hidden = false;
    document.getElementById("trade-modal").hidden = false;
    buildTradeForm(document.getElementById("trade-modal-body"), prefillTicker, true);
  }

  function closeModals() {
    document.getElementById("modal-backdrop").hidden = true;
    document.getElementById("asset-modal").hidden = true;
    document.getElementById("trade-modal").hidden = true;
  }

  /* ==================== INIT ==================== */
  async function init() {
    try {
      const uResp = await fetch("./universe.json?t=" + Date.now());
      const uData = await uResp.json();
      universe = uData.assets || [];
      universe.forEach((a) => { universeMap[a.ticker.toUpperCase()] = a; });
    } catch (_) {
      universe = [];
    }

    try {
      const mResp = await fetch("./market-data.json?t=" + Date.now());
      if (mResp.ok) {
        const mData = await mResp.json();
        if (mData && mData.assets && Object.keys(mData.assets).length > 5) {
          market = { ...mData, fx: { EUR: 1, ...(mData.fx || {}) }, isLive: true };
        } else {
          market = buildFallbackMarket();
        }
      } else {
        market = buildFallbackMarket();
      }
    } catch (_) {
      market = buildFallbackMarket();
    }

    // Wire global navigation & toggles
    document.querySelectorAll("[data-tab]").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
    document.getElementById("fab-add").onclick = () => openTradeModal();
    document.getElementById("modal-backdrop").onclick = closeModals;
    document.getElementById("asset-modal-close").onclick = closeModals;
    document.getElementById("trade-modal-close").onclick = closeModals;

    document.getElementById("currency-toggle").onclick = () => {
      state.displayCurrency = state.displayCurrency === "EUR" ? "USD" : "EUR";
      saveState();
      applyChrome();
      renderActiveView();
    };
    document.getElementById("privacy-toggle").onclick = () => {
      state.privacy = !state.privacy;
      saveState();
      applyChrome();
    };
    document.getElementById("theme-toggle").onclick = () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark" ||
        (!document.documentElement.getAttribute("data-theme") && window.matchMedia("(prefers-color-scheme: dark)").matches);
      state.theme = isDark ? "light" : "dark";
      saveState();
      applyChrome();
    };
    document.getElementById("btn-demo-clear").onclick = () => {
      state.trades = [];
      state.cashEur = 0;
      state.isDemo = false;
      saveState();
      applyChrome();
      renderActiveView();
      showToast("Listo para añadir tus propias compras");
    };
    document.getElementById("btn-demo-import").onclick = () => {
      switchTab("trades");
    };
    document.getElementById("market-status-btn").onclick = () => {
      if (market.isLive && market.updatedAt) {
        showToast(`Cotizaciones reales actualizadas: ${new Date(market.updatedAt).toLocaleString("es-ES")}`);
      } else {
        showToast("Modo vista previa: las cotizaciones reales se cargarán al ejecutarse la Action de GitHub.");
      }
    };

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModals();
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-dropdown")) {
        document.querySelectorAll(".search-results").forEach((b) => { b.hidden = true; });
      }
    });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    try {
      const nResp = await fetch("./news-data.json?t=" + Date.now());
      if (nResp.ok) {
        const nData = await nResp.json();
        if (nData && Array.isArray(nData.articles)) {
          newsData = { ...nData, isLive: true };
        }
      }
    } catch (_) {}

    migrateStateTrades();
    await refreshExcelCounts();
    applyChrome();
    syncDropAlerts(true);
    renderPortfolioView();
  }

  init();
})();
