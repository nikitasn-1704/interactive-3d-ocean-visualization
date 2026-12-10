/**
 * The Brine - Interactive 3D Ocean Visualization Platform
 * Oceanographic Backend Client & AI/ML Output Consumer
 *
 * - M1 (Backend): Fetches Copernicus Model & Argo Observation datasets by (lat, lon, depth)
 * - M3 (AI/ML):   Consumes precomputed comparison metrics (MAE, RMSE, Bias, Pearson r)
 *                 and matched profile JSON/CSV outputs (no client-side ML calculation)
 */

window.OceanDataEngine = (function () {
  'use strict';

  const DEPTHS = [0, 10, 25, 50, 100, 150, 200, 300, 450, 650, 900, 1250, 1600, 2000];

  // Five global oceans (Image 1) with label anchor coordinates on the 3D globe
  const OCEANS = [
    { id: 'pacific', name: 'Pacific Ocean', lat: 0, lon: -155, color: '#0ea5e9' },
    { id: 'atlantic', name: 'Atlantic Ocean', lat: 15, lon: -38, color: '#10b981' },
    { id: 'indian', name: 'Indian Ocean', lat: -16, lon: 78, color: '#06b6d4' },
    { id: 'southern', name: 'Southern Ocean', lat: -62, lon: 90, color: '#8b5cf6' },
    { id: 'arctic', name: 'Arctic Ocean', lat: 80, lon: 15, color: '#f59e0b' }
  ];

  // Backend configuration persisted in localStorage (defaults to local FastAPI backend)
  const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000';
  const storedBackendUrl = localStorage.getItem('brine_backend_url');
  let backendBaseUrl = (storedBackendUrl === null ? DEFAULT_BACKEND_URL : storedBackendUrl).replace(/\/+$/, '');
  let aimlEndpointPath = localStorage.getItem('brine_aiml_path') || '/analytics';

  let lastCopernicusPoint = null;
  let lastArgoResult = null;
  let lastAimlAnalytics = null;

  function getBackendBaseUrl() {
    return backendBaseUrl;
  }

  function setBackendBaseUrl(url) {
    backendBaseUrl = (url || '').trim().replace(/\/+$/, '');
    localStorage.setItem('brine_backend_url', backendBaseUrl);
  }

  function getAimlEndpointPath() {
    return aimlEndpointPath;
  }

  function setAimlEndpointPath(path) {
    aimlEndpointPath = (path || '/analytics').trim();
    if (!aimlEndpointPath.startsWith('/')) aimlEndpointPath = '/' + aimlEndpointPath;
    localStorage.setItem('brine_aiml_path', aimlEndpointPath);
  }

  /**
   * Approximate geographic classification into one of the five global oceans.
   */
  function identifyOcean(lat, lon) {
    const normLon = ((lon + 180) % 360 + 360) % 360 - 180;

    if (lat >= 66.5) return 'Arctic Ocean';
    if (lat <= -60.0) return 'Southern Ocean';

    // Indian Ocean: ~20°E (Cape Agulhas) to ~147°E (Tasmania), south of Asia
    if (normLon >= 20 && normLon <= 147 && lat <= 30) {
      // Western Pacific seas east of ~105°E north of Australia
      if (normLon > 105 && lat > -10) {
        return 'Pacific Ocean';
      }
      return 'Indian Ocean';
    }

    // Atlantic Ocean: roughly between Americas (-70° to -85° depending on lat) and Europe/Africa (20°E)
    if (lat > 18 && normLon >= -98 && normLon <= 40) {
      return 'Atlantic Ocean';
    }
    if (lat <= 18 && lat > -60 && normLon >= -70 && normLon <= 20) {
      return 'Atlantic Ocean';
    }

    return 'Pacific Ocean';
  }

  /**
   * Build endpoint URL cleanly whether baseUrl ends with /api or not.
   */
  function buildUrl(endpoint, params = {}) {
    if (!backendBaseUrl) return null;
    const cleanPath = endpoint.startsWith('/') ? endpoint : '/' + endpoint;
    const url = new URL(backendBaseUrl + cleanPath, window.location.origin);
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    });
    return url.toString();
  }

  /**
   * Find closest index in a numeric coordinate array.
   */
  function closestIndex(arr, target) {
    if (!Array.isArray(arr) || arr.length === 0) return 0;
    let bestIdx = 0;
    let bestDiff = Math.abs(Number(arr[0]) - target);
    for (let i = 1; i < arr.length; i++) {
      const diff = Math.abs(Number(arr[i]) - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /**
   * Unwrap nested multidimensional array values (e.g. [time][depth][lat][lon] or scalar).
   */
  function extractValue(field, indices) {
    if (field === undefined || field === null) return null;
    if (typeof field === 'number') return Number.isFinite(field) ? field : null;
    if (!Array.isArray(field)) {
      const parsed = Number(field);
      return Number.isFinite(parsed) ? parsed : null;
    }

    let cur = field;
    let ptr = 0;
    while (Array.isArray(cur)) {
      if (cur.length === 0) return null;
      const idx = ptr < indices.length ? Math.min(cur.length - 1, Math.max(0, indices[ptr])) : 0;
      cur = cur[idx];
      ptr++;
    }
    const num = Number(cur);
    return Number.isFinite(num) ? num : null;
  }

  /**
   * Normalize M1 Copernicus Ocean Model JSON response (Image 2):
   * Fields: time, depth, latitude, longitude, temperature, salinity, current_u, current_v, bathymetry
   * Supports both single-point JSON objects and gridded coordinate + multidimensional data arrays.
   */
  function normalizeCopernicusResponse(raw, reqLat, reqLon, reqDepth) {
    if (!raw || typeof raw !== 'object') return null;

    const payload = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;

    // Case 1: Gridded coordinate arrays + multidimensional arrays
    const isGridded =
      Array.isArray(payload.latitude) ||
      Array.isArray(payload.longitude) ||
      Array.isArray(payload.depth) ||
      Array.isArray(payload.temperature);

    if (isGridded) {
      const latArr = Array.isArray(payload.latitude) ? payload.latitude : [reqLat];
      const lonArr = Array.isArray(payload.longitude) ? payload.longitude : [reqLon];
      const depthArr = Array.isArray(payload.depth) ? payload.depth : [reqDepth];
      const timeArr = Array.isArray(payload.time) ? payload.time : [payload.time || new Date().toISOString()];

      const tIdx = Math.max(0, timeArr.length - 1);
      const dIdx = closestIndex(depthArr, reqDepth);
      const latIdx = closestIndex(latArr, reqLat);
      const lonIdx = closestIndex(lonArr, reqLon);

      // Try standard [time, depth, lat, lon] ordering, or [depth, lat, lon], or [lat, lon]
      const pick = (arr, is2D = false) => {
        if (!Array.isArray(arr)) return extractValue(arr, []);
        if (is2D) return extractValue(arr, [latIdx, lonIdx]);
        // Detect nesting depth
        let depthCount = 0;
        let probe = arr;
        while (Array.isArray(probe)) {
          depthCount++;
          probe = probe[0];
        }
        if (depthCount >= 4) return extractValue(arr, [tIdx, dIdx, latIdx, lonIdx]);
        if (depthCount === 3) return extractValue(arr, [dIdx, latIdx, lonIdx]);
        if (depthCount === 2) return extractValue(arr, [latIdx, lonIdx]);
        return extractValue(arr, [0]);
      };

      const currentU = pick(payload.current_u);
      const currentV = pick(payload.current_v);
      const speed =
        currentU !== null && currentV !== null ? Math.hypot(currentU, currentV) : null;

      return {
        source: 'Copernicus Ocean Model',
        time: timeArr[tIdx] ?? null,
        depth: Number(depthArr[dIdx] ?? reqDepth),
        latitude: Number(latArr[latIdx] ?? reqLat),
        longitude: Number(lonArr[lonIdx] ?? reqLon),
        temperature: pick(payload.temperature),
        salinity: pick(payload.salinity),
        current_u: currentU,
        current_v: currentV,
        current_speed: speed,
        bathymetry: pick(payload.bathymetry, true)
      };
    }

    // Case 2: Single-point JSON record
    const currentU = payload.current_u !== undefined ? Number(payload.current_u) : null;
    const currentV = payload.current_v !== undefined ? Number(payload.current_v) : null;
    const speed =
      Number.isFinite(currentU) && Number.isFinite(currentV)
        ? Math.hypot(currentU, currentV)
        : null;

    return {
      source: 'Copernicus Ocean Model',
      time: payload.time ?? null,
      depth: payload.depth !== undefined ? Number(payload.depth) : reqDepth,
      latitude: payload.latitude !== undefined ? Number(payload.latitude) : reqLat,
      longitude: payload.longitude !== undefined ? Number(payload.longitude) : reqLon,
      temperature: payload.temperature !== undefined && payload.temperature !== null ? Number(payload.temperature) : null,
      salinity: payload.salinity !== undefined && payload.salinity !== null ? Number(payload.salinity) : null,
      current_u: Number.isFinite(currentU) ? currentU : null,
      current_v: Number.isFinite(currentV) ? currentV : null,
      current_speed: speed,
      bathymetry: payload.bathymetry !== undefined && payload.bathymetry !== null ? Number(payload.bathymetry) : null
    };
  }

  /**
   * Normalize M1 Argo Observation Dataset response (Image 2):
   * Format: JSON response containing an "observations" list.
   * Record fields: platform_number, source, time, latitude, longitude, depth, temperature, salinity, current_u, current_v
   */
  function normalizeArgoResponse(raw, reqLat, reqLon, reqDepth) {
    if (!raw || typeof raw !== 'object') return { observations: [], nearest: null };

    const list = Array.isArray(raw.observations)
      ? raw.observations
      : Array.isArray(raw)
        ? raw
        : raw.data && Array.isArray(raw.data.observations)
          ? raw.data.observations
          : [];

    const observations = list.map(obs => {
      const u = obs.current_u !== undefined && obs.current_u !== null ? Number(obs.current_u) : null;
      const v = obs.current_v !== undefined && obs.current_v !== null ? Number(obs.current_v) : null;
      return {
        platform_number: obs.platform_number ?? obs.wmo ?? 'Unknown',
        source: obs.source ?? 'Argo Float',
        time: obs.time ?? null,
        latitude: Number(obs.latitude),
        longitude: Number(obs.longitude),
        depth: obs.depth !== undefined && obs.depth !== null ? Number(obs.depth) : null,
        temperature: obs.temperature !== undefined && obs.temperature !== null ? Number(obs.temperature) : null,
        salinity: obs.salinity !== undefined && obs.salinity !== null ? Number(obs.salinity) : null,
        current_u: Number.isFinite(u) ? u : null,
        current_v: Number.isFinite(v) ? v : null,
        current_speed: Number.isFinite(u) && Number.isFinite(v) ? Math.hypot(u, v) : null
      };
    });

    // Pick closest observation to clicked coordinate & depth
    let nearest = null;
    let bestDist = Infinity;
    observations.forEach(obs => {
      if (!Number.isFinite(obs.latitude) || !Number.isFinite(obs.longitude)) return;
      const spatialDist = Math.hypot(obs.latitude - reqLat, obs.longitude - reqLon);
      const depthDist = Number.isFinite(obs.depth) ? Math.abs(obs.depth - reqDepth) / 1000 : 0;
      const score = spatialDist + depthDist;
      if (score < bestDist) {
        bestDist = score;
        nearest = obs;
      }
    });

    return { observations, nearest };
  }

  /**
   * Fetch Copernicus Model & Argo Observation features from M1's backend for a clicked globe point.
   */
  async function fetchPointData(lat, lon, depth = 0) {
    const ocean = identifyOcean(lat, lon);
    const params = {
      lat: lat.toFixed(4),
      lon: lon.toFixed(4),
      latitude: lat.toFixed(4),
      longitude: lon.toFixed(4),
      depth: Math.round(depth),
      ocean
    };

    if (!backendBaseUrl) {
      lastCopernicusPoint = null;
      lastArgoResult = { observations: [], nearest: null };
      return {
        connected: false,
        ocean,
        lat,
        lon,
        depth,
        copernicus: null,
        argo: { observations: [], nearest: null },
        error: 'Backend URL not configured. Click Settings to connect M1 backend.'
      };
    }

    const copUrl = buildUrl('/copernicus', params);
    const argoUrl = buildUrl('/argo', params);

    const [copRes, argoRes] = await Promise.allSettled([
      fetch(copUrl, { signal: AbortSignal.timeout(15000) }),
      fetch(argoUrl, { signal: AbortSignal.timeout(15000) })
    ]);

    let copernicus = null;
    let argo = { observations: [], nearest: null };
    const errors = [];

    if (copRes.status === 'fulfilled' && copRes.value.ok) {
      const rawCop = await copRes.value.json();
      copernicus = normalizeCopernicusResponse(rawCop, lat, lon, depth);
    } else {
      const reason =
        copRes.status === 'rejected'
          ? copRes.reason?.message || 'Network error'
          : `HTTP ${copRes.value.status}`;
      errors.push(`Copernicus: ${reason}`);
    }

    if (argoRes.status === 'fulfilled' && argoRes.value.ok) {
      const rawArgo = await argoRes.value.json();
      argo = normalizeArgoResponse(rawArgo, lat, lon, depth);
    } else {
      const reason =
        argoRes.status === 'rejected'
          ? argoRes.reason?.message || 'Network error'
          : `HTTP ${argoRes.value.status}`;
      errors.push(`Argo: ${reason}`);
    }

    lastCopernicusPoint = copernicus;
    lastArgoResult = argo;

    return {
      connected: true,
      ocean,
      lat,
      lon,
      depth,
      copernicus,
      argo,
      error: errors.length ? errors.join(' · ') : null
    };
  }

  /**
   * Normalize M3 AI/ML JSON output (Image 3):
   * - matched_observations, matched_profiles, qc_status, datasets
   * - temperature & salinity comparison metrics: MAE, RMSE, Bias, Pearson correlation (r)
   * - comparison profile points & optional generated graph URLs
   */
  function normalizeAimlAnalytics(raw) {
    if (!raw || typeof raw !== 'object') return null;

    const root = raw.analytics && typeof raw.analytics === 'object' ? raw.analytics : raw;
    const summarySrc = root.summary || root;
    const metricsSrc = root.metrics || root;

    const pickMetricBlock = (keys) => {
      for (const k of keys) {
        if (metricsSrc[k] && typeof metricsSrc[k] === 'object') return metricsSrc[k];
      }
      return null;
    };

    const tempBlock = pickMetricBlock(['temperature', 'temp']) || {};
    const salBlock = pickMetricBlock(['salinity', 'sal']) || {};

    const numOrNull = (val) => {
      if (val === undefined || val === null || val === '') return null;
      const n = Number(val);
      return Number.isFinite(n) ? n : null;
    };

    const extractStats = (blk, prefix = '') => ({
      mae: numOrNull(blk.mae ?? blk.MAE ?? metricsSrc[`${prefix}mae`]),
      rmse: numOrNull(blk.rmse ?? blk.RMSE ?? metricsSrc[`${prefix}rmse`]),
      bias: numOrNull(blk.bias ?? blk.Bias ?? metricsSrc[`${prefix}bias`]),
      pearson_r: numOrNull(
        blk.pearson_r ??
          blk.pearson ??
          blk.pearson_correlation ??
          blk.correlation ??
          blk.r ??
          metricsSrc[`${prefix}pearson_r`]
      )
    });

    // Normalize profile comparison curve rows if present
    let profiles = [];
    if (Array.isArray(root.profiles)) {
      profiles = root.profiles.map(p => ({
        depth: numOrNull(p.depth ?? p.Depth),
        copernicus_temp: numOrNull(p.copernicus_temp ?? p.model_temp ?? p.modelT ?? p.cop_temp),
        argo_temp: numOrNull(p.argo_temp ?? p.obs_temp ?? p.obsT),
        copernicus_sal: numOrNull(p.copernicus_sal ?? p.model_sal ?? p.modelS ?? p.cop_sal),
        argo_sal: numOrNull(p.argo_sal ?? p.obs_sal ?? p.obsS)
      })).filter(p => p.depth !== null);
    } else if (Array.isArray(root.depths)) {
      profiles = root.depths.map((d, i) => ({
        depth: numOrNull(d),
        copernicus_temp: numOrNull(root.copernicus_temp?.[i]),
        argo_temp: numOrNull(root.argo_temp?.[i]),
        copernicus_sal: numOrNull(root.copernicus_sal?.[i]),
        argo_sal: numOrNull(root.argo_sal?.[i])
      })).filter(p => p.depth !== null);
    }

    const normalized = {
      summary: {
        datasets: summarySrc.datasets || 'Copernicus & Argo',
        matched_observations: numOrNull(summarySrc.matched_observations ?? summarySrc.observations_count),
        matched_profiles: numOrNull(summarySrc.matched_profiles ?? summarySrc.profiles_count),
        qc_status: summarySrc.qc_status || 'Data Cleaned & QC Validated'
      },
      metrics: {
        temperature: extractStats(tempBlock, 'temp_'),
        salinity: extractStats(salBlock, 'sal_')
      },
      profiles,
      graph_urls: root.graph_urls || root.graphs || null,
      raw
    };

    lastAimlAnalytics = normalized;
    return normalized;
  }

  /**
   * Parse M3 CSV output into normalized analytics profile rows (and optional summary metrics).
   */
  function parseAimlCsv(csvText) {
    const lines = (csvText || '').trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return null;

    const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
    const col = (candidates) => headers.findIndex(h => candidates.some(c => h.includes(c)));

    const iDepth = col(['depth']);
    const iCopT = col(['copernicus_temp', 'model_temp', 'cop_temp', 'modelt']);
    const iArgoT = col(['argo_temp', 'obs_temp', 'obst']);
    const iCopS = col(['copernicus_sal', 'model_sal', 'cop_sal', 'models']);
    const iArgoS = col(['argo_sal', 'obs_sal', 'obss']);

    if (iDepth === -1) return null;

    const profiles = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i].split(',').map(c => c.trim());
      const depth = Number(cells[iDepth]);
      if (!Number.isFinite(depth)) continue;
      profiles.push({
        depth,
        copernicus_temp: iCopT !== -1 && cells[iCopT] !== '' ? Number(cells[iCopT]) : null,
        argo_temp: iArgoT !== -1 && cells[iArgoT] !== '' ? Number(cells[iArgoT]) : null,
        copernicus_sal: iCopS !== -1 && cells[iCopS] !== '' ? Number(cells[iCopS]) : null,
        argo_sal: iArgoS !== -1 && cells[iArgoS] !== '' ? Number(cells[iArgoS]) : null
      });
    }

    const normalized = {
      summary: {
        datasets: 'Copernicus & Argo (CSV)',
        matched_observations: null,
        matched_profiles: null,
        qc_status: 'Loaded from M3 CSV'
      },
      metrics: {
        temperature: { mae: null, rmse: null, bias: null, pearson_r: null },
        salinity: { mae: null, rmse: null, bias: null, pearson_r: null }
      },
      profiles,
      graph_urls: null,
      raw: csvText
    };
    lastAimlAnalytics = normalized;
    return normalized;
  }

  /**
   * Fetch M3 AI/ML comparison & statistical validation outputs from backend.
   */
  async function fetchAimlAnalytics(lat, lon) {
    if (!backendBaseUrl) return null;
    try {
      const url = buildUrl(aimlEndpointPath, {
        lat: lat !== undefined ? lat.toFixed(4) : undefined,
        lon: lon !== undefined ? lon.toFixed(4) : undefined
      });
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return normalizeAimlAnalytics(json);
    } catch (err) {
      console.warn('AI/ML analytics endpoint unavailable:', err.message);
      return null;
    }
  }

  // ---------------- 3D SEA WATER COLUMN GRID & COLOR RAMPS ----------------
  const NX = 28;
  const NZ = 28;
  const ND = DEPTHS.length;
  const EXTENT = 6.0;
  const MAXDEPTH_M = 3200;

  // Selected globe coordinate bounds (+/- 6 deg around selected point) for 3D sea volume
  let selectedCoord = {
    lat: 12.0,
    lon: 72.0,
    ocean: 'Indian Ocean'
  };

  function setSelectedCoordinate(lat, lon, oceanName) {
    selectedCoord = {
      lat: Number(lat),
      lon: Number(lon),
      ocean: oceanName || identifyOcean(lat, lon)
    };
  }

  function getSelectedCoordinate() {
    const span = 6.0;
    return {
      ...selectedCoord,
      latMin: Math.max(-85, selectedCoord.lat - span),
      latMax: Math.min(85, selectedCoord.lat + span),
      lonMin: selectedCoord.lon - span,
      lonMax: selectedCoord.lon + span
    };
  }

  function normCoord(i, n) {
    return (i / (n - 1)) * 2 - 1;
  }

  function smoothField(x, z, fx, fz, ph) {
    return (
      Math.sin(x * fx + ph) +
      Math.sin(z * fz - ph * 1.3) +
      Math.sin((x + z) * fx * 0.6 + ph * 2.1) +
      0.5 * Math.sin(x * fx * 2.1 - z * fz * 1.7 + ph * 0.7)
    ) / 3.5;
  }

  function getBathymetry(xi, zi) {
    const x = normCoord(xi, NX);
    const z = normCoord(zi, NZ);
    const seed = (selectedCoord.lat * 0.13 + selectedCoord.lon * 0.07);
    const baseDepth =
      lastCopernicusPoint && Number.isFinite(lastCopernicusPoint.bathymetry)
        ? Math.max(400, Math.min(MAXDEPTH_M + 200, Math.abs(lastCopernicusPoint.bathymetry)))
        : 2650;

    const shelf = (1 - (x * 0.45 + z * 0.45)) * 650;
    const seamount = Math.exp(-(((x - 0.25) ** 2 + (z + 0.15) ** 2) / 0.09)) * 1450;
    const trench = Math.exp(-(((x + 0.42) ** 2 + (z - 0.38) ** 2) / 0.05)) * 1100;
    const hills = smoothField(x * 2.8, z * 2.8, 1.8, 2.2, seed) * 240;

    const d = baseDepth - shelf * 0.5 - seamount + trench + hills;
    return Math.max(150, Math.min(MAXDEPTH_M + 300, d));
  }

  function getTemperature(xi, zi, di, timeOffsetDays = 0) {
    const x = normCoord(xi, NX);
    const z = normCoord(zi, NZ);
    const depth = DEPTHS[di];
    const absLat = Math.abs(selectedCoord.lat + (-z * 6.0));
    const latFactor = Math.cos(Math.min(89, absLat) * (Math.PI / 180));

    let surfaceT = -1.2 + 30.4 * Math.pow(Math.max(0, latFactor), 1.35);
    if (lastCopernicusPoint && Number.isFinite(lastCopernicusPoint.temperature)) {
      const refDepth = Number(lastCopernicusPoint.depth ?? 0);
      if (refDepth <= 60) {
        surfaceT = lastCopernicusPoint.temperature + (Math.sin(selectedCoord.lon * 0.05) * 0.4);
      }
    }

    const thermoclineZ = 115 + Math.sin(x * 2.0 + timeOffsetDays * 0.4 + selectedCoord.lon * 0.05) * 25;
    const verticalFactor = 1 / (1 + Math.exp((depth - thermoclineZ) / 60));

    const eddyX = 0.1 - (timeOffsetDays * 0.08) % 1.6;
    const r2 = (x - eddyX) ** 2 + (z + 0.15) ** 2;
    const warmCoreEddy = Math.exp(-r2 / 0.09) * 2.8 * Math.exp(-depth / 350);
    const coldUpwelling = -Math.exp(-(((x + 0.5) ** 2 + (z + 0.4) ** 2) / 0.06)) * 3.2 * Math.exp(-depth / 200);
    const abyssalT = 1.6 + 1.4 * Math.exp(-depth / 1500);

    const t = abyssalT + (surfaceT - abyssalT) * verticalFactor + warmCoreEddy + coldUpwelling;
    return Math.max(-1.8, Math.min(32.0, t));
  }

  function getSalinity(xi, zi, di, timeOffsetDays = 0) {
    const x = normCoord(xi, NX);
    const z = normCoord(zi, NZ);
    const depth = DEPTHS[di];
    const atten = Math.exp(-depth / 600);

    let baseSal = 34.8 + Math.sin(selectedCoord.lat * 0.06) * 1.1 + Math.cos(selectedCoord.lon * 0.03) * 0.5;
    if (lastCopernicusPoint && Number.isFinite(lastCopernicusPoint.salinity)) {
      baseSal = lastCopernicusPoint.salinity;
    }

    const plume = Math.exp(-(((x + 0.55) ** 2 + (z + 0.5) ** 2) / 0.07)) * 2.4 * Math.exp(-depth / 90);
    const evapPool = Math.exp(-(((x - 0.25) ** 2 + (z + 0.2) ** 2) / 0.25)) * 1.1 * atten;
    const subMax = Math.exp(-((depth - 130) ** 2) / 8000) * 0.55;

    const s = baseSal + evapPool - plume + subMax + Math.sin(timeOffsetDays * 0.3) * 0.05;
    return Math.max(29.0, Math.min(38.5, s));
  }

  function getCurrent(xi, zi, di, timeOffsetDays = 0) {
    const x = normCoord(xi, NX);
    const z = normCoord(zi, NZ);
    const depth = DEPTHS[di];
    const atten = Math.exp(-depth / 340);

    const baseU =
      lastCopernicusPoint && Number.isFinite(lastCopernicusPoint.current_u)
        ? lastCopernicusPoint.current_u
        : 0.45 * Math.cos(selectedCoord.lat * 0.04);
    const baseV =
      lastCopernicusPoint && Number.isFinite(lastCopernicusPoint.current_v)
        ? lastCopernicusPoint.current_v
        : 0.2 * Math.sin(selectedCoord.lon * 0.04);

    const cx = 0.05 + Math.sin(timeOffsetDays * 0.35) * 0.15;
    const cz = -0.05 + Math.cos(timeOffsetDays * 0.25) * 0.1;
    const dx = x - cx;
    const dz = z - cz;
    const r = Math.sqrt(dx * dx + dz * dz) + 0.01;
    const swirl = Math.exp(-r * 1.5) * 1.1;

    let vx = (baseU + (-dz / r) * swirl) * atten;
    let vz = (baseV + (dx / r) * swirl) * atten;
    vx += smoothField(x * 3.5, z * 3.5, 2.5, 2.5, timeOffsetDays * 0.5) * 0.08 * atten;
    vz += smoothField(x * 3.5, z * 3.5, 2.5, 2.5, timeOffsetDays * 0.5 + 2.0) * 0.08 * atten;
    const vy = (vx * dz - vz * dx) * 0.05 * atten;
    const speed = Math.sqrt(vx * vx + vz * vz + vy * vy);

    return { vx, vy, vz, speed };
  }

  const VARIABLES = {
    temp: {
      id: 'temp',
      name: 'Temperature',
      unit: '°C',
      min: 0,
      max: 30,
      mid: 15,
      colorMap: 'thermal'
    },
    sal: {
      id: 'sal',
      name: 'Salinity',
      unit: 'PSU',
      min: 29.0,
      max: 37.5,
      mid: 33.25,
      colorMap: 'haline'
    },
    cur: {
      id: 'cur',
      name: 'Current Velocity',
      unit: 'm/s',
      min: 0.0,
      max: 1.8,
      mid: 0.9,
      colorMap: 'velocity'
    },
    bathy: {
      id: 'bathy',
      name: 'Bathymetry',
      unit: 'm',
      min: 100,
      max: 3200,
      mid: 1650,
      colorMap: 'bathy'
    }
  };

  const COLOR_RAMPS = {
    thermal: [
      [12, 28, 68],
      [24, 88, 148],
      [47, 217, 200],
      [250, 204, 21],
      [239, 68, 68],
      [255, 115, 92]
    ],
    haline: [
      [15, 23, 42],
      [20, 78, 120],
      [45, 185, 175],
      [130, 225, 210],
      [248, 250, 252]
    ],
    velocity: [
      [7, 16, 34],
      [15, 95, 140],
      [47, 217, 200],
      [250, 204, 21],
      [244, 63, 94]
    ],
    turbo: [
      [48, 18, 59],
      [70, 134, 251],
      [27, 229, 181],
      [164, 252, 60],
      [251, 185, 56],
      [227, 68, 28],
      [122, 4, 3]
    ],
    bathy: [
      [5, 11, 24],
      [15, 42, 78],
      [36, 102, 130],
      [72, 164, 160],
      [218, 194, 142]
    ]
  };

  function sampleRamp(ramp, t) {
    t = Math.max(0, Math.min(1, t));
    const n = ramp.length - 1;
    const seg = t * n;
    const i = Math.min(n - 1, Math.floor(seg));
    const f = seg - i;
    const a = ramp[i];
    const b = ramp[i + 1];
    return [
      Math.round(a[0] + (b[0] - a[0]) * f),
      Math.round(a[1] + (b[1] - a[1]) * f),
      Math.round(a[2] + (b[2] - a[2]) * f)
    ];
  }

  function getCssGradient(rampName) {
    const ramp = COLOR_RAMPS[rampName] || COLOR_RAMPS.thermal;
    return `linear-gradient(90deg, ${ramp.map(c => `rgb(${c[0]},${c[1]},${c[2]})`).join(',')})`;
  }

  function sampleVariable(varKey, xi, zi, di, timeOffset = 0) {
    switch (varKey) {
      case 'temp': return getTemperature(xi, zi, di, timeOffset);
      case 'sal': return getSalinity(xi, zi, di, timeOffset);
      case 'cur': return getCurrent(xi, zi, di, timeOffset).speed;
      case 'bathy': return getBathymetry(xi, zi);
      default: return getTemperature(xi, zi, di, timeOffset);
    }
  }

  function classifyWaterMass(temp, sal, depth) {
    if (depth < 120) {
      if (sal > 36.0) return 'High Salinity Surface Water';
      if (sal < 33.5) return 'Low Salinity Surface Layer';
      return 'Epipelagic Mixed Layer';
    } else if (depth < 450) {
      return 'Subsurface Thermocline Water';
    } else if (depth < 1100) {
      return 'Mesopelagic Intermediate Water';
    }
    return 'Bathypelagic Deep Water';
  }

  return {
    NX,
    NZ,
    ND,
    DEPTHS,
    EXTENT,
    MAXDEPTH_M,
    OCEANS,
    VARIABLES,
    COLOR_RAMPS,
    identifyOcean,
    setSelectedCoordinate,
    getSelectedCoordinate,
    normCoord,
    getBathymetry,
    getTemperature,
    getSalinity,
    getCurrent,
    sampleVariable,
    sampleRamp,
    getCssGradient,
    classifyWaterMass,
    getBackendBaseUrl,
    setBackendBaseUrl,
    getAimlEndpointPath,
    setAimlEndpointPath,
    fetchPointData,
    fetchAimlAnalytics,
    normalizeCopernicusResponse,
    normalizeArgoResponse,
    normalizeAimlAnalytics,
    parseAimlCsv,
    getLastCopernicusPoint: () => lastCopernicusPoint,
    getLastArgoResult: () => lastArgoResult,
    getLastAimlAnalytics: () => lastAimlAnalytics
  };
})();
