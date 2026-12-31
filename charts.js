/* CarteraLab — Lightweight zero-dependency SVG chart engine */
(function (global) {
  "use strict";

  const PALETTE = [
    "#0A84FF", "#34C759", "#AF52DE", "#FF9500", "#FF2D55",
    "#0891B2", "#5856D6", "#F59E0B", "#10B981", "#EC4899"
  ];

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function makeSparkline(values, opts = {}) {
    const clean = (values || []).filter((v) => Number.isFinite(v));
    const w = opts.width || 76;
    const h = opts.height || 26;
    if (clean.length < 2) {
      return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"></svg>`;
    }
    const min = Math.min(...clean);
    const max = Math.max(...clean);
    const span = max - min || 1;
    const pad = 2.5;
    const step = (w - pad * 2) / (clean.length - 1);
    const pts = clean.map((v, i) => {
      const x = pad + i * step;
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const isUp = clean[clean.length - 1] >= clean[0];
    const color = opts.color || (isUp ? "var(--green)" : "var(--red)");
    const sw = opts.strokeWidth || 1.9;
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
      <polyline fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" points="${pts.join(" ")}"/>
    </svg>`;
  }

  function renderLineChart(container, config) {
    if (!container) return;
    const {
      series = [],
      labels = [],
      height = 250,
      fillFirst = false,
      zeroLine = null,
      yFormatter = (v) => v.toFixed(1),
      valueFormatter = (v) => v.toFixed(2),
      dateFormatter = (d) => d
    } = config;

    const validSeries = series.filter((s) => s.values && s.values.some((v) => Number.isFinite(v)));
    if (!validSeries.length || !labels.length) {
      container.innerHTML = `<div class="muted-box" style="text-align:center">No hay suficientes datos históricos para mostrar este gráfico.</div>`;
      return;
    }

    const W = 720;
    const H = height;
    const pad = { top: 18, right: 16, bottom: 28, left: 58 };
    const iw = W - pad.left - pad.right;
    const ih = H - pad.top - pad.bottom;

    let min = Infinity;
    let max = -Infinity;
    validSeries.forEach((s) => {
      s.values.forEach((v) => {
        if (Number.isFinite(v)) {
          if (v < min) min = v;
          if (v > max) max = v;
        }
      });
    });
    if (zeroLine !== null && Number.isFinite(zeroLine)) {
      if (zeroLine < min) min = zeroLine;
      if (zeroLine > max) max = zeroLine;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      min = 0; max = 100;
    }
    const rawSpan = max - min || Math.abs(max) * 0.1 || 1;
    min -= rawSpan * 0.08;
    max += rawSpan * 0.08;
    const span = max - min || 1;

    const n = labels.length;
    const xAt = (i) => pad.left + (n > 1 ? (i / (n - 1)) * iw : iw / 2);
    const yAt = (v) => pad.top + ih - ((v - min) / span) * ih;

    // Grid lines
    let gridSvg = "";
    const yTicks = 4;
    for (let t = 0; t <= yTicks; t++) {
      const val = min + (span * t) / yTicks;
      const y = yAt(val);
      gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--separator)" stroke-dasharray="${t === 0 ? "" : "3 4"}"/>`;
      gridSvg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-tertiary)" font-size="11" font-weight="600">${esc(yFormatter(val))}</text>`;
    }

    // X ticks
    const xTickIndices = [];
    const desired = Math.min(5, n);
    for (let i = 0; i < desired; i++) {
      xTickIndices.push(Math.round((i * (n - 1)) / Math.max(1, desired - 1)));
    }
    const seenX = new Set();
    xTickIndices.forEach((idx) => {
      if (seenX.has(idx)) return;
      seenX.add(idx);
      const x = xAt(idx);
      gridSvg += `<text x="${x.toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="var(--text-tertiary)" font-size="11" font-weight="600">${esc(dateFormatter(labels[idx]))}</text>`;
    });

    if (zeroLine !== null && zeroLine >= min && zeroLine <= max) {
      const zy = yAt(zeroLine);
      gridSvg += `<line x1="${pad.left}" y1="${zy.toFixed(1)}" x2="${W - pad.right}" y2="${zy.toFixed(1)}" stroke="var(--text-tertiary)" stroke-opacity="0.55" stroke-dasharray="5 5"/>`;
    }

    let defsSvg = "";
    let linesSvg = "";
    const uid = "cg" + Math.random().toString(36).slice(2, 8);

    validSeries.forEach((s, si) => {
      const color = s.color || PALETTE[si % PALETTE.length];
      let d = "";
      let firstIdx = -1;
      let lastIdx = -1;
      s.values.forEach((v, i) => {
        if (!Number.isFinite(v)) return;
        const x = xAt(i).toFixed(1);
        const y = yAt(v).toFixed(1);
        if (firstIdx === -1) {
          d += `M ${x} ${y}`;
          firstIdx = i;
        } else {
          d += ` L ${x} ${y}`;
        }
        lastIdx = i;
      });
      if (!d) return;

      if (fillFirst && si === 0) {
        const gid = `${uid}-${si}`;
        defsSvg += `<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="${color}" stop-opacity="0.0"/>
        </linearGradient>`;
        const baseY = (pad.top + ih).toFixed(1);
        const areaD = `${d} L ${xAt(lastIdx).toFixed(1)} ${baseY} L ${xAt(firstIdx).toFixed(1)} ${baseY} Z`;
        linesSvg += `<path d="${areaD}" fill="url(#${gid})"/>`;
      }

      const dash = s.dashed ? `stroke-dasharray="6 5"` : "";
      const sw = s.width || (si === 0 ? 2.8 : 2.1);
      linesSvg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" ${dash}/>`;

      // End dot
      const endVal = s.values[lastIdx];
      linesSvg += `<circle cx="${xAt(lastIdx).toFixed(1)}" cy="${yAt(endVal).toFixed(1)}" r="${si === 0 ? 4.2 : 3.2}" fill="${color}" stroke="var(--bg-base)" stroke-width="2"/>`;
    });

    const legendHtml = validSeries.length > 1 || validSeries[0].showLegend
      ? `<div class="chart-legend">${validSeries.map((s, si) => `
          <span class="legend-item">
            <span class="legend-swatch" style="background:${s.color || PALETTE[si % PALETTE.length]};${s.dashed ? "height:3px;border-radius:2px" : ""}"></span>
            <span>${esc(s.label)}</span>
          </span>`).join("")}</div>`
      : "";

    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        <defs>${defsSvg}</defs>
        ${gridSvg}
        ${linesSvg}
        <g class="crosshair" style="display:none">
          <line class="ch-line" y1="${pad.top}" y2="${pad.top + ih}" stroke="var(--text-tertiary)" stroke-width="1.2" stroke-dasharray="3 3"/>
          ${validSeries.map((s, si) => `<circle class="ch-dot-${si}" r="4.5" fill="${s.color || PALETTE[si % PALETTE.length]}" stroke="var(--bg-base)" stroke-width="2"/>`).join("")}
        </g>
        <rect class="hit-area" x="${pad.left}" y="${pad.top}" width="${iw}" height="${ih}" fill="transparent"/>
      </svg>
      <div class="chart-tooltip" hidden></div>
      ${legendHtml}
    `;

    const svg = container.querySelector("svg");
    const hit = container.querySelector(".hit-area");
    const ch = container.querySelector(".crosshair");
    const chLine = container.querySelector(".ch-line");
    const tip = container.querySelector(".chart-tooltip");

    function updateTip(clientX) {
      const rect = svg.getBoundingClientRect();
      const relX = ((clientX - rect.left) / rect.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - pad.left) / iw));
      const idx = Math.round(frac * (n - 1));
      const cx = xAt(idx);
      ch.style.display = "";
      chLine.setAttribute("x1", cx);
      chLine.setAttribute("x2", cx);

      const rows = [];
      validSeries.forEach((s, si) => {
        const v = s.values[idx];
        const dot = ch.querySelector(`.ch-dot-${si}`);
        if (Number.isFinite(v)) {
          dot.setAttribute("cx", cx);
          dot.setAttribute("cy", yAt(v));
          dot.style.display = "";
          rows.push(`<div class="chart-tooltip-row">
            <span class="chart-tooltip-label"><span class="legend-swatch" style="background:${s.color || PALETTE[si % PALETTE.length]}"></span>${esc(s.shortLabel || s.label)}</span>
            <strong>${esc(valueFormatter(v, s))}</strong>
          </div>`);
        } else {
          dot.style.display = "none";
        }
      });

      tip.innerHTML = `<div class="chart-tooltip-date">${esc(dateFormatter(labels[idx], true))}</div>${rows.join("")}`;
      tip.hidden = false;
      const px = (cx / W) * rect.width;
      const clampedX = Math.max(78, Math.min(rect.width - 78, px));
      tip.style.left = `${clampedX}px`;
      tip.style.top = `${Math.max(58, (pad.top / H) * rect.height + 28)}px`;
    }

    function hideTip() {
      ch.style.display = "none";
      tip.hidden = true;
    }

    hit.addEventListener("pointermove", (e) => updateTip(e.clientX));
    hit.addEventListener("pointerdown", (e) => updateTip(e.clientX));
    hit.addEventListener("pointerleave", hideTip);
  }

  function renderDonut(container, opts) {
    if (!container) return;
    const { items = [], centerValue = "", centerLabel = "", valueFormatter = (v) => `${v.toFixed(1)}%`, onSelect } = opts;
    const total = items.reduce((acc, it) => acc + Math.max(0, it.value), 0);
    if (total <= 0) {
      container.innerHTML = `<div class="muted-box" style="text-align:center">Sin posiciones todavía.</div>`;
      return;
    }
    const size = 184;
    const r = 68;
    const cx = size / 2;
    const cy = size / 2;
    const circ = 2 * Math.PI * r;
    let offset = 0;

    const slices = items.map((it, idx) => {
      const pct = it.value / total;
      const dash = pct * circ;
      const gap = items.length > 1 ? 2.5 : 0;
      const color = it.color || PALETTE[idx % PALETTE.length];
      const svgSlice = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="24"
        stroke-dasharray="${Math.max(0, dash - gap).toFixed(2)} ${circ.toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})" style="transition:stroke-width .2s ease;cursor:pointer" data-idx="${idx}"/>`;
      offset += dash;
      return svgSlice;
    }).join("");

    const listHtml = items.slice(0, 7).map((it, idx) => {
      const pct = (it.value / total) * 100;
      const color = it.color || PALETTE[idx % PALETTE.length];
      return `<div class="donut-row" data-idx="${idx}">
        <div class="donut-row-left">
          <span class="chip-dot" style="background:${color}"></span>
          <span class="donut-row-name">${esc(it.label)}</span>
        </div>
        <span class="donut-row-pct">${esc(valueFormatter(pct, it))}</span>
      </div>`;
    }).join("");

    container.innerHTML = `
      <div class="donut-wrap">
        <div class="donut-svg-wrap">
          <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--fill)" stroke-width="24"/>
            ${slices}
          </svg>
          <div class="donut-center">
            <div class="donut-center-val">${esc(centerValue)}</div>
            <div class="donut-center-lbl">${esc(centerLabel)}</div>
          </div>
        </div>
        <div class="donut-list">${listHtml}</div>
      </div>
    `;

    const cVal = container.querySelector(".donut-center-val");
    const cLbl = container.querySelector(".donut-center-lbl");
    container.querySelectorAll("[data-idx]").forEach((el) => {
      const idx = Number(el.dataset.idx);
      const it = items[idx];
      el.addEventListener("pointerenter", () => {
        cVal.textContent = `${((it.value / total) * 100).toFixed(1)}%`;
        cLbl.textContent = it.label;
      });
      el.addEventListener("pointerleave", () => {
        cVal.textContent = centerValue;
        cLbl.textContent = centerLabel;
      });
      if (onSelect) {
        el.addEventListener("click", () => onSelect(it));
      }
    });
  }

  function renderScatter(container, opts) {
    if (!container) return;
    const { points = [], xLabel = "Volatilidad 1A", yLabel = "Rentabilidad 1A", onSelect } = opts;
    const valid = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (!valid.length) {
      container.innerHTML = `<div class="muted-box" style="text-align:center">No hay suficientes datos de riesgo/rentabilidad.</div>`;
      return;
    }

    const W = 540;
    const H = 290;
    const pad = { top: 20, right: 24, bottom: 38, left: 52 };
    const iw = W - pad.left - pad.right;
    const ih = H - pad.top - pad.bottom;

    let minX = Math.min(...valid.map((p) => p.x));
    let maxX = Math.max(...valid.map((p) => p.x));
    let minY = Math.min(...valid.map((p) => p.y), 0);
    let maxY = Math.max(...valid.map((p) => p.y), 10);
    const sx = (maxX - minX) || 10;
    const sy = (maxY - minY) || 10;
    minX = Math.max(0, minX - sx * 0.14);
    maxX += sx * 0.16;
    minY -= sy * 0.14;
    maxY += sy * 0.16;

    const xAt = (v) => pad.left + ((v - minX) / (maxX - minX)) * iw;
    const yAt = (v) => pad.top + ih - ((v - minY) / (maxY - minY)) * ih;

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const yv = minY + ((maxY - minY) * i) / 4;
      const y = yAt(yv);
      grid += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="var(--separator)" stroke-dasharray="3 4"/>`;
      grid += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="var(--text-tertiary)" font-weight="600">${yv.toFixed(0)}%</text>`;

      const xv = minX + ((maxX - minX) * i) / 4;
      const x = xAt(xv);
      grid += `<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + ih}" stroke="var(--separator)" stroke-dasharray="3 4"/>`;
      grid += `<text x="${x}" y="${pad.top + ih + 16}" text-anchor="middle" font-size="10.5" fill="var(--text-tertiary)" font-weight="600">${xv.toFixed(0)}%</text>`;
    }

    if (minY < 0 && maxY > 0) {
      grid += `<line x1="${pad.left}" y1="${yAt(0)}" x2="${W - pad.right}" y2="${yAt(0)}" stroke="var(--text-tertiary)" stroke-opacity="0.5"/>`;
    }

    // Sweet spot label
    grid += `<text x="${pad.left + 8}" y="${pad.top + 14}" font-size="10" font-weight="700" fill="var(--green)" opacity="0.75">↖ Mejor (más retorno, menos susto)</text>`;
    grid += `<text x="${pad.left + iw / 2}" y="${H - 5}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-secondary)">${esc(xLabel)}</text>`;
    grid += `<text x="14" y="${pad.top + ih / 2}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-secondary)" transform="rotate(-90 14 ${pad.top + ih / 2})">${esc(yLabel)}</text>`;

    const dots = valid.map((p, i) => {
      const cx = xAt(p.x);
      const cy = yAt(p.y);
      const r = p.radius || 9;
      return `<g class="sc-point" data-idx="${i}" style="cursor:pointer">
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${p.color}" fill-opacity="0.82" stroke="var(--bg-base)" stroke-width="2"/>
        <text x="${cx.toFixed(1)}" y="${(cy - r - 5).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="var(--text)">${esc(p.label)}</text>
      </g>`;
    }).join("");

    container.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${grid}${dots}</svg>`;
    if (onSelect) {
      container.querySelectorAll(".sc-point").forEach((el) => {
        el.addEventListener("click", () => onSelect(valid[Number(el.dataset.idx)]));
      });
    }
  }

  function renderRadar(container, opts) {
    if (!container) return;
    const { axes = [], series = [] } = opts;
    if (!axes.length || !series.length) {
      container.innerHTML = "";
      return;
    }
    const size = 300;
    const cx = size / 2;
    const cy = size / 2;
    const r = 98;
    const n = axes.length;
    const angleAt = (i) => (-Math.PI / 2) + (i * 2 * Math.PI) / n;

    let rings = "";
    [0.25, 0.5, 0.75, 1].forEach((lvl) => {
      const pts = axes.map((_, i) => {
        const a = angleAt(i);
        return `${(cx + Math.cos(a) * r * lvl).toFixed(1)},${(cy + Math.sin(a) * r * lvl).toFixed(1)}`;
      }).join(" ");
      rings += `<polygon points="${pts}" fill="none" stroke="var(--separator)" stroke-width="1"/>`;
    });

    let axisLines = "";
    axes.forEach((lbl, i) => {
      const a = angleAt(i);
      const x2 = cx + Math.cos(a) * r;
      const y2 = cy + Math.sin(a) * r;
      const lx = cx + Math.cos(a) * (r + 22);
      const ly = cy + Math.sin(a) * (r + 18);
      axisLines += `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--separator)"/>`;
      axisLines += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-secondary)">${esc(lbl)}</text>`;
    });

    const polys = series.map((s, si) => {
      const color = s.color || PALETTE[si % PALETTE.length];
      const pts = s.values.map((v, i) => {
        const clamped = Math.max(0.06, Math.min(1, v / 100));
        const a = angleAt(i);
        return `${(cx + Math.cos(a) * r * clamped).toFixed(1)},${(cy + Math.sin(a) * r * clamped).toFixed(1)}`;
      }).join(" ");
      return `<polygon points="${pts}" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2.4" stroke-linejoin="round"/>`;
    }).join("");

    const legend = `<div class="chart-legend" style="justify-content:center">${series.map((s, si) => `
      <span class="legend-item"><span class="legend-swatch" style="background:${s.color || PALETTE[si % PALETTE.length]}"></span>${esc(s.label)}</span>
    `).join("")}</div>`;

    container.innerHTML = `<svg viewBox="0 0 ${size} ${size}" style="max-width:300px;margin:0 auto">${rings}${axisLines}${polys}</svg>${legend}`;
  }

  global.CLCharts = {
    PALETTE,
    makeSparkline,
    renderLineChart,
    renderDonut,
    renderScatter,
    renderRadar
  };
})(window);
