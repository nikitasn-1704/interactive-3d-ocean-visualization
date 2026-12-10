/**
 * The Brine - Interactive 3D Ocean Visualization Platform
 * Application Controller & UI Event Orchestrator
 */

document.addEventListener('DOMContentLoaded', () => {
  'use strict';

  const D = window.OceanDataEngine;
  const Scene = window.OceanSceneEngine;
  const Comp = window.ComparisonStudio;

  const sceneContainer = document.getElementById('scene');
  const loadingOverlay = document.getElementById('loading-overlay');
  const comparePanel = document.getElementById('compare-panel');
  const crossDrawer = document.getElementById('cross-section-drawer');
  const modalMethodology = document.getElementById('modal-methodology');
  const oceanDataPanel = document.getElementById('ocean-data-panel');

  const dockGlobeControls = document.getElementById('dock-globe-controls');
  const dockSeaControls = document.getElementById('dock-sea-controls');
  const toolbarGlobeControls = document.getElementById('toolbar-globe-controls');
  const toolbarSeaControls = document.getElementById('toolbar-sea-controls');

  const inputGlobeLat = document.getElementById('input-globe-lat');
  const inputGlobeLon = document.getElementById('input-globe-lon');

  let activeDepth = 50;
  let activeCrossAxis = 'z';
  let activeOdpVar = 'temp';
  let selectedPoint = {
    lat: 12.0,
    lon: 72.0,
    ocean: D.identifyOcean(12.0, 72.0),
    isLand: false
  };

  function formatLat(lat) {
    return `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}`;
  }

  function formatLon(lon) {
    return `${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'}`;
  }

  function fmtNum(val, unit = '', decimals = 2) {
    if (val === undefined || val === null || !Number.isFinite(Number(val))) return '—';
    return `${Number(val).toFixed(decimals)}${unit ? ' ' + unit : ''}`;
  }

  function fmtUv(u, v) {
    if (
      u === undefined || u === null || u === '' ||
      v === undefined || v === null || v === '' ||
      !Number.isFinite(Number(u)) || !Number.isFinite(Number(v))
    ) {
      return '—';
    }
    const speed = Math.hypot(Number(u), Number(v));
    return `${Number(u).toFixed(2)}, ${Number(v).toFixed(2)} (${speed.toFixed(2)} m/s)`;
  }

  function highlightOceanChip(oceanName) {
    document.querySelectorAll('#ocean-status-list .ocean-status-chip').forEach(chip => {
      chip.classList.toggle('active', chip.dataset.ocean === oceanName);
    });
  }

  // ---------------- HOVER CALLBACK (GLOBE + 3D SEA) ----------------
  function onHoverScene(hit) {
    const hud = document.getElementById('probe-hud-content');
    if (!hud) return;

    if (!hit) {
      const msg =
        Scene.getState().activeView === 'globe'
          ? 'Hover over the 3D globe to inspect ocean name & coordinates'
          : 'Move cursor over 3D water column to sample coordinates';
      hud.innerHTML = `<span>${msg}</span>`;
      return;
    }

    if (hit.mode === 'globe') {
      if (hit.isLand) {
        hud.innerHTML = `
          <span>LANDMASS</span>
          <span>LAT: <b>${hit.latLabel}</b> LON: <b>${hit.lonLabel}</b></span>
          <span class="badge-mass" style="color:var(--amber);">Hover or click an ocean</span>
        `;
      } else {
        hud.innerHTML = `
          <span>OCEAN: <b>${hit.ocean}</b></span>
          <span>LAT: <b>${hit.latLabel}</b> LON: <b>${hit.lonLabel}</b></span>
          <span class="badge-mass">Click to select coordinates</span>
        `;
      }
      return;
    }

    if (hit.mode === 'sea') {
      const vKey = Scene.getState().variable;
      const vMeta = D.VARIABLES[vKey] || D.VARIABLES.temp;
      const val = hit[vKey] || hit.temp;
      hud.innerHTML = `
        <span>LAT: <b>${hit.lat}</b> LON: <b>${hit.lon}</b></span>
        <span>DEPTH: <b>${hit.depth} m</b> (Floor: ${hit.seafloor}m)</span>
        <span>${vMeta.name.toUpperCase()}: <b>${val} ${vMeta.unit}</b></span>
        <span class="badge-mass">${hit.waterMass}</span>
      `;
    }
  }

  // ---------------- GLOBE COORDINATE SELECTION ----------------
  function updateSelectedPointUI(lat, lon, isLand = false) {
    const clampedLat = Math.max(-85, Math.min(85, Number(lat) || 0));
    const clampedLon = Math.max(-180, Math.min(180, Number(lon) || 0));
    const ocean = isLand ? 'Continental Landmass' : D.identifyOcean(clampedLat, clampedLon);

    selectedPoint = { lat: clampedLat, lon: clampedLon, ocean, isLand };

    if (inputGlobeLat) inputGlobeLat.value = clampedLat.toFixed(2);
    if (inputGlobeLon) inputGlobeLon.value = clampedLon.toFixed(2);

    const dockOcean = document.getElementById('dock-ocean-name');
    const exploreBadge = document.getElementById('explore-coord-badge');
    if (dockOcean) dockOcean.textContent = ocean;
    if (exploreBadge) {
      exploreBadge.textContent = `${ocean} · ${formatLat(clampedLat)}, ${formatLon(clampedLon)}`;
    }
    highlightOceanChip(isLand ? '' : ocean);
  }

  function onGlobeClick(hit) {
    updateSelectedPointUI(hit.lat, hit.lon, hit.isLand);
  }

  function onManualCoordChange() {
    const lat = parseFloat(inputGlobeLat?.value ?? 0);
    const lon = parseFloat(inputGlobeLon?.value ?? 0);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const clampedLat = Math.max(-85, Math.min(85, lat));
    const clampedLon = Math.max(-180, Math.min(180, lon));
    Scene.focusGlobeOn(clampedLat, clampedLon);
    updateSelectedPointUI(clampedLat, clampedLon, false);
  }

  inputGlobeLat?.addEventListener('change', onManualCoordChange);
  inputGlobeLon?.addEventListener('change', onManualCoordChange);

  // ---------------- FETCH M1 BACKEND & ENTER 3D SEA VIEW ----------------
  async function fetchPointDataAndPopulate(lat, lon, ocean) {
    const oceanTitle = document.getElementById('pt-ocean-title');
    const coordsSub = document.getElementById('pt-coords-sub');
    const statusSub = document.getElementById('pt-fetch-status');

    if (oceanTitle) oceanTitle.textContent = ocean;
    if (coordsSub) coordsSub.textContent = `${formatLat(lat)} · ${formatLon(lon)} · Depth ${activeDepth} m`;
    if (statusSub) statusSub.textContent = 'Fetching Copernicus & Argo data from backend…';

    const result = await D.fetchPointData(lat, lon, activeDepth);

    if (!result.connected) {
      if (statusSub) statusSub.textContent = result.error || 'Backend not connected (showing 3D ocean structure).';
      clearPointInspectorValues();
      return result;
    }

    if (statusSub) {
      statusSub.textContent = result.error ? `Partial/Error: ${result.error}` : 'Live M1 backend data loaded';
    }

    const cop = result.copernicus;
    document.getElementById('cop-val-temp').textContent = cop ? fmtNum(cop.temperature, '°C') : '—';
    document.getElementById('cop-val-sal').textContent = cop ? fmtNum(cop.salinity, 'PSU') : '—';
    document.getElementById('cop-val-cur').textContent = cop ? fmtUv(cop.current_u, cop.current_v) : '—';
    document.getElementById('cop-val-bathy').textContent = cop ? fmtNum(cop.bathymetry, 'm', 0) : '—';
    document.getElementById('cop-val-depth').textContent = cop ? fmtNum(cop.depth, 'm', 0) : '—';
    document.getElementById('cop-val-time').textContent = cop && cop.time ? String(cop.time) : '—';

    const obsList = result.argo?.observations || [];
    const argo = result.argo?.nearest || null;
    document.getElementById('argo-obs-count').textContent = `${obsList.length} record${obsList.length === 1 ? '' : 's'}`;
    document.getElementById('argo-val-platform').textContent = argo ? `${argo.platform_number} (${argo.source})` : '—';
    document.getElementById('argo-val-depth').textContent = argo ? fmtNum(argo.depth, 'm', 0) : '—';
    document.getElementById('argo-val-temp').textContent = argo ? fmtNum(argo.temperature, '°C') : '—';
    document.getElementById('argo-val-sal').textContent = argo ? fmtNum(argo.salinity, 'PSU') : '—';
    document.getElementById('argo-val-cur').textContent = argo ? fmtUv(argo.current_u, argo.current_v) : '—';
    document.getElementById('argo-val-coords').textContent =
      argo && Number.isFinite(argo.latitude) && Number.isFinite(argo.longitude)
        ? `${argo.latitude.toFixed(2)}°, ${argo.longitude.toFixed(2)}°`
        : '—';

    Scene.setArgoMarkers(obsList);
    return result;
  }

  function clearPointInspectorValues() {
    [
      'cop-val-temp', 'cop-val-sal', 'cop-val-cur', 'cop-val-bathy', 'cop-val-depth', 'cop-val-time',
      'argo-val-platform', 'argo-val-depth', 'argo-val-temp', 'argo-val-sal', 'argo-val-cur', 'argo-val-coords'
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = '—';
    });
    const cnt = document.getElementById('argo-obs-count');
    if (cnt) cnt.textContent = '0 records';
  }

  async function switchToSeaVisualization() {
    onManualCoordChange();
    const { lat, lon, ocean } = selectedPoint;

    if (dockGlobeControls) dockGlobeControls.style.display = 'none';
    if (dockSeaControls) dockSeaControls.style.display = 'flex';
    if (toolbarGlobeControls) toolbarGlobeControls.style.display = 'none';
    if (toolbarSeaControls) toolbarSeaControls.style.display = 'flex';

    const seaBadge = document.getElementById('sea-coord-badge');
    if (seaBadge) {
      seaBadge.textContent = `${ocean} · ${formatLat(lat)}, ${formatLon(lon)}`;
    }

    // Fetch backend features for selected coordinate, then update & display 3D sea visualization
    await fetchPointDataAndPopulate(lat, lon, ocean);
    Scene.enterSeaMode(lat, lon);
    syncModeUI(Scene.getState().mode);
    syncIsoSlidersForVariable(Scene.getState().variable);
    syncCmapButtons(Scene.getState().colorMap);
    updateLegendUI();
    updateCrossSectionDrawer();
    comparePanel?.classList.add('show');
  }

  function switchBackToGlobe() {
    Scene.enterGlobeMode();
    if (dockSeaControls) dockSeaControls.style.display = 'none';
    if (dockGlobeControls) dockGlobeControls.style.display = 'flex';
    if (toolbarSeaControls) toolbarSeaControls.style.display = 'none';
    if (toolbarGlobeControls) toolbarGlobeControls.style.display = 'flex';
    crossDrawer?.classList.remove('show');
    comparePanel?.classList.remove('show');
  }

  document.getElementById('btn-select-coordinate')?.addEventListener('click', switchToSeaVisualization);
  document.getElementById('btn-back-to-globe')?.addEventListener('click', switchBackToGlobe);
  document.getElementById('btn-toggle-point-panel')?.addEventListener('click', () => {
    comparePanel?.classList.toggle('show');
  });

  // ---------------- INITIALIZE 3D SCENE ----------------
  function dismissLoading() {
    if (loadingOverlay) {
      loadingOverlay.classList.add('hidden');
      loadingOverlay.style.opacity = '0';
      loadingOverlay.style.pointerEvents = 'none';
      loadingOverlay.style.display = 'none';
    }
  }

  try {
    Scene.init(sceneContainer, onHoverScene, onGlobeClick);
    updateSelectedPointUI(12.0, 72.0, false);
  } catch (err) {
    console.error('Error initializing 3D scene:', err);
  } finally {
    setTimeout(dismissLoading, 450);
  }
  setTimeout(dismissLoading, 1500);

  // ---------------- 3D SEA CONTROLS (RESTORED) ----------------
  function updateLegendUI() {
    const vKey = Scene.getState().variable;
    const v = D.VARIABLES[vKey] || D.VARIABLES.temp;
    const colorMap = Scene.getState().colorMap || v.colorMap;

    const titleEl = document.getElementById('legend-title');
    const barEl = document.getElementById('legend-bar');
    const minEl = document.getElementById('legend-min');
    const midEl = document.getElementById('legend-mid');
    const maxEl = document.getElementById('legend-max');

    if (titleEl) titleEl.textContent = `${v.name.toUpperCase()} (${v.unit})`;
    if (barEl) barEl.style.background = D.getCssGradient(colorMap);
    if (minEl) minEl.textContent = `${v.min} ${v.unit}`;
    if (midEl) midEl.textContent = `${v.mid} ${v.unit}`;
    if (maxEl) maxEl.textContent = `${v.max} ${v.unit}`;
  }
  updateLegendUI();

  // Variable & Mode UI synchronization helpers
  const varButtons = document.querySelectorAll('#seg-var .seg-btn');
  const modeButtons = document.querySelectorAll('#seg-mode .seg-btn');
  const depthField = document.getElementById('field-depth');
  const crossField = document.getElementById('field-cross');
  const isoField = document.getElementById('field-iso');
  const isoMinSlider = document.getElementById('slider-iso-min');
  const isoMaxSlider = document.getElementById('slider-iso-max');

  function syncModeUI(mode) {
    modeButtons.forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    if (depthField) depthField.style.display = (mode === 'layers') ? 'flex' : 'none';
    if (crossField) crossField.style.display = (mode === 'cross') ? 'flex' : 'none';
    if (isoField) isoField.style.display = (mode === 'isosurface') ? 'flex' : 'none';
    if (mode === 'particles') {
      document.getElementById('tg-particles')?.classList.add('on');
    }
    if (crossDrawer) {
      if (mode === 'cross') {
        crossDrawer.classList.add('show');
        updateCrossSectionDrawer();
      } else {
        crossDrawer.classList.remove('show');
      }
    }
  }

  function syncIsoSlidersForVariable(varKey) {
    if (!isoMinSlider || !isoMaxSlider) return;
    const cfg = {
      temp: { min: 0, max: 32, step: 0.5, valMin: 22, valMax: 30, unit: '°C' },
      sal: { min: 29, max: 38.5, step: 0.1, valMin: 34.0, valMax: 36.5, unit: 'PSU' },
      bathy: { min: 150, max: 3200, step: 50, valMin: 600, valMax: 2200, unit: 'm' }
    }[varKey] || { min: 0, max: 32, step: 0.5, valMin: 22, valMax: 30, unit: '°C' };

    [isoMinSlider, isoMaxSlider].forEach(sl => {
      sl.min = cfg.min;
      sl.max = cfg.max;
      sl.step = cfg.step;
    });
    isoMinSlider.value = cfg.valMin;
    isoMaxSlider.value = cfg.valMax;

    const minEl = document.getElementById('val-iso-min');
    const maxEl = document.getElementById('val-iso-max');
    const unitEl = document.getElementById('val-iso-unit');
    if (minEl) minEl.textContent = cfg.valMin;
    if (maxEl) maxEl.textContent = cfg.valMax;
    if (unitEl) unitEl.textContent = cfg.unit;
  }

  function syncCmapButtons(colorMap) {
    document.querySelectorAll('.cmap-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.cmap === colorMap);
    });
  }

  // Variable selection
  varButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      varButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const vKey = btn.dataset.var;
      Scene.setVariable(vKey);
      syncModeUI(Scene.getState().mode);
      syncIsoSlidersForVariable(vKey);
      syncCmapButtons(Scene.getState().colorMap);
      updateLegendUI();
      updateCrossSectionDrawer();
    });
  });

  // View rendering mode
  modeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      Scene.applyMode(mode);
      syncModeUI(mode);
    });
  });

  // Depth slider & quick pills
  const depthSlider = document.getElementById('slider-depth');
  const depthVal = document.getElementById('val-depth');
  const depthPills = document.querySelectorAll('.depth-pills .depth-pill');

  function updateDepthPillActive(idx) {
    const curDepth = D.DEPTHS[idx];
    depthPills.forEach(p => p.classList.toggle('active', +p.dataset.depth === curDepth));
  }

  if (depthSlider) {
    depthSlider.addEventListener('input', e => {
      const idx = +e.target.value;
      const depthM = D.DEPTHS[idx];
      activeDepth = depthM;
      if (depthVal) depthVal.textContent = `${depthM} m`;
      Scene.setDepthIndex(idx);
      updateDepthPillActive(idx);
    });
    depthSlider.addEventListener('change', () => {
      if (Scene.getState().activeView === 'sea' && D.getBackendBaseUrl()) {
        fetchPointDataAndPopulate(selectedPoint.lat, selectedPoint.lon, selectedPoint.ocean);
      }
    });
  }

  depthPills.forEach(pill => {
    pill.addEventListener('click', () => {
      const targetDepth = +pill.dataset.depth;
      const idx = D.DEPTHS.indexOf(targetDepth);
      if (idx !== -1) {
        activeDepth = targetDepth;
        if (depthSlider) depthSlider.value = idx;
        if (depthVal) depthVal.textContent = `${targetDepth} m`;
        Scene.setDepthIndex(idx);
        updateDepthPillActive(idx);
        if (Scene.getState().activeView === 'sea' && D.getBackendBaseUrl()) {
          fetchPointDataAndPopulate(selectedPoint.lat, selectedPoint.lon, selectedPoint.ocean);
        }
      }
    });
  });

  // Cross-section controls & 2D drawer
  const crossSlider = document.getElementById('slider-cross');
  const crossVal = document.getElementById('val-cross');
  const btnAxisZ = document.getElementById('btn-axis-z');
  const btnAxisX = document.getElementById('btn-axis-x');

  function updateCrossSectionDrawer() {
    const canvas = document.getElementById('cross-section-canvas');
    if (!canvas || !crossDrawer || !crossDrawer.classList.contains('show')) return;
    const vKey = Scene.getState().variable;
    Comp.drawCrossSectionHeatmap(canvas, vKey, activeCrossAxis, +(crossSlider?.value ?? 14), 0);
  }

  crossSlider?.addEventListener('input', e => {
    const pos = +e.target.value;
    if (crossVal) crossVal.textContent = `Index ${pos}`;
    Scene.setCrossSection(activeCrossAxis, pos);
    updateCrossSectionDrawer();
  });

  if (btnAxisZ && btnAxisX) {
    btnAxisZ.addEventListener('click', () => {
      btnAxisZ.classList.add('active');
      btnAxisX.classList.remove('active');
      activeCrossAxis = 'z';
      Scene.setCrossSection(activeCrossAxis, +(crossSlider?.value ?? 14));
      updateCrossSectionDrawer();
    });
    btnAxisX.addEventListener('click', () => {
      btnAxisX.classList.add('active');
      btnAxisZ.classList.remove('active');
      activeCrossAxis = 'x';
      Scene.setCrossSection(activeCrossAxis, +(crossSlider?.value ?? 14));
      updateCrossSectionDrawer();
    });
  }

  document.getElementById('btn-close-cross')?.addEventListener('click', () => {
    crossDrawer?.classList.remove('show');
  });

  // Opacity & Vertical Exaggeration
  document.getElementById('slider-opacity')?.addEventListener('input', e => {
    const op = +e.target.value / 100;
    const el = document.getElementById('val-opacity');
    if (el) el.textContent = op.toFixed(2);
    Scene.setOpacity(op);
  });

  document.getElementById('slider-exag')?.addEventListener('input', e => {
    const ex = +e.target.value / 10;
    const el = document.getElementById('val-exag');
    if (el) el.textContent = `${ex.toFixed(1)}x`;
    Scene.setVerticalExaggeration(ex);
  });

  // Isosurface range sliders
  function updateIsoFilter() {
    if (!isoMinSlider || !isoMaxSlider) return;
    let min = +isoMinSlider.value;
    let max = +isoMaxSlider.value;
    if (min > max) {
      max = min;
      isoMaxSlider.value = max;
    }
    const minEl = document.getElementById('val-iso-min');
    const maxEl = document.getElementById('val-iso-max');
    if (minEl) minEl.textContent = min;
    if (maxEl) maxEl.textContent = max;
    Scene.setIsoThresholds(min, max);
  }
  isoMinSlider?.addEventListener('input', updateIsoFilter);
  isoMaxSlider?.addEventListener('input', updateIsoFilter);

  // Layer toggles (Globe + Sea)
  function wireSwitch(switchId, layerKey) {
    const el = document.getElementById(switchId);
    if (!el) return;
    el.addEventListener('click', () => {
      el.classList.toggle('on');
      Scene.toggleLayer(layerKey, el.classList.contains('on'));
    });
  }
  wireSwitch('tg-grid', 'grid');
  wireSwitch('tg-labels', 'labels');
  wireSwitch('tg-globe-particles', 'globeParticles');
  wireSwitch('tg-atmosphere', 'atmosphere');
  wireSwitch('tg-autorotate', 'autorotate');
  wireSwitch('tg-floor', 'floor');
  wireSwitch('tg-surface', 'surface');
  wireSwitch('tg-floats', 'floats');
  wireSwitch('tg-frame', 'frame');
  wireSwitch('tg-particles', 'particles');

  // Color map buttons
  const cmapButtons = document.querySelectorAll('.cmap-btn');
  cmapButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      cmapButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      Scene.setColorMap(btn.dataset.cmap);
      updateLegendUI();
    });
  });

  // Camera orientation presets (Globe & Sea separated cleanly)
  const globeCamBtns = document.querySelectorAll('.globe-cam-btn');
  globeCamBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      globeCamBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      Scene.setCameraPreset(btn.dataset.preset);
    });
  });

  const seaCamBtns = document.querySelectorAll('.sea-cam-btn');
  seaCamBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      seaCamBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      Scene.setCameraPreset(btn.dataset.preset);
    });
  });

  // Right Point Data Inspector close
  document.getElementById('btn-close-compare')?.addEventListener('click', () => {
    comparePanel?.classList.remove('show');
  });
  document.getElementById('btn-close-compare-sub')?.addEventListener('click', () => {
    comparePanel?.classList.remove('show');
  });

  // ---------------- AI/ML ANALYTICS PANEL (M3 OUTPUTS) ----------------
  const btnOceanData = document.getElementById('btn-ocean-data');
  const btnOpenAimlFromPoint = document.getElementById('btn-open-aiml-from-point');
  const btnCloseOceanData = document.getElementById('btn-close-ocean-data');
  const odpBtnExport = document.getElementById('odp-btn-export');
  const odpBtnLoadFile = document.getElementById('odp-btn-load-file');
  const aimlFileInput = document.getElementById('aiml-file-input');

  async function openAimlPanel() {
    if (!oceanDataPanel) return;
    oceanDataPanel.classList.add('show');
    const canvas = document.getElementById('odp-chart-canvas');
    Comp.renderAnalyticsPanel(canvas, D.getLastAimlAnalytics(), activeOdpVar);

    if (D.getBackendBaseUrl()) {
      const fetched = await D.fetchAimlAnalytics(selectedPoint.lat, selectedPoint.lon);
      if (fetched) Comp.renderAnalyticsPanel(canvas, fetched, activeOdpVar);
    }
  }

  btnOceanData?.addEventListener('click', openAimlPanel);
  btnOpenAimlFromPoint?.addEventListener('click', openAimlPanel);
  btnCloseOceanData?.addEventListener('click', () => oceanDataPanel?.classList.remove('show'));

  const odpProfileTabs = document.querySelectorAll('.odp-profile-tab');
  odpProfileTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      odpProfileTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      activeOdpVar = tab.dataset.odpVar;
      const canvas = document.getElementById('odp-chart-canvas');
      Comp.renderAnalyticsPanel(canvas, D.getLastAimlAnalytics(), activeOdpVar);
    });
  });

  odpBtnExport?.addEventListener('click', () => Comp.exportAimlCsv());

  if (odpBtnLoadFile && aimlFileInput) {
    odpBtnLoadFile.addEventListener('click', () => aimlFileInput.click());
    aimlFileInput.addEventListener('change', async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      let parsed = null;
      if (file.name.toLowerCase().endsWith('.json')) {
        try {
          parsed = D.normalizeAimlAnalytics(JSON.parse(text));
        } catch (err) {
          console.error('Invalid JSON file:', err);
        }
      } else {
        parsed = D.parseAimlCsv(text);
      }
      const canvas = document.getElementById('odp-chart-canvas');
      Comp.renderAnalyticsPanel(canvas, parsed, activeOdpVar);
      aimlFileInput.value = '';
    });
  }

  // ---------------- SCREENSHOT ----------------
  document.getElementById('btn-screenshot')?.addEventListener('click', () => {
    const dataUrl = Scene.captureScreenshot();
    const link = document.createElement('a');
    link.download = `TheBrine_${Scene.getState().activeView}_${Date.now()}.png`;
    link.href = dataUrl;
    link.click();
  });

  // ---------------- LANDING PAGE & ABOUT MODAL ----------------
  const landingPage = document.getElementById('landing-page');
  function enterExploreMode() {
    landingPage?.classList.add('landing-hidden');
    setTimeout(() => Scene.resize(), 150);
  }
  function enterHomeMode() {
    landingPage?.classList.remove('landing-hidden');
  }

  document.getElementById('btn-explore-ocean')?.addEventListener('click', enterExploreMode);
  document.getElementById('btn-nav-home')?.addEventListener('click', enterHomeMode);
  document.getElementById('logo-top-home')?.addEventListener('click', enterHomeMode);
  document.getElementById('nav-landing-home')?.addEventListener('click', enterHomeMode);
  document.getElementById('brand-landing-home')?.addEventListener('click', enterHomeMode);

  const btnCloseModal = document.getElementById('btn-close-modal');
  document.getElementById('nav-landing-methodology')?.addEventListener('click', () => {
    modalMethodology?.classList.add('open');
  });
  btnCloseModal?.addEventListener('click', () => modalMethodology?.classList.remove('open'));
  modalMethodology?.addEventListener('click', e => {
    if (e.target === modalMethodology) modalMethodology.classList.remove('open');
  });

  // ---------------- THEME TOGGLE (DARK & LIGHT FOR GLOBE + SEA) ----------------
  const btnThemeToggle = document.getElementById('btn-theme-toggle');
  let currentTheme = localStorage.getItem('ocean_theme') || 'dark';

  function applyTheme(theme) {
    currentTheme = theme;
    if (theme === 'light') {
      document.body.classList.add('light-theme');
      if (btnThemeToggle) {
        btnThemeToggle.innerHTML = `
          <span class="theme-icon">
            <svg class="icon-moon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          </span>
          <span class="theme-text">Dark</span>
        `;
      }
    } else {
      document.body.classList.remove('light-theme');
      if (btnThemeToggle) {
        btnThemeToggle.innerHTML = `
          <span class="theme-icon">
            <svg class="icon-sun" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="4" />
              <circle cx="12" cy="3" r="1.2" fill="currentColor" />
              <circle cx="12" cy="21" r="1.2" fill="currentColor" />
              <circle cx="3" cy="12" r="1.2" fill="currentColor" />
              <circle cx="21" cy="12" r="1.2" fill="currentColor" />
              <circle cx="5.64" cy="5.64" r="1.2" fill="currentColor" />
              <circle cx="18.36" cy="18.36" r="1.2" fill="currentColor" />
              <circle cx="5.64" cy="18.36" r="1.2" fill="currentColor" />
              <circle cx="18.36" cy="5.64" r="1.2" fill="currentColor" />
            </svg>
          </span>
          <span class="theme-text">Light</span>
        `;
      }
    }
    Scene.setTheme(theme);
    Comp.updateTheme();
    localStorage.setItem('ocean_theme', theme);
  }

  btnThemeToggle?.addEventListener('click', () => {
    applyTheme(currentTheme === 'light' ? 'dark' : 'light');
  });
  applyTheme(currentTheme);

  // ---------------- BACKEND SETTINGS MODAL ----------------
  const modalBackend = document.getElementById('modal-backend-settings');
  const backendUrlInput = document.getElementById('backend-url-input');
  const aimlPathInput = document.getElementById('aiml-path-input');
  const backendStatusRow = document.getElementById('backend-status-row');
  const backendStatusText = document.getElementById('backend-status-text');
  const dockBackendBadge = document.getElementById('dock-backend-badge');

  function setBackendStatus(state, message) {
    if (backendStatusRow) backendStatusRow.classList.toggle('connected', state === 'connected');
    if (backendStatusText) backendStatusText.textContent = message;
    if (dockBackendBadge) dockBackendBadge.textContent = state === 'connected' ? 'API LIVE' : 'OFFLINE';
  }

  const savedUrl = D.getBackendBaseUrl();
  if (backendUrlInput && savedUrl) {
    backendUrlInput.value = savedUrl;
    setBackendStatus('connected', `Configured — ${savedUrl}`);
  }
  if (aimlPathInput) aimlPathInput.value = D.getAimlEndpointPath();

  function openBackendModal() {
    modalBackend?.classList.add('open');
  }
  document.getElementById('btn-backend-settings')?.addEventListener('click', openBackendModal);
  document.getElementById('btn-nav-backend')?.addEventListener('click', openBackendModal);
  document.getElementById('btn-close-backend-modal')?.addEventListener('click', () => {
    modalBackend?.classList.remove('open');
  });
  modalBackend?.addEventListener('click', e => {
    if (e.target === modalBackend) modalBackend.classList.remove('open');
  });

  document.getElementById('btn-test-connection')?.addEventListener('click', async () => {
    const url = (backendUrlInput?.value || '').trim().replace(/\/+$/, '');
    if (!url) {
      setBackendStatus('error', 'Enter a backend base URL first');
      return;
    }
    setBackendStatus('testing', 'Testing backend connection…');
    try {
      const res = await fetch(`${url}/copernicus?lat=0&lon=80&depth=50`, {
        method: 'GET',
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) setBackendStatus('connected', `Reachable — ${url}`);
      else setBackendStatus('error', `HTTP ${res.status} — endpoint responded with an error`);
    } catch (err) {
      setBackendStatus('error', `Unreachable — ${err.message || 'Network error'}`);
    }
  });

  document.getElementById('btn-save-backend-url')?.addEventListener('click', () => {
    const url = (backendUrlInput?.value || '').trim();
    const aimlPath = (aimlPathInput?.value || '/analytics').trim();
    if (!url) {
      setBackendStatus('error', 'Enter a valid URL to save');
      return;
    }
    D.setBackendBaseUrl(url);
    D.setAimlEndpointPath(aimlPath);
    setBackendStatus('connected', `Saved — ${D.getBackendBaseUrl()}`);
    if (Scene.getState().activeView === 'sea') {
      fetchPointDataAndPopulate(selectedPoint.lat, selectedPoint.lon, selectedPoint.ocean);
    }
    setTimeout(() => modalBackend?.classList.remove('open'), 600);
  });

  document.getElementById('btn-clear-backend-url')?.addEventListener('click', () => {
    D.setBackendBaseUrl('');
    if (backendUrlInput) backendUrlInput.value = '';
    setBackendStatus('error', 'Not connected — configure backend URL');
  });

  // ---------------- KEYBOARD SHORTCUTS ----------------
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === '1') document.querySelector('#seg-var button[data-var="temp"]')?.click();
    else if (e.key === '2') document.querySelector('#seg-var button[data-var="sal"]')?.click();
    else if (e.key === '3') document.querySelector('#seg-var button[data-var="bathy"]')?.click();
    else if (e.key === 'c' || e.key === 'C') document.querySelector('#seg-mode button[data-mode="cross"]')?.click();
    else if (e.key === 'o' || e.key === 'O') openAimlPanel();
    else if (e.key === 'Escape') {
      modalMethodology?.classList.remove('open');
      modalBackend?.classList.remove('open');
      comparePanel?.classList.remove('show');
      crossDrawer?.classList.remove('show');
      oceanDataPanel?.classList.remove('show');
    }
  });
});
