/**
 * The Brine - Interactive 3D Ocean Visualization Platform
 * AI/ML & Analytics Display Module (M3 Output Consumer)
 *
 * Displays precomputed AI/ML outputs from Member 3 (no client-side ML math):
 * - Matched observations & profile counts, cleaning/QC status
 * - Temperature & Salinity MAE, RMSE, Bias, Pearson correlation (r)
 * - Comparison graphs and JSON/CSV outputs
 */

window.ComparisonStudio = (function () {
  'use strict';

  const D = window.OceanDataEngine;

  let odpChart = null;
  let odpVariable = 'temp';

  function el(id) {
    return document.getElementById(id);
  }

  function formatMetric(val, unit = '', decimals = 3) {
    if (val === undefined || val === null || !Number.isFinite(Number(val))) return '—';
    const num = Number(val);
    return `${num.toFixed(decimals)}${unit ? ' ' + unit : ''}`;
  }

  /**
   * Populate the AI/ML & Analytics Panel with M3 output data (or awaiting state if null).
   */
  function renderAnalyticsPanel(canvasEl, analytics, variable = 'temp') {
    odpVariable = variable;
    const data = analytics || D.getLastAimlAnalytics();

    const statusBadge = el('aiml-status-badge');
    const datasetsEl = el('aiml-datasets');
    const obsCountEl = el('aiml-matched-obs');
    const profCountEl = el('aiml-matched-profiles');
    const qcEl = el('aiml-qc-status');
    const emptyState = el('odp-empty-state');
    const graphImgWrap = el('odp-graph-img-wrap');
    const graphImg = el('odp-graph-img');

    if (!data) {
      if (statusBadge) statusBadge.textContent = 'AWAITING M3 OUTPUT';
      if (datasetsEl) datasetsEl.textContent = 'Copernicus & Argo';
      if (obsCountEl) obsCountEl.textContent = '—';
      if (profCountEl) profCountEl.textContent = '—';
      if (qcEl) qcEl.textContent = 'Connect backend or load M3 JSON/CSV';

      // Clear Temperature & Salinity metric cells
      ['temp', 'sal'].forEach(k => {
        ['mae', 'rmse', 'bias', 'corr'].forEach(m => {
          const cell = el(`aiml-${k}-${m}`);
          if (cell) cell.textContent = '—';
        });
      });

      if (el('odp-mae')) el('odp-mae').textContent = '—';
      if (el('odp-rmse')) el('odp-rmse').textContent = '—';
      if (el('odp-bias')) el('odp-bias').textContent = '—';
      if (el('odp-corr')) el('odp-corr').textContent = '—';

      if (odpChart) {
        odpChart.destroy();
        odpChart = null;
      }
      if (emptyState) emptyState.style.display = 'flex';
      if (graphImgWrap) graphImgWrap.style.display = 'none';
      return;
    }

    // 1. Summary metadata from M3
    if (statusBadge) statusBadge.textContent = 'M3 ANALYTICS LOADED';
    if (datasetsEl) datasetsEl.textContent = data.summary?.datasets || 'Copernicus & Argo';
    if (obsCountEl) {
      obsCountEl.textContent =
        data.summary?.matched_observations !== null && data.summary?.matched_observations !== undefined
          ? Number(data.summary.matched_observations).toLocaleString()
          : '—';
    }
    if (profCountEl) {
      profCountEl.textContent =
        data.summary?.matched_profiles !== null && data.summary?.matched_profiles !== undefined
          ? Number(data.summary.matched_profiles).toLocaleString()
          : '—';
    }
    if (qcEl) qcEl.textContent = data.summary?.qc_status || 'Validated';

    // 2. Temperature & Salinity validation metrics from M3 (MAE, RMSE, Bias, Pearson r)
    const tStats = data.metrics?.temperature || {};
    const sStats = data.metrics?.salinity || {};

    if (el('aiml-temp-mae')) el('aiml-temp-mae').textContent = formatMetric(tStats.mae, '°C');
    if (el('aiml-temp-rmse')) el('aiml-temp-rmse').textContent = formatMetric(tStats.rmse, '°C');
    if (el('aiml-temp-bias')) el('aiml-temp-bias').textContent = formatMetric(tStats.bias, '°C');
    if (el('aiml-temp-corr')) el('aiml-temp-corr').textContent = formatMetric(tStats.pearson_r, '', 4);

    if (el('aiml-sal-mae')) el('aiml-sal-mae').textContent = formatMetric(sStats.mae, 'PSU');
    if (el('aiml-sal-rmse')) el('aiml-sal-rmse').textContent = formatMetric(sStats.rmse, 'PSU');
    if (el('aiml-sal-bias')) el('aiml-sal-bias').textContent = formatMetric(sStats.bias, 'PSU');
    if (el('aiml-sal-corr')) el('aiml-sal-corr').textContent = formatMetric(sStats.pearson_r, '', 4);

    // Footer active variable summary
    const activeStats = variable === 'sal' ? sStats : tStats;
    const u = variable === 'sal' ? 'PSU' : '°C';
    if (el('odp-mae')) el('odp-mae').textContent = formatMetric(activeStats.mae, u);
    if (el('odp-rmse')) el('odp-rmse').textContent = formatMetric(activeStats.rmse, u);
    if (el('odp-bias')) el('odp-bias').textContent = formatMetric(activeStats.bias, u);
    if (el('odp-corr')) el('odp-corr').textContent = formatMetric(activeStats.pearson_r, '', 4);

    // 3. Render Comparison Graph (either M3 pre-generated image or Chart.js from M3 profile rows)
    const profiles = Array.isArray(data.profiles) ? data.profiles : [];
    const graphUrl =
      data.graph_urls && (variable === 'sal' ? data.graph_urls.salinity || data.graph_urls.sal : data.graph_urls.temperature || data.graph_urls.temp);

    if (profiles.length > 0 && canvasEl) {
      if (emptyState) emptyState.style.display = 'none';
      if (graphImgWrap) graphImgWrap.style.display = 'none';
      renderProfileChart(canvasEl, profiles, variable);
    } else if (graphUrl && graphImgWrap && graphImg) {
      if (odpChart) {
        odpChart.destroy();
        odpChart = null;
      }
      if (emptyState) emptyState.style.display = 'none';
      graphImg.src = graphUrl;
      graphImgWrap.style.display = 'flex';
    } else {
      if (odpChart) {
        odpChart.destroy();
        odpChart = null;
      }
      if (graphImgWrap) graphImgWrap.style.display = 'none';
      if (emptyState) emptyState.style.display = 'flex';
    }
  }

  function renderProfileChart(canvasEl, profiles, variable = 'temp') {
    if (!canvasEl || typeof Chart === 'undefined') return;

    const isSal = variable === 'sal';
    const unit = isSal ? 'PSU' : '°C';
    const title = isSal ? 'Salinity (PSU)' : 'Temperature (°C)';

    const depthLabels = profiles.map(p => p.depth);
    const copData = profiles
      .map(p => ({ x: isSal ? p.copernicus_sal : p.copernicus_temp, y: p.depth }))
      .filter(pt => pt.x !== null && pt.x !== undefined && Number.isFinite(pt.x));
    const argoData = profiles
      .map(p => ({ x: isSal ? p.argo_sal : p.argo_temp, y: p.depth }))
      .filter(pt => pt.x !== null && pt.x !== undefined && Number.isFinite(pt.x));

    if (odpChart) {
      odpChart.destroy();
      odpChart = null;
    }

    const isLight = document.body.classList.contains('light-theme');
    const textColor = isLight ? '#0a2540' : '#cbd5e1';
    const subtextColor = isLight ? '#274b68' : '#94a3b8';
    const gridColor = isLight ? 'rgba(10,37,64,0.12)' : 'rgba(30,58,95,0.4)';
    const tooltipBg = isLight ? 'rgba(255,255,255,0.96)' : 'rgba(11,23,40,0.95)';
    const tooltipBorder = isLight ? '#bce0f0' : '#1e3a5f';

    const ctx = canvasEl.getContext('2d');
    odpChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: depthLabels,
        datasets: [
          {
            label: 'Copernicus Model',
            data: copData,
            borderColor: '#2fd9c8',
            backgroundColor: 'rgba(47,217,200,0.10)',
            borderWidth: 2.5,
            pointBackgroundColor: '#2fd9c8',
            pointBorderColor: isLight ? '#fff' : '#030712',
            pointRadius: 3.5,
            tension: 0.3,
            fill: false
          },
          {
            label: 'Argo Observation',
            data: argoData,
            borderColor: '#ff7657',
            backgroundColor: 'rgba(255,118,87,0.10)',
            borderWidth: 2.5,
            borderDash: [5, 4],
            pointBackgroundColor: '#ff7657',
            pointBorderColor: isLight ? '#fff' : '#030712',
            pointRadius: 3.5,
            tension: 0.3,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'nearest', intersect: false, axis: 'y' },
        plugins: {
          legend: {
            display: true,
            position: 'top',
            labels: {
              color: textColor,
              font: { family: "'IBM Plex Mono', monospace", size: 11 },
              boxWidth: 14
            }
          },
          tooltip: {
            backgroundColor: tooltipBg,
            borderColor: tooltipBorder,
            borderWidth: 1,
            titleColor: textColor,
            bodyColor: textColor,
            titleFont: { family: "'Space Grotesk', sans-serif", size: 12 },
            bodyFont: { family: "'IBM Plex Mono', monospace", size: 11 },
            callbacks: {
              title: items => `Depth: ${items[0].raw.y} m`,
              label: item => `${item.dataset.label}: ${Number(item.raw.x).toFixed(3)} ${unit}`
            }
          }
        },
        scales: {
          x: {
            title: {
              display: true,
              text: title,
              color: subtextColor,
              font: { family: "'IBM Plex Mono', monospace", size: 11 }
            },
            grid: { color: gridColor },
            ticks: { color: subtextColor, font: { family: "'IBM Plex Mono', monospace", size: 10 } }
          },
          y: {
            type: 'linear',
            reverse: true,
            title: {
              display: true,
              text: 'Depth (m)',
              color: subtextColor,
              font: { family: "'IBM Plex Mono', monospace", size: 11 }
            },
            grid: { color: gridColor },
            ticks: {
              color: subtextColor,
              font: { family: "'IBM Plex Mono', monospace", size: 10 },
              callback: v => v + 'm'
            }
          }
        }
      }
    });
  }

  /**
   * Export loaded M3 AI/ML comparison data as CSV or JSON.
   */
  function exportAimlCsv() {
    const data = D.getLastAimlAnalytics();
    if (!data) return;

    if (Array.isArray(data.profiles) && data.profiles.length > 0) {
      let csv = 'depth,copernicus_temp,argo_temp,copernicus_sal,argo_sal\n';
      data.profiles.forEach(r => {
        csv += `${r.depth ?? ''},${r.copernicus_temp ?? ''},${r.argo_temp ?? ''},${r.copernicus_sal ?? ''},${r.argo_sal ?? ''}\n`;
      });
      downloadFile(csv, `aiml_comparison_${Date.now()}.csv`, 'text/csv;charset=utf-8;');
    } else if (data.raw) {
      const jsonStr = typeof data.raw === 'string' ? data.raw : JSON.stringify(data.raw, null, 2);
      downloadFile(jsonStr, `aiml_analytics_${Date.now()}.json`, 'application/json');
    }
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /**
   * Draw 2D Spatial Cross-Section Heatmap Canvas for the 3D Sea Visualization
   */
  function drawCrossSectionHeatmap(canvasEl, varKey, axis, slicePos, timeOffset = 0) {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    const W = canvasEl.width;
    const H = canvasEl.height;
    ctx.clearRect(0, 0, W, H);

    const isZonal = axis === 'z';
    const numCols = isZonal ? D.NX : D.NZ;
    const numRows = D.ND;
    const rng = D.VARIABLES[varKey] || D.VARIABLES.temp;
    const ramp = D.COLOR_RAMPS[rng.colorMap] || D.COLOR_RAMPS.thermal;

    const cellW = W / numCols;
    const cellH = (H - 30) / numRows;

    for (let di = 0; di < numRows; di++) {
      for (let c = 0; c < numCols; c++) {
        const xi = isZonal ? c : slicePos;
        const zi = isZonal ? slicePos : c;
        const seafloor = D.getBathymetry(xi, zi);
        const depth = D.DEPTHS[di];
        const x = c * cellW;
        const y = di * cellH;

        if (depth > seafloor) {
          ctx.fillStyle = '#081320';
          ctx.fillRect(x, y, Math.ceil(cellW), Math.ceil(cellH));
          continue;
        }
        const val = D.sampleVariable(varKey, xi, zi, di, timeOffset);
        const t = (val - rng.min) / (rng.max - rng.min);
        const rgb = D.sampleRamp(ramp, t);
        ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
        ctx.fillRect(x, y, Math.ceil(cellW), Math.ceil(cellH));
      }
    }

    ctx.beginPath();
    ctx.moveTo(0, H - 30);
    for (let c = 0; c < numCols; c++) {
      const xi = isZonal ? c : slicePos;
      const zi = isZonal ? slicePos : c;
      const seafloor = D.getBathymetry(xi, zi);
      const frac = Math.min(1.0, seafloor / D.MAXDEPTH_M);
      ctx.lineTo(c * cellW + cellW / 2, frac * (H - 30));
    }
    ctx.lineTo(W, H - 30);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = "10px 'IBM Plex Mono', monospace";
    ctx.textAlign = 'left';
    ctx.fillText('Surface (0m)', 8, 14);
    ctx.fillText('Thermocline (~150m)', 8, (H - 30) * 0.28);
    ctx.fillText('Abyss (2000m)', 8, H - 36);
    ctx.textAlign = 'right';
    ctx.fillText(
      isZonal ? `Zonal Transect @ Row ${slicePos} [Lat]` : `Meridional Transect @ Col ${slicePos} [Lon]`,
      W - 8,
      14
    );
  }

  return {
    renderAnalyticsPanel,
    drawCrossSectionHeatmap,
    exportAimlCsv,
    updateTheme: () => {
      const canvas = el('odp-chart-canvas');
      const panel = el('ocean-data-panel');
      if (canvas && panel && panel.classList.contains('show')) {
        renderAnalyticsPanel(canvas, null, odpVariable);
      }
    }
  };
})();
