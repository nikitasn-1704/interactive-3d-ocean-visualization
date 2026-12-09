/**
 * The Brine - Interactive 3D Ocean Visualization Platform
 * Dual-View WebGL Scene Engine (Three.js):
 *   1. Realistic 3D Earth Globe (5 Oceans, Lat/Lon lines, Clouds, Hover/Click Coordinate Selection)
 *   2. 3D Sea Water Column Visualization (Volumetric Layers, Cross-Section, Streamlines, Advection, Isosurface, Bathymetry)
 */

window.OceanSceneEngine = (function () {
  'use strict';

  const D = window.OceanDataEngine;
  const GLOBE_RADIUS = 2.4;

  let container, scene, camera, renderer, controls;
  let globeRoot, seaRoot;

  // Globe components
  let globeMesh, cloudMesh, atmosphereMesh, graticuleGroup, oceanLabelsGroup, globeArgoGroup;
  let pinGroup, pinRing, starField;
  let ambientLight, sunLight, rimLight;
  let landMaskCtx = null;
  const MASK_W = 720;
  const MASK_H = 360;
  let globeParticleData = [];
  let globeCurrentParticles = null;
  const GLOBE_PARTICLE_COUNT = 900;
  let oceanLabelSprites = [];
  let geoLabelSprites = [];
  let degreeLabelSprites = [];

  // Sea column components
  let frameBox, surfaceMesh, surfaceGrid, floorMesh, depthFocusGroup;
  let layerGroup, layerMeshes = [];
  let crossMesh = null;
  let streamGroup;
  let particleSystem = null, particlePositions, particleVelocities, particleLifetimes;
  let floatGroup;
  const SEA_PARTICLE_COUNT = 1600;

  // Shared interaction state
  let raycaster, mouse;
  let pointerDownPos = { x: 0, y: 0 };
  let onHoverCb = null;
  let onGlobeClickCb = null;

  const state = {
    activeView: 'globe', // 'globe' | 'sea'
    theme: 'dark',
    // Globe state
    showGrid: true,
    showLabels: true,
    showGlobeParticles: true,
    showAtmosphere: true,
    autoRotate: false,
    selectedLat: 12.0,
    selectedLon: 72.0,
    // Sea column state
    variable: 'temp',
    mode: 'layers', // 'layers' | 'cross' | 'streams' | 'particles' | 'isosurface'
    depthIdx: 3, // 50m
    crossAxis: 'z',
    crossPos: 14,
    opacity: 0.65,
    verticalExaggeration: 1.0,
    isoThresholdMin: 22.0,
    isoThresholdMax: 30.0,
    showFloor: true,
    showSurface: true,
    showFloats: true,
    showFrame: true,
    showParticles: true,
    colorMap: 'thermal',
    timeDays: 0
  };

  // ==================== COORDINATE MATH ====================
  function latLonToVector3(lat, lon, radius = GLOBE_RADIUS) {
    const phi = (lon + 180) * (Math.PI / 180);
    const theta = (90 - lat) * (Math.PI / 180);
    return new THREE.Vector3(
      -radius * Math.cos(phi) * Math.sin(theta),
      radius * Math.cos(theta),
      radius * Math.sin(phi) * Math.sin(theta)
    );
  }

  function vector3ToLatLon(vec) {
    const norm = vec.clone().normalize();
    const clampedY = Math.max(-1, Math.min(1, norm.y));
    const theta = Math.acos(clampedY);
    const lat = 90 - theta * (180 / Math.PI);

    let phi = Math.atan2(norm.z, -norm.x);
    if (phi < 0) phi += Math.PI * 2;
    let lon = phi * (180 / Math.PI) - 180;
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    return { lat, lon };
  }

  function formatLat(lat) {
    return `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}`;
  }

  function formatLon(lon) {
    return `${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'}`;
  }

  // ==================== REALISTIC EARTH GLOBE ====================
  const CONTINENTS = [
    // North & Central America
    [
      [-168, 66], [-164, 68], [-156, 71], [-140, 70], [-128, 71], [-115, 73], [-95, 74],
      [-80, 70], [-65, 62], [-56, 53], [-60, 46], [-66, 44], [-70, 42], [-74, 40],
      [-76, 35], [-80, 31], [-81, 25], [-83, 29], [-88, 30], [-92, 29], [-97, 26],
      [-96, 19], [-91, 18], [-88, 21], [-86, 15], [-83, 10], [-78, 8], [-80, 9],
      [-85, 11], [-92, 15], [-100, 17], [-106, 20], [-108, 24], [-113, 30], [-110, 23],
      [-115, 28], [-117, 32], [-121, 35], [-124, 40], [-124, 48], [-131, 54],
      [-138, 59], [-149, 60], [-157, 57], [-164, 55], [-162, 59], [-166, 62], [-168, 66]
    ],
    // Cuba & Caribbean islands
    [[-85, 22], [-79, 23], [-74, 20], [-78, 20], [-83, 21], [-85, 22]],
    [[-74, 20], [-68, 19], [-69, 18], [-74, 18], [-74, 20]],
    // Greenland & Iceland
    [
      [-55, 60], [-42, 60], [-32, 68], [-20, 71], [-17, 77], [-28, 82], [-55, 82],
      [-71, 77], [-57, 70], [-52, 64], [-55, 60]
    ],
    [[-24, 65], [-18, 66], [-14, 65], [-17, 63], [-24, 64], [-24, 65]],
    // South America
    [
      [-78, 9], [-74, 11], [-70, 12], [-62, 10], [-53, 5], [-49, 0], [-41, -3],
      [-35, -6], [-38, -13], [-40, -21], [-45, -24], [-49, -28], [-53, -34],
      [-58, -38], [-64, -42], [-66, -48], [-69, -54], [-67, -56], [-74, -53],
      [-75, -44], [-73, -36], [-71, -26], [-71, -18], [-77, -12], [-81, -5],
      [-79, 1], [-78, 9]
    ],
    // Africa
    [
      [-17, 15], [-17, 21], [-13, 27], [-8, 34], [-5, 36], [5, 37], [11, 37], [12, 33],
      [21, 32], [26, 31], [33, 31], [35, 27], [39, 21], [43, 13], [49, 12], [51, 11],
      [48, 4], [41, -2], [40, -10], [36, -18], [34, -25], [29, -32], [22, -35],
      [18, -34], [15, -25], [13, -15], [12, -5], [9, 4], [3, 6], [-7, 5], [-14, 10], [-17, 15]
    ],
    // Madagascar
    [[44, -25], [47, -25], [50, -15], [49, -12], [44, -17], [44, -25]],
    // Europe & Asia
    [
      [-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54], [9, 57], [5, 61],
      [12, 66], [20, 70], [30, 71], [44, 67], [60, 70], [72, 73], [92, 76], [112, 75],
      [135, 72], [160, 69], [178, 66], [170, 61], [161, 59], [156, 51], [152, 58],
      [141, 53], [136, 45], [130, 38], [129, 35], [126, 38], [121, 39], [122, 31],
      [118, 24], [112, 21], [108, 17], [109, 12], [104, 10], [102, 13], [103, 2],
      [100, 7], [97, 15], [93, 20], [89, 22], [85, 19], [80, 13], [78, 8], [75, 14],
      [72, 20], [68, 24], [61, 25], [56, 26], [51, 28], [56, 24], [59, 22], [53, 16],
      [44, 13], [36, 28], [35, 36], [27, 37], [26, 41], [23, 38], [20, 40], [14, 45],
      [17, 40], [15, 38], [12, 41], [8, 44], [3, 42], [-2, 37], [-9, 37]
    ],
    // Great Britain, Ireland, Sri Lanka
    [[-6, 50], [1, 51], [-1, 57], [-5, 58], [-6, 54], [-6, 50]],
    [[-10, 52], [-6, 52], [-6, 55], [-10, 54], [-10, 52]],
    [[80, 9], [82, 7], [81, 6], [79, 8], [80, 9]],
    // Japan & Philippines
    [[130, 32], [136, 34], [141, 38], [145, 44], [140, 42], [136, 37], [130, 32]],
    [[120, 18], [123, 14], [126, 7], [122, 7], [120, 14], [120, 18]],
    // Indonesia / Borneo / Sumatra / Java / New Guinea
    [[95, 5], [104, -2], [106, -6], [99, 0], [95, 5]],
    [[106, -7], [114, -8], [114, -6], [106, -6], [106, -7]],
    [[109, -3], [117, -3], [118, 5], [111, 2], [109, -3]],
    [[132, -2], [141, -3], [150, -10], [142, -9], [135, -5], [132, -2]],
    // Australia & Tasmania
    [
      [114, -22], [122, -17], [130, -12], [136, -12], [141, -15], [143, -11], [146, -18],
      [153, -27], [150, -37], [144, -38], [137, -35], [129, -32], [122, -34], [115, -34],
      [113, -26], [114, -22]
    ],
    [[145, -41], [148, -41], [147, -43], [145, -43], [145, -41]],
    // New Zealand
    [[167, -46], [174, -41], [178, -37], [174, -36], [170, -42], [167, -46]],
    // Antarctica
    [
      [-180, -72], [-150, -77], [-115, -73], [-80, -73], [-60, -64], [-42, -75], [-10, -71],
      [25, -69], [65, -67], [105, -66], [140, -67], [168, -71], [180, -75],
      [180, -90], [-180, -90], [-180, -72]
    ]
  ];

  // Fast 3D seamless value noise for spherical planetary terrain, ocean bathymetry & clouds
  function hash3(ix, iy, iz) {
    const n = Math.sin(ix * 127.1 + iy * 311.7 + iz * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function noise3(x, y, z) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fy = y - iy;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const uz = fz * fz * (3 - 2 * fz);

    const n000 = hash3(ix, iy, iz);
    const n100 = hash3(ix + 1, iy, iz);
    const n010 = hash3(ix, iy + 1, iz);
    const n110 = hash3(ix + 1, iy + 1, iz);
    const n001 = hash3(ix, iy, iz + 1);
    const n101 = hash3(ix + 1, iy, iz + 1);
    const n011 = hash3(ix, iy + 1, iz + 1);
    const n111 = hash3(ix + 1, iy + 1, iz + 1);

    const nx00 = n000 + (n100 - n000) * ux;
    const nx10 = n010 + (n110 - n010) * ux;
    const nx01 = n001 + (n101 - n001) * ux;
    const nx11 = n011 + (n111 - n011) * ux;
    const nxy0 = nx00 + (nx10 - nx00) * uy;
    const nxy1 = nx01 + (nx11 - nx01) * uy;
    return nxy0 + (nxy1 - nxy0) * uz;
  }

  function fbm3(x, y, z, octaves = 4) {
    let val = 0;
    let amp = 0.5;
    let freq = 1.0;
    for (let i = 0; i < octaves; i++) {
      val += amp * noise3(x * freq, y * freq, z * freq);
      freq *= 2.05;
      amp *= 0.5;
    }
    return val;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function mixRgb(c1, c2, t) {
    const k = Math.max(0, Math.min(1, t));
    return [lerp(c1[0], c2[0], k), lerp(c1[1], c2[1], k), lerp(c1[2], c2[2], k)];
  }

  function generateRealisticEarthTextures() {
    const W = 1280;
    const H = 640;

    // Build feathered land mask for smooth organic coastlines & continental shelves
    const featherCanvas = document.createElement('canvas');
    featherCanvas.width = W;
    featherCanvas.height = H;
    const fCtx = featherCanvas.getContext('2d');
    fCtx.fillStyle = '#000000';
    fCtx.fillRect(0, 0, W, H);

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = MASK_W;
    maskCanvas.height = MASK_H;
    landMaskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
    landMaskCtx.fillStyle = '#000000';
    landMaskCtx.fillRect(0, 0, MASK_W, MASK_H);

    const project = (lon, lat, w, h) => ({
      x: ((lon + 180) / 360) * w,
      y: ((90 - lat) / 180) * h
    });

    const tracePoly = (targetCtx, poly, w, h) => {
      targetCtx.beginPath();
      poly.forEach(([lon, lat], i) => {
        const p = project(lon, lat, w, h);
        if (i === 0) targetCtx.moveTo(p.x, p.y);
        else targetCtx.lineTo(p.x, p.y);
      });
      targetCtx.closePath();
    };

    // Draw crisp land mask (for click ocean/land detection) & blurred mask (for coastal feathering)
    fCtx.save();
    fCtx.filter = 'blur(7px)';
    fCtx.fillStyle = '#ffffff';
    CONTINENTS.forEach(poly => {
      tracePoly(fCtx, poly, W, H);
      fCtx.fill();
      tracePoly(landMaskCtx, poly, MASK_W, MASK_H);
      landMaskCtx.fillStyle = '#ffffff';
      landMaskCtx.fill();
    });
    fCtx.restore();

    const maskPixels = fCtx.getImageData(0, 0, W, H).data;

    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = W;
    colorCanvas.height = H;
    const ctx = colorCanvas.getContext('2d');
    const colorImg = ctx.createImageData(W, H);

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = W;
    roughCanvas.height = H;
    const rCtx = roughCanvas.getContext('2d');
    const roughImg = rCtx.createImageData(W, H);

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = W;
    bumpCanvas.height = H;
    const bCtx = bumpCanvas.getContext('2d');
    const bumpImg = bCtx.createImageData(W, H);

    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = W;
    cloudCanvas.height = H;
    const cCtx = cloudCanvas.getContext('2d');
    const cloudImg = cCtx.createImageData(W, H);

    // Palette anchors matching real Earth photography
    const C_ABYSS = [8, 38, 86];
    const C_PELAGIC = [14, 72, 138];
    const C_SHELF = [26, 138, 186];
    const C_SHALLOW = [58, 178, 212];
    const C_RAINFOREST = [30, 88, 36];
    const C_FOREST = [64, 118, 48];
    const C_SAVANNA = [126, 146, 72];
    const C_DESERT = [204, 174, 116];
    const C_ROCK = [132, 118, 102];
    const C_SNOW = [238, 244, 250];

    for (let py = 0; py < H; py++) {
      const lat = 90 - ((py + 0.5) / H) * 180;
      const absLat = Math.abs(lat);
      const theta = (90 - lat) * (Math.PI / 180);
      const sinT = Math.sin(theta);
      const sy = Math.cos(theta);

      for (let px = 0; px < W; px++) {
        const idx = (py * W + px) * 4;
        const lon = ((px + 0.5) / W) * 360 - 180;
        const phi = (lon + 180) * (Math.PI / 180);
        const sx = -Math.cos(phi) * sinT;
        const sz = Math.sin(phi) * sinT;

        const baseMask = maskPixels[idx] / 255; // 0 ocean -> 1 land
        const nCoast = fbm3(sx * 7.5 + 11, sy * 7.5 + 3, sz * 7.5 + 7, 4);
        const nDetail = fbm3(sx * 18.0 + 2, sy * 18.0 + 5, sz * 18.0 + 9, 3);
        const nMoisture = fbm3(sx * 3.4 + 21, sy * 3.4 + 13, sz * 3.4 + 4, 3);

        // Organic coastline perturbation (preserves deep open ocean and deep continent interiors)
        const landMetric = baseMask + (nCoast - 0.5) * 0.24;

        let rgb;
        let roughVal;
        let bumpVal;

        if (landMetric <= 0.48) {
          // OCEAN PIXEL
          const shelfFactor = Math.max(0, Math.min(1, (landMetric - 0.10) / 0.38));
          const bathyWave = nCoast * 0.65 + nDetail * 0.35;
          rgb = mixRgb(C_ABYSS, C_PELAGIC, bathyWave);
          if (shelfFactor > 0.35) {
            const sT = (shelfFactor - 0.35) / 0.65;
            rgb = mixRgb(rgb, mixRgb(C_SHELF, C_SHALLOW, sT), sT * 0.88);
          }

          // Polar pack ice & sea ice edge
          const iceEdge = 74 + (nCoast - 0.5) * 9;
          if (absLat > iceEdge) {
            const iceT = Math.min(1, (absLat - iceEdge) / 8);
            rgb = mixRgb(rgb, C_SNOW, iceT * 0.92);
            roughVal = Math.round(lerp(68, 200, iceT));
          } else {
            roughVal = 66; // glossy reflective water
          }
          bumpVal = Math.round(28 + bathyWave * 14);
        } else {
          // CONTINENTAL LAND PIXEL
          const interior = Math.min(1, (landMetric - 0.48) / 0.52);
          const ridge = Math.pow(Math.max(0, 1 - Math.abs(nDetail * 2 - 1)), 2);
          const elev = Math.min(1, interior * 0.55 + ridge * 0.35 + nCoast * 0.22);

          // Climate/biome based on latitude + moisture + desert belt (Sahara/Arabia/Australia/SW US)
          const desertBelt = Math.exp(-Math.pow((absLat - 25) / 11, 2));
          const aridity = desertBelt * 0.72 + (1 - nMoisture) * 0.52;

          if (absLat > 66 + (nCoast - 0.5) * 6 || elev > 0.86) {
            rgb = mixRgb(C_ROCK, C_SNOW, Math.min(1, (absLat > 66 ? 0.88 : (elev - 0.80) * 5)));
          } else if (aridity > 0.72) {
            rgb = mixRgb(C_SAVANNA, C_DESERT, Math.min(1, (aridity - 0.72) * 3.5));
          } else if (absLat < 16 && nMoisture > 0.44) {
            rgb = mixRgb(C_FOREST, C_RAINFOREST, Math.min(1, (nMoisture - 0.44) * 3.2));
          } else {
            rgb = mixRgb(C_FOREST, C_SAVANNA, Math.min(1, aridity * 0.95));
          }

          // Mountain relief shading
          if (elev > 0.58 && elev <= 0.86) {
            rgb = mixRgb(rgb, C_ROCK, (elev - 0.58) * 1.9);
          }

          // Subtle micro-texture variation
          const micro = (nDetail - 0.5) * 26;
          rgb = [rgb[0] + micro, rgb[1] + micro, rgb[2] + micro];

          roughVal = 224; // matte terrain
          bumpVal = Math.round(90 + elev * 155);
        }

        colorImg.data[idx] = Math.max(0, Math.min(255, Math.round(rgb[0])));
        colorImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(rgb[1])));
        colorImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(rgb[2])));
        colorImg.data[idx + 3] = 255;

        roughImg.data[idx] = roughVal;
        roughImg.data[idx + 1] = roughVal;
        roughImg.data[idx + 2] = roughVal;
        roughImg.data[idx + 3] = 255;

        bumpImg.data[idx] = bumpVal;
        bumpImg.data[idx + 1] = bumpVal;
        bumpImg.data[idx + 2] = bumpVal;
        bumpImg.data[idx + 3] = 255;

        // SWIRLING ATMOSPHERIC CLOUDS (domain-warped spherical FBM)
        const warp = fbm3(sx * 2.5 + 5, sy * 2.5 + 8, sz * 2.5 + 1, 3);
        const cloudVal = fbm3(
          sx * 4.2 + warp * 1.8,
          sy * 6.5 - warp * 0.9,
          sz * 4.2 + warp * 1.6,
          4
        );
        const stormBand = 0.06 * Math.cos((absLat - 45) * 0.08);
        const cAlpha = Math.max(0, Math.min(1, (cloudVal + stormBand - 0.53) * 3.1));
        cloudImg.data[idx] = 248;
        cloudImg.data[idx + 1] = 252;
        cloudImg.data[idx + 2] = 255;
        cloudImg.data[idx + 3] = Math.round(cAlpha * 205);
      }
    }

    ctx.putImageData(colorImg, 0, 0);
    rCtx.putImageData(roughImg, 0, 0);
    bCtx.putImageData(bumpImg, 0, 0);
    cCtx.putImageData(cloudImg, 0, 0);

    const colorTex = new THREE.CanvasTexture(colorCanvas);
    colorTex.anisotropy = 8;
    const roughTex = new THREE.CanvasTexture(roughCanvas);
    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    const cloudTex = new THREE.CanvasTexture(cloudCanvas);

    return { colorTex, roughTex, bumpTex, cloudTex };
  }

  function isLandCoordinate(lat, lon) {
    if (!landMaskCtx) return false;
    const x = Math.min(MASK_W - 1, Math.max(0, Math.round(((lon + 180) / 360) * MASK_W)));
    const y = Math.min(MASK_H - 1, Math.max(0, Math.round(((90 - lat) / 180) * MASK_H)));
    const pixel = landMaskCtx.getImageData(x, y, 1, 1).data;
    return pixel[0] > 128;
  }

  // ---------------- SPRITE HELPERS ----------------
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawOceanLabelTexture(text, accentColor, isLight) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 112;
    const ctx = c.getContext('2d');

    ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(6, 16, 32, 0.80)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3.5;
    roundRect(ctx, 18, 22, 476, 68, 34);
    ctx.fill();
    ctx.stroke();

    ctx.font = "700 30px 'Space Grotesk', sans-serif";
    ctx.fillStyle = isLight ? '#0a2540' : '#f1f5f9';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.toUpperCase(), 256, 57);
    return new THREE.CanvasTexture(c);
  }

  const CONTINENT_LABELS = [
    { name: 'NORTH AMERICA', lat: 46, lon: -102 },
    { name: 'SOUTH AMERICA', lat: -15, lon: -60 },
    { name: 'EUROPE', lat: 51, lon: 14 },
    { name: 'AFRICA', lat: 6, lon: 21 },
    { name: 'ASIA', lat: 44, lon: 92 },
    { name: 'AUSTRALIA', lat: -25, lon: 134 },
    { name: 'ANTARCTICA', lat: -80, lon: 15 }
  ];

  const COUNTRY_LABELS = [
    { name: 'Canada', lat: 58, lon: -106 },
    { name: 'USA', lat: 39, lon: -98 },
    { name: 'Mexico', lat: 23, lon: -102 },
    { name: 'Brazil', lat: -10, lon: -52 },
    { name: 'Argentina', lat: -36, lon: -64 },
    { name: 'UK', lat: 54, lon: -2 },
    { name: 'France', lat: 47, lon: 2 },
    { name: 'Germany', lat: 51, lon: 10 },
    { name: 'Spain', lat: 40, lon: -4 },
    { name: 'Italy', lat: 43, lon: 12 },
    { name: 'Norway', lat: 64, lon: 11 },
    { name: 'Egypt', lat: 27, lon: 30 },
    { name: 'Nigeria', lat: 9, lon: 8 },
    { name: 'South Africa', lat: -29, lon: 24 },
    { name: 'Saudi Arabia', lat: 24, lon: 45 },
    { name: 'India', lat: 21, lon: 78 },
    { name: 'China', lat: 35, lon: 104 },
    { name: 'Japan', lat: 36, lon: 138 },
    { name: 'Russia', lat: 61, lon: 95 },
    { name: 'Indonesia', lat: -2, lon: 115 },
    { name: 'New Zealand', lat: -42, lon: 173 }
  ];

  function drawGeoLabelTexture(text, kind, isLight) {
    const c = document.createElement('canvas');
    c.width = 380;
    c.height = 76;
    const ctx = c.getContext('2d');

    if (kind === 'continent') {
      ctx.font = "700 24px 'Space Grotesk', sans-serif";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.78)' : 'rgba(6, 16, 32, 0.58)';
      roundRect(ctx, 36, 16, 308, 44, 10);
      ctx.fill();
      ctx.fillStyle = isLight ? '#92400e' : '#fde68a';
      ctx.fillText(text, 190, 39);
    } else {
      ctx.font = "600 19px 'IBM Plex Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.76)' : 'rgba(5, 14, 28, 0.62)';
      roundRect(ctx, 64, 20, 252, 36, 8);
      ctx.fill();
      ctx.fillStyle = isLight ? '#0f172a' : '#e2e8f0';
      ctx.fillText(text, 190, 38);
    }
    return new THREE.CanvasTexture(c);
  }

  function createDegreeSprite(text, color) {
    const c = document.createElement('canvas');
    c.width = 180;
    c.height = 56;
    const ctx = c.getContext('2d');
    ctx.font = "600 22px 'IBM Plex Mono', monospace";
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 90, 28);

    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.44, 0.14, 1);
    return sprite;
  }

  function buildGlobeRoot() {
    globeRoot = new THREE.Group();
    scene.add(globeRoot);

    // Starfield
    const count = 850;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 24 + Math.random() * 26;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starField = new THREE.Points(
      sGeo,
      new THREE.PointsMaterial({ color: 0xbae6fd, size: 0.08, transparent: true, opacity: 0.55 })
    );
    globeRoot.add(starField);

    // Earth Sphere
    const { colorTex, roughTex, bumpTex, cloudTex } = generateRealisticEarthTextures();
    globeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS, 96, 64),
      new THREE.MeshStandardMaterial({
        map: colorTex,
        roughnessMap: roughTex,
        bumpMap: bumpTex,
        bumpScale: 0.085,
        roughness: 0.85,
        metalness: 0.12
      })
    );
    globeRoot.add(globeMesh);

    // Cloud swirl shell
    cloudMesh = new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS * 1.012, 64, 48),
      new THREE.MeshStandardMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        roughness: 0.9
      })
    );
    globeRoot.add(cloudMesh);

    // Atmosphere Fresnel glow
    atmosphereMesh = new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS * 1.045, 64, 48),
      new THREE.ShaderMaterial({
        vertexShader: `
          varying vec3 vNormal;
          void main() {
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vNormal;
          void main() {
            float intensity = pow(0.66 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.5);
            gl_FragColor = vec4(0.22, 0.72, 0.98, 1.0) * intensity * 0.72;
          }
        `,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false
      })
    );
    globeRoot.add(atmosphereMesh);

    // Latitude & Longitude graticule
    graticuleGroup = new THREE.Group();
    const gridR = GLOBE_RADIUS + 0.015;
    degreeLabelSprites = [];

    for (let lat = -75; lat <= 75; lat += 15) {
      const isEq = lat === 0;
      const isMaj = lat % 30 === 0;
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 4) pts.push(latLonToVector3(lat, lon, gridR));
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({
          color: isEq ? 0x2fd9c8 : 0x38bdf8,
          transparent: true,
          opacity: isEq ? 0.62 : isMaj ? 0.30 : 0.14
        })
      );
      line.userData = { isEq, isMaj };
      graticuleGroup.add(line);

      if (isMaj) {
        const text = isEq ? '0° EQ' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`;
        const spr = createDegreeSprite(text, isEq ? '#2fd9c8' : '#93c5fd');
        spr.position.copy(latLonToVector3(lat, 0, GLOBE_RADIUS + 0.07));
        spr.userData = { text, isEq };
        degreeLabelSprites.push(spr);
        graticuleGroup.add(spr);
      }
    }

    for (let lon = -180; lon < 180; lon += 15) {
      const isPrime = lon === 0 || lon === -180;
      const isMaj = lon % 30 === 0;
      const pts = [];
      for (let lat = -85; lat <= 85; lat += 4) pts.push(latLonToVector3(lat, lon, gridR));
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({
          color: isPrime ? 0xfbbf24 : 0x38bdf8,
          transparent: true,
          opacity: isPrime ? 0.52 : isMaj ? 0.28 : 0.14
        })
      );
      line.userData = { isPrime, isMaj };
      graticuleGroup.add(line);

      if (lon % 60 === 0) {
        const text = lon === 0 ? '0°' : lon === -180 ? '180°' : `${Math.abs(lon)}°${lon > 0 ? 'E' : 'W'}`;
        const spr = createDegreeSprite(text, isPrime ? '#fbbf24' : '#cbd5e1');
        spr.position.copy(latLonToVector3(8, lon, GLOBE_RADIUS + 0.07));
        spr.userData = { text, isPrime };
        degreeLabelSprites.push(spr);
        graticuleGroup.add(spr);
      }
    }
    globeRoot.add(graticuleGroup);

    // Five Ocean Labels + Continents + Major Countries
    oceanLabelsGroup = new THREE.Group();
    oceanLabelSprites = [];
    geoLabelSprites = [];
    D.OCEANS.forEach(ocean => {
      const tex = drawOceanLabelTexture(ocean.name, ocean.color, state.theme === 'light');
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
      const spr = new THREE.Sprite(mat);
      spr.scale.set(1.15, 0.25, 1);
      spr.position.copy(latLonToVector3(ocean.lat, ocean.lon, GLOBE_RADIUS + 0.16));
      spr.userData = { ocean };
      oceanLabelSprites.push(spr);
      oceanLabelsGroup.add(spr);
    });

    CONTINENT_LABELS.forEach(cont => {
      const tex = drawGeoLabelTexture(cont.name, 'continent', state.theme === 'light');
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
      const spr = new THREE.Sprite(mat);
      spr.scale.set(0.88, 0.17, 1);
      spr.position.copy(latLonToVector3(cont.lat, cont.lon, GLOBE_RADIUS + 0.11));
      spr.userData = { name: cont.name, kind: 'continent' };
      geoLabelSprites.push(spr);
      oceanLabelsGroup.add(spr);
    });

    COUNTRY_LABELS.forEach(country => {
      const tex = drawGeoLabelTexture(country.name, 'country', state.theme === 'light');
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
      const spr = new THREE.Sprite(mat);
      spr.scale.set(0.62, 0.125, 1);
      spr.position.copy(latLonToVector3(country.lat, country.lon, GLOBE_RADIUS + 0.08));
      spr.userData = { name: country.name, kind: 'country' };
      geoLabelSprites.push(spr);
      oceanLabelsGroup.add(spr);
    });
    globeRoot.add(oceanLabelsGroup);

    // Surface current particles on globe
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(GLOBE_PARTICLE_COUNT * 3);
    const pCol = new Float32Array(GLOBE_PARTICLE_COUNT * 3);
    globeParticleData = [];

    const warmC = new THREE.Color(0xfbbf24);
    const tealC = new THREE.Color(0x2fd9c8);
    const coolC = new THREE.Color(0x7dd3fc);

    let seeded = 0;
    let tries = 0;
    while (seeded < GLOBE_PARTICLE_COUNT && tries < GLOBE_PARTICLE_COUNT * 6) {
      tries++;
      const lat = Math.random() * 140 - 70;
      const lon = Math.random() * 360 - 180;
      if (isLandCoordinate(lat, lon)) continue;
      const rad = GLOBE_RADIUS + 0.025;
      const v = latLonToVector3(lat, lon, rad);
      pPos[seeded * 3] = v.x;
      pPos[seeded * 3 + 1] = v.y;
      pPos[seeded * 3 + 2] = v.z;

      const absLat = Math.abs(lat);
      const col = absLat < 20 ? warmC : absLat < 45 ? tealC : coolC;
      pCol[seeded * 3] = col.r;
      pCol[seeded * 3 + 1] = col.g;
      pCol[seeded * 3 + 2] = col.b;

      globeParticleData.push({
        lat,
        lon,
        rad,
        speed: 0.4 + Math.random() * 0.5,
        dLon: absLat < 22 ? -0.45 : absLat > 35 ? 0.55 : 0.25,
        dLat: Math.sin(lon * 0.05) * 0.07
      });
      seeded++;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
    globeCurrentParticles = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        size: 0.03,
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending
      })
    );
    globeRoot.add(globeCurrentParticles);

    // Globe Argo Markers Group
    globeArgoGroup = new THREE.Group();
    globeRoot.add(globeArgoGroup);

    // Coordinate Pin
    pinGroup = new THREE.Group();
    pinRing = new THREE.Mesh(
      new THREE.RingGeometry(0.055, 0.088, 32),
      new THREE.MeshBasicMaterial({ color: 0xff7657, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    pinGroup.add(pinRing);
    pinGroup.add(
      new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 14), new THREE.MeshBasicMaterial({ color: 0xffffff }))
    );
    globeRoot.add(pinGroup);
    placePin(state.selectedLat, state.selectedLon);
  }

  function placePin(lat, lon) {
    state.selectedLat = lat;
    state.selectedLon = lon;
    if (!pinGroup) return;
    const pos = latLonToVector3(lat, lon, GLOBE_RADIUS + 0.038);
    pinGroup.position.copy(pos);
    pinGroup.lookAt(0, 0, 0);
    pinGroup.visible = true;
  }

  function focusGlobeOn(lat, lon) {
    placePin(lat, lon);
    if (state.activeView === 'globe' && camera && controls) {
      const dist = camera.position.length() || 6.3;
      camera.position.copy(latLonToVector3(lat, lon, Math.max(4.8, dist)));
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }

  // ==================== 3D SEA WATER COLUMN VISUALIZATION ====================
  function depthToY(depthM) {
    const rawRatio = Math.pow(Math.min(depthM, D.MAXDEPTH_M) / D.MAXDEPTH_M, 0.65);
    return -rawRatio * (9.0 * state.verticalExaggeration);
  }

  function makeSeaLabelSprite(text, color, fontSize = 26) {
    const c = document.createElement('canvas');
    c.width = 340;
    c.height = 70;
    const ctx = c.getContext('2d');
    ctx.font = `600 ${fontSize}px 'IBM Plex Mono', monospace`;
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(text, 170, 35);

    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.4, 0.5, 1);
    return sprite;
  }

  function buildSeaRoot() {
    seaRoot = new THREE.Group();
    seaRoot.visible = false;
    scene.add(seaRoot);

    frameBox = new THREE.Group();
    seaRoot.add(frameBox);

    layerGroup = new THREE.Group();
    seaRoot.add(layerGroup);

    streamGroup = new THREE.Group();
    seaRoot.add(streamGroup);

    floatGroup = new THREE.Group();
    seaRoot.add(floatGroup);

    depthFocusGroup = new THREE.Group();
    seaRoot.add(depthFocusGroup);

    rebuildSeaColumn();
  }

  function buildDepthFocusIndicator() {
    if (!depthFocusGroup) return;
    depthFocusGroup.clear();
    const ext = D.EXTENT;
    const ringGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-ext, 0, -ext),
      new THREE.Vector3(ext, 0, -ext),
      new THREE.Vector3(ext, 0, ext),
      new THREE.Vector3(-ext, 0, ext),
      new THREE.Vector3(-ext, 0, -ext)
    ]);
    const ring = new THREE.Line(
      ringGeo,
      new THREE.LineBasicMaterial({ color: 0x2fd9c8, transparent: true, opacity: 0.95 })
    );
    depthFocusGroup.add(ring);

    const glowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(ext * 2, ext * 2),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    glowPlane.rotation.x = -Math.PI / 2;
    depthFocusGroup.add(glowPlane);
    updateDepthFocusPosition();
  }

  function updateDepthFocusPosition() {
    if (!depthFocusGroup) return;
    const depthM = D.DEPTHS[state.depthIdx] ?? 50;
    depthFocusGroup.position.y = depthToY(depthM);
    depthFocusGroup.visible = state.mode === 'layers';
  }

  function buildBoundingFrame() {
    frameBox.clear();
    const extent = D.EXTENT;
    const h = 9.0 * state.verticalExaggeration;
    const isLight = state.theme === 'light';
    const boxColor = isLight ? 0x64748b : 0x1e3a5f;
    const ringColor = isLight ? 0x94a3b8 : 0x163048;
    const textColor = isLight ? '#1e3a5f' : '#7fa3ab';

    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(extent * 2, h, extent * 2));
    const box = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: boxColor, transparent: true, opacity: 0.55 })
    );
    box.position.y = -h / 2;
    frameBox.add(box);

    [0, 50, 100, 200, 500, 1000, 2000].forEach(depth => {
      const y = depthToY(depth);
      const sprite = makeSeaLabelSprite(depth + ' m', textColor, 26);
      sprite.position.set(-extent - 1.15, y, -extent - 0.2);
      frameBox.add(sprite);

      const ringGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-extent, y, -extent),
        new THREE.Vector3(extent, y, -extent),
        new THREE.Vector3(extent, y, extent),
        new THREE.Vector3(-extent, y, extent),
        new THREE.Vector3(-extent, y, -extent)
      ]);
      frameBox.add(
        new THREE.Line(ringGeo, new THREE.LineBasicMaterial({ color: ringColor, transparent: true, opacity: 0.35 }))
      );
    });

    const b = D.getSelectedCoordinate();
    const coordLbl = makeSeaLabelSprite(`${b.ocean} (${formatLat(b.lat)}, ${formatLon(b.lon)})`, isLight ? '#0284c7' : '#38bdf8', 22);
    coordLbl.scale.set(4.5, 0.55, 1);
    coordLbl.position.set(0, 0.75, -extent - 0.6);
    frameBox.add(coordLbl);

    const nSpr = makeSeaLabelSprite(`NORTH [${formatLat(b.latMax)}]`, isLight ? '#0284c7' : '#38bdf8', 22);
    nSpr.position.set(0, 0.35, -extent - 0.8);
    frameBox.add(nSpr);

    const sSpr = makeSeaLabelSprite(`SOUTH [${formatLat(b.latMin)}]`, textColor, 20);
    sSpr.position.set(0, 0.35, extent + 0.8);
    frameBox.add(sSpr);

    const eSpr = makeSeaLabelSprite(`EAST [${formatLon(b.lonMax)}]`, textColor, 20);
    eSpr.position.set(extent + 0.9, 0.35, 0);
    frameBox.add(eSpr);

    const wSpr = makeSeaLabelSprite(`WEST [${formatLon(b.lonMin)}]`, textColor, 20);
    wSpr.position.set(-extent - 0.9, 0.35, 0);
    frameBox.add(wSpr);
  }

  function buildSeaSurface() {
    if (surfaceMesh) seaRoot.remove(surfaceMesh);
    if (surfaceGrid) seaRoot.remove(surfaceGrid);

    const size = D.EXTENT * 2;
    const geo = new THREE.PlaneGeometry(size, size, 28, 28);
    geo.rotateX(-Math.PI / 2);

    surfaceMesh = new THREE.Mesh(
      geo,
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.22,
        roughness: 0.15,
        metalness: 0.1,
        side: THREE.DoubleSide
      })
    );
    surfaceMesh.position.y = 0.02;
    surfaceMesh.visible = state.showSurface;
    seaRoot.add(surfaceMesh);

    surfaceGrid = new THREE.GridHelper(size, 14, 0x2fd9c8, 0x164e63);
    surfaceGrid.position.y = 0.03;
    surfaceGrid.material.transparent = true;
    surfaceGrid.material.opacity = 0.28;
    surfaceGrid.visible = state.showSurface;
    seaRoot.add(surfaceGrid);
  }

  function buildSeafloor() {
    if (floorMesh) seaRoot.remove(floorMesh);

    const size = D.EXTENT * 2;
    const geo = new THREE.PlaneGeometry(size, size, D.NX - 1, D.NZ - 1);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const ramp = D.COLOR_RAMPS.bathy;

    for (let i = 0; i < pos.count; i++) {
      const xi = i % D.NX;
      const zi = Math.floor(i / D.NX);
      const depthM = D.getBathymetry(xi, zi);
      pos.setY(i, depthToY(depthM));

      // Shallower seafloor lighter sand/teal, deeper trench dark navy
      const t = 1 - Math.min(1, Math.max(0, (depthM - 150) / (D.MAXDEPTH_M - 150)));
      const rgb = D.sampleRamp(ramp, t);
      if (state.mode === 'isosurface' && state.variable === 'bathy') {
        const inRange = depthM >= state.isoThresholdMin && depthM <= state.isoThresholdMax;
        if (inRange) {
          colors[i * 3] = 0.18;
          colors[i * 3 + 1] = 0.92;
          colors[i * 3 + 2] = 0.85;
        } else {
          colors[i * 3] = (rgb[0] / 255) * 0.28;
          colors[i * 3 + 1] = (rgb[1] / 255) * 0.28;
          colors[i * 3 + 2] = (rgb[2] / 255) * 0.35;
        }
      } else {
        colors[i * 3] = rgb[0] / 255;
        colors[i * 3 + 1] = rgb[1] / 255;
        colors[i * 3 + 2] = rgb[2] / 255;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    floorMesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.85,
        metalness: 0.08,
        side: THREE.DoubleSide
      })
    );
    floorMesh.visible = state.showFloor;
    seaRoot.add(floorMesh);
  }

  function makeLayerTexture(di) {
    const c = document.createElement('canvas');
    c.width = D.NX;
    c.height = D.NZ;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(D.NX, D.NZ);
    const rng = D.VARIABLES[state.variable] || D.VARIABLES.temp;
    const ramp = D.COLOR_RAMPS[state.colorMap] || D.COLOR_RAMPS.thermal;
    const depth = D.DEPTHS[di];

    for (let zi = 0; zi < D.NZ; zi++) {
      for (let xi = 0; xi < D.NX; xi++) {
        const idx = (zi * D.NX + xi) * 4;
        const floorM = D.getBathymetry(xi, zi);
        if (depth > floorM) {
          img.data[idx + 3] = 0;
          continue;
        }
        const val = D.sampleVariable(state.variable, xi, zi, di, state.timeDays);
        if (state.mode === 'isosurface' && (val < state.isoThresholdMin || val > state.isoThresholdMax)) {
          img.data[idx + 3] = 0;
          continue;
        }
        const t = (val - rng.min) / (rng.max - rng.min);
        const rgb = D.sampleRamp(ramp, t);
        img.data[idx] = rgb[0];
        img.data[idx + 1] = rgb[1];
        img.data[idx + 2] = rgb[2];
        img.data[idx + 3] = 235;
      }
    }

    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  function buildLayerMeshes() {
    layerGroup.clear();
    layerMeshes = [];
    const size = D.EXTENT * 2;

    D.DEPTHS.forEach((depth, di) => {
      const geo = new THREE.PlaneGeometry(size, size);
      geo.rotateX(-Math.PI / 2);
      const tex = makeLayerTexture(di);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: state.opacity,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = depthToY(depth);
      mesh.userData = { depth, di };
      layerGroup.add(mesh);
      layerMeshes.push(mesh);
    });

    updateLayerOpacity();
  }

  function updateLayerOpacity() {
    layerMeshes.forEach((mesh, di) => {
      if (state.mode === 'isosurface') {
        mesh.material.opacity = Math.min(0.95, Math.max(0.72, state.opacity + 0.22));
      } else {
        const dist = Math.abs(di - state.depthIdx);
        const focusBoost = dist === 0 ? 1.15 : Math.max(0.10, 0.38 - dist * 0.06);
        mesh.material.opacity = Math.min(0.96, state.opacity * focusBoost);
      }
    });
    updateDepthFocusPosition();
  }

  function buildCrossSection() {
    if (crossMesh) seaRoot.remove(crossMesh);

    const isZonal = state.crossAxis === 'z';
    const numCols = isZonal ? D.NX : D.NZ;
    const c = document.createElement('canvas');
    c.width = numCols;
    c.height = D.ND;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(numCols, D.ND);
    const rng = D.VARIABLES[state.variable] || D.VARIABLES.temp;
    const ramp = D.COLOR_RAMPS[state.colorMap] || D.COLOR_RAMPS.thermal;

    for (let di = 0; di < D.ND; di++) {
      for (let col = 0; col < numCols; col++) {
        const xi = isZonal ? col : state.crossPos;
        const zi = isZonal ? state.crossPos : col;
        const idx = (di * numCols + col) * 4;
        if (D.DEPTHS[di] > D.getBathymetry(xi, zi)) {
          img.data[idx + 3] = 0;
          continue;
        }
        const val = D.sampleVariable(state.variable, xi, zi, di, state.timeDays);
        const t = (val - rng.min) / (rng.max - rng.min);
        const rgb = D.sampleRamp(ramp, t);
        img.data[idx] = rgb[0];
        img.data[idx + 1] = rgb[1];
        img.data[idx + 2] = rgb[2];
        img.data[idx + 3] = 240;
      }
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.LinearFilter;
    const h = Math.abs(depthToY(D.DEPTHS[D.ND - 1]));
    const geo = new THREE.PlaneGeometry(D.EXTENT * 2, h);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide
    });
    crossMesh = new THREE.Mesh(geo, mat);
    crossMesh.position.y = -h / 2;

    const normPos = D.normCoord(state.crossPos, numCols) * D.EXTENT;
    if (isZonal) {
      crossMesh.position.z = normPos;
    } else {
      crossMesh.rotation.y = Math.PI / 2;
      crossMesh.position.x = normPos;
    }
    crossMesh.visible = state.mode === 'cross';
    seaRoot.add(crossMesh);
  }

  function buildStreamlines() {
    streamGroup.clear();
    const depthLevels = [1, 3, 5, 7];

    depthLevels.forEach(di => {
      const y = depthToY(D.DEPTHS[di]);
      for (let row = 4; row < D.NZ - 3; row += 5) {
        const pts = [];
        let xi = 2;
        let zi = row;
        for (let step = 0; step < 18; step++) {
          const wx = D.normCoord(xi, D.NX) * D.EXTENT;
          const wz = D.normCoord(zi, D.NZ) * D.EXTENT;
          pts.push(new THREE.Vector3(wx, y, wz));
          const cur = D.getCurrent(Math.round(xi), Math.round(zi), di, state.timeDays);
          xi = Math.max(0, Math.min(D.NX - 1, xi + cur.vx * 1.4));
          zi = Math.max(0, Math.min(D.NZ - 1, zi + cur.vz * 1.4));
        }
        if (pts.length < 2) continue;
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.045, 6, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color: di <= 3 ? 0x2fd9c8 : 0x38bdf8,
          transparent: true,
          opacity: 0.78
        });
        streamGroup.add(new THREE.Mesh(tubeGeo, tubeMat));

        const endPt = pts[pts.length - 1];
        const prevPt = pts[pts.length - 2];
        const dir = endPt.clone().sub(prevPt).normalize();
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(0.11, 0.28, 8),
          new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
        );
        cone.position.copy(endPt);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        streamGroup.add(cone);
      }
    });
    streamGroup.visible = state.mode === 'streams';
  }

  function initParticleFlow() {
    if (particleSystem) seaRoot.remove(particleSystem);

    const geo = new THREE.BufferGeometry();
    particlePositions = new Float32Array(SEA_PARTICLE_COUNT * 3);
    particleVelocities = [];
    particleLifetimes = new Float32Array(SEA_PARTICLE_COUNT);

    for (let i = 0; i < SEA_PARTICLE_COUNT; i++) {
      resetSeaParticle(i, true);
    }

    geo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    particleSystem = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: 0x67e8f9,
        size: 0.09,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending
      })
    );
    particleSystem.visible = state.showParticles || state.mode === 'particles';
    seaRoot.add(particleSystem);
  }

  function resetSeaParticle(i, randomLife = false) {
    const x = (Math.random() * 2 - 1) * D.EXTENT;
    const z = (Math.random() * 2 - 1) * D.EXTENT;
    const di = Math.floor(Math.random() * (D.ND - 2));
    const y = depthToY(D.DEPTHS[di]);
    particlePositions[i * 3] = x;
    particlePositions[i * 3 + 1] = y;
    particlePositions[i * 3 + 2] = z;
    particleVelocities[i] = di;
    particleLifetimes[i] = randomLife ? Math.random() * 100 : 100;
  }

  function updateSeaParticles() {
    if (!particleSystem || !particleSystem.visible) return;
    const pos = particleSystem.geometry.attributes.position.array;

    for (let i = 0; i < SEA_PARTICLE_COUNT; i++) {
      particleLifetimes[i] -= 0.7;
      if (particleLifetimes[i] <= 0) {
        resetSeaParticle(i, false);
        continue;
      }
      const x = pos[i * 3];
      const z = pos[i * 3 + 2];
      const xi = Math.max(0, Math.min(D.NX - 1, Math.round(((x / D.EXTENT + 1) / 2) * (D.NX - 1))));
      const zi = Math.max(0, Math.min(D.NZ - 1, Math.round(((z / D.EXTENT + 1) / 2) * (D.NZ - 1))));
      const cur = D.getCurrent(xi, zi, particleVelocities[i] || 3, state.timeDays);
      pos[i * 3] += cur.vx * 0.045;
      pos[i * 3 + 2] += cur.vz * 0.045;

      if (Math.abs(pos[i * 3]) > D.EXTENT || Math.abs(pos[i * 3 + 2]) > D.EXTENT) {
        resetSeaParticle(i, false);
      }
    }
    particleSystem.geometry.attributes.position.needsUpdate = true;
  }

  function buildPlatformMarkers(observations = []) {
    floatGroup.clear();
    const b = D.getSelectedCoordinate();
    const obsToPlot =
      Array.isArray(observations) && observations.length > 0
        ? observations
        : D.getLastArgoResult()?.observations || [];

    // Plot real Argo observations returned by M1 inside local bounds, or plot center target marker
    const items = obsToPlot.length > 0
      ? obsToPlot.slice(0, 12).map(o => ({
          x: Math.max(-D.EXTENT + 0.4, Math.min(D.EXTENT - 0.4, ((o.longitude - b.lon) / 6.0) * D.EXTENT)),
          z: Math.max(-D.EXTENT + 0.4, Math.min(D.EXTENT - 0.4, (-(o.latitude - b.lat) / 6.0) * D.EXTENT)),
          obs: o
        }))
      : [{ x: 0, z: 0, obs: null }];

    items.forEach(item => {
      const grp = new THREE.Group();
      grp.position.set(item.x, 0.18, item.z);

      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.14, 0.45, 12),
        new THREE.MeshStandardMaterial({
          color: item.obs ? 0xfbbf24 : 0xff7657,
          emissive: item.obs ? 0x92400e : 0x7c2d12,
          roughness: 0.3
        })
      );
      beacon.userData = { observation: item.obs };
      grp.add(beacon);

      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, depthToY(1500), 0)
        ]),
        new THREE.LineBasicMaterial({ color: 0xff7657, transparent: true, opacity: 0.45 })
      );
      grp.add(line);

      floatGroup.add(grp);
    });
    floatGroup.visible = state.showFloats;
  }

  function setArgoMarkers(observations = []) {
    // Update markers on both Globe and 3D Sea Column
    if (globeArgoGroup) {
      while (globeArgoGroup.children.length > 0) globeArgoGroup.remove(globeArgoGroup.children[0]);
      observations.forEach(obs => {
        if (!Number.isFinite(obs.latitude) || !Number.isFinite(obs.longitude)) return;
        const pos = latLonToVector3(obs.latitude, obs.longitude, GLOBE_RADIUS + 0.032);
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(0.032, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
        );
        m.position.copy(pos);
        globeArgoGroup.add(m);
      });
    }
    buildPlatformMarkers(observations);
  }

  function rebuildSeaColumn() {
    buildBoundingFrame();
    buildSeaSurface();
    buildSeafloor();
    buildLayerMeshes();
    buildCrossSection();
    buildStreamlines();
    initParticleFlow();
    buildPlatformMarkers();
    buildDepthFocusIndicator();
    applyMode(state.mode);
  }

  // ==================== VIEW SWITCHING (GLOBE <-> 3D SEA) ====================
  function enterGlobeMode() {
    state.activeView = 'globe';
    globeRoot.visible = true;
    seaRoot.visible = false;
    controls.enablePan = false;
    controls.minDistance = 2.9;
    controls.maxDistance = 12.0;
    controls.maxPolarAngle = Math.PI;
    controls.target.set(0, 0, 0);
    camera.position.copy(latLonToVector3(state.selectedLat, state.selectedLon, 6.2));
    controls.update();
  }

  function enterSeaMode(lat, lon) {
    if (lat !== undefined && lon !== undefined) {
      placePin(lat, lon);
      D.setSelectedCoordinate(lat, lon, D.identifyOcean(lat, lon));
    }
    state.activeView = 'sea';
    globeRoot.visible = false;
    seaRoot.visible = true;
    controls.autoRotate = false;
    controls.enablePan = true;
    controls.minDistance = 3.5;
    controls.maxDistance = 42;
    controls.maxPolarAngle = Math.PI / 2 + 0.14;
    rebuildSeaColumn();
    setCameraPreset('iso');
  }

  // ==================== RAYCASTING FOR BOTH VIEWS ====================
  function setupRaycasting() {
    const dom = renderer.domElement;

    dom.addEventListener('pointerdown', e => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener('pointermove', e => {
      const rect = dom.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);

      if (state.activeView === 'globe') {
        const hits = raycaster.intersectObject(globeMesh);
        if (hits.length > 0) {
          const localPt = globeMesh.worldToLocal(hits[0].point.clone());
          const { lat, lon } = vector3ToLatLon(localPt);
          const isLand = isLandCoordinate(lat, lon);
          const ocean = isLand ? null : D.identifyOcean(lat, lon);
          dom.style.cursor = isLand ? 'grab' : 'pointer';
          if (onHoverCb) {
            onHoverCb({
              mode: 'globe',
              lat,
              lon,
              latLabel: formatLat(lat),
              lonLabel: formatLon(lon),
              isLand,
              ocean
            });
          }
        } else {
          dom.style.cursor = 'grab';
          if (onHoverCb) onHoverCb(null);
        }
      } else {
        // Sea Column Hover Probe
        const visibleLayers = layerMeshes.filter((_, idx) => idx === state.depthIdx);
        const hits = raycaster.intersectObjects(visibleLayers.length ? visibleLayers : [surfaceMesh]);
        if (hits.length > 0 && onHoverCb) {
          const pt = hits[0].point;
          const normX = Math.max(-1, Math.min(1, pt.x / D.EXTENT));
          const normZ = Math.max(-1, Math.min(1, pt.z / D.EXTENT));
          const xi = Math.round(((normX + 1) / 2) * (D.NX - 1));
          const zi = Math.round(((normZ + 1) / 2) * (D.NZ - 1));
          const di = state.depthIdx;
          const b = D.getSelectedCoordinate();
          const lat = b.lat + (-normZ * 6.0);
          const lon = b.lon + (normX * 6.0);
          const depth = D.DEPTHS[di];
          const seafloor = Math.round(D.getBathymetry(xi, zi));
          const temp = D.getTemperature(xi, zi, di, state.timeDays).toFixed(2);
          const sal = D.getSalinity(xi, zi, di, state.timeDays).toFixed(2);
          const bathy = seafloor;
          onHoverCb({
            mode: 'sea',
            lat: formatLat(lat),
            lon: formatLon(lon),
            depth,
            seafloor,
            temp,
            sal,
            bathy,
            waterMass: D.classifyWaterMass(Number(temp), Number(sal), depth)
          });
        } else if (onHoverCb) {
          onHoverCb(null);
        }
      }
    });

    dom.addEventListener('pointerup', e => {
      if (state.activeView !== 'globe') return;
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 5) return;

      const rect = dom.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);

      const hits = raycaster.intersectObject(globeMesh);
      if (hits.length > 0) {
        const localPt = globeMesh.worldToLocal(hits[0].point.clone());
        const { lat, lon } = vector3ToLatLon(localPt);
        const isLand = isLandCoordinate(lat, lon);
        const ocean = isLand ? null : D.identifyOcean(lat, lon);
        placePin(lat, lon);
        if (onGlobeClickCb) {
          onGlobeClickCb({
            lat,
            lon,
            latLabel: formatLat(lat),
            lonLabel: formatLon(lon),
            isLand,
            ocean
          });
        }
      }
    });
  }

  // ==================== SEA CONTROLS & THEME ====================
  function applyMode(mode) {
    state.mode = mode;
    if (!layerGroup) return;
    layerGroup.visible = mode === 'layers' || mode === 'isosurface';
    if (crossMesh) crossMesh.visible = mode === 'cross';
    streamGroup.visible = mode === 'streams';
    if (particleSystem) particleSystem.visible = state.showParticles || mode === 'particles';
    buildSeafloor();
    if (mode === 'isosurface') buildLayerMeshes();
    else updateLayerOpacity();
  }

  function setVariable(varKey) {
    state.variable = varKey;
    const rng = D.VARIABLES[varKey];
    if (rng) state.colorMap = rng.colorMap;

    // Reset sensible default isosurface thresholds for each variable
    if (varKey === 'temp') {
      state.isoThresholdMin = 22;
      state.isoThresholdMax = 30;
    } else if (varKey === 'sal') {
      state.isoThresholdMin = 34.0;
      state.isoThresholdMax = 36.5;
    } else if (varKey === 'bathy') {
      state.isoThresholdMin = 600;
      state.isoThresholdMax = 2200;
    }

    // If user previously switched to streamlines/particles (which hide variable layers), restore layers view
    if (state.mode === 'streams' || state.mode === 'particles') {
      state.mode = 'layers';
    }

    buildSeafloor();
    buildLayerMeshes();
    if (state.mode === 'cross') buildCrossSection();
    applyMode(state.mode);
  }

  function setDepthIndex(di) {
    state.depthIdx = Math.max(0, Math.min(D.ND - 1, di));
    updateLayerOpacity();
  }

  function setCrossSection(axis, pos) {
    state.crossAxis = axis;
    state.crossPos = pos;
    buildCrossSection();
  }

  function setOpacity(val) {
    state.opacity = val;
    updateLayerOpacity();
  }

  function setVerticalExaggeration(val) {
    state.verticalExaggeration = val;
    rebuildSeaColumn();
  }

  function setIsoThresholds(min, max) {
    state.isoThresholdMin = min;
    state.isoThresholdMax = max;
    if (state.mode === 'isosurface') {
      if (state.variable === 'bathy') buildSeafloor();
      buildLayerMeshes();
    }
  }

  function setColorMap(cmap) {
    state.colorMap = cmap;
    buildLayerMeshes();
    if (crossMesh) buildCrossSection();
  }

  function toggleLayer(key, visible) {
    // Globe layers
    if (key === 'grid' && graticuleGroup) { state.showGrid = visible; graticuleGroup.visible = visible; }
    if (key === 'labels' && oceanLabelsGroup) { state.showLabels = visible; oceanLabelsGroup.visible = visible; }
    if (key === 'globeParticles' && globeCurrentParticles) { state.showGlobeParticles = visible; globeCurrentParticles.visible = visible; }
    if (key === 'atmosphere' && atmosphereMesh) { state.showAtmosphere = visible; atmosphereMesh.visible = visible; }
    if (key === 'autorotate') { state.autoRotate = visible; if (controls && state.activeView === 'globe') controls.autoRotate = visible; }
    // Sea layers
    if (key === 'floor' && floorMesh) { state.showFloor = visible; floorMesh.visible = visible; }
    if (key === 'surface' && surfaceMesh) { state.showSurface = visible; surfaceMesh.visible = visible; surfaceGrid.visible = visible; }
    if (key === 'floats' && floatGroup) { state.showFloats = visible; floatGroup.visible = visible; }
    if (key === 'frame' && frameBox) { state.showFrame = visible; frameBox.visible = visible; }
    if (key === 'particles' && particleSystem) { state.showParticles = visible; particleSystem.visible = visible; }
  }

  function setCameraPreset(preset) {
    if (!camera || !controls) return;
    if (state.activeView === 'globe') {
      const dist = 6.2;
      if (preset === 'global') camera.position.copy(latLonToVector3(10, 65, dist));
      else if (preset === 'equator') camera.position.copy(latLonToVector3(0, -140, dist));
      else if (preset === 'arctic') camera.position.copy(latLonToVector3(82, 0, dist));
      else if (preset === 'antarctic') camera.position.copy(latLonToVector3(-82, 60, dist));
      controls.target.set(0, 0, 0);
    } else {
      if (preset === 'iso') { camera.position.set(11.0, 7.5, 12.0); controls.target.set(0, -3.8, 0); }
      else if (preset === 'nadir') { camera.position.set(0.01, 19.0, 0); controls.target.set(0, 0, 0); }
      else if (preset === 'zonal') { camera.position.set(0, -3.5, 18.0); controls.target.set(0, -3.8, 0); }
      else if (preset === 'subsea') { camera.position.set(-11.0, -8.0, 10.0); controls.target.set(0, -2.5, 0); }
    }
    controls.update();
  }

  function setTheme(themeName) {
    state.theme = themeName;
    if (!scene) return;
    const isLight = themeName === 'light';

    scene.background = new THREE.Color(isLight ? 0xcfe5ff : 0x050a14);
    if (starField) starField.visible = !isLight;

    if (ambientLight) ambientLight.intensity = isLight ? 1.18 : 0.78;
    if (sunLight) sunLight.intensity = isLight ? 1.25 : 1.52;
    if (rimLight) rimLight.intensity = isLight ? 0.25 : 0.45;

    // Update graticule contrast for light vs dark mode
    if (graticuleGroup) {
      graticuleGroup.children.forEach(child => {
        if (child.isLine) {
          if (child.userData.isEq) child.material.color.setHex(isLight ? 0x0284c7 : 0x2fd9c8);
          else if (child.userData.isPrime) child.material.color.setHex(isLight ? 0xd97706 : 0xfbbf24);
          else child.material.color.setHex(isLight ? 0x1d4ed8 : 0x38bdf8);
        }
      });
    }

    // Update 5 Ocean + Continent + Country label textures for light vs dark mode
    oceanLabelSprites.forEach(spr => {
      const o = spr.userData.ocean;
      if (spr.material.map) spr.material.map.dispose();
      spr.material.map = drawOceanLabelTexture(o.name, o.color, isLight);
      spr.material.needsUpdate = true;
    });

    geoLabelSprites.forEach(spr => {
      const { name, kind } = spr.userData;
      if (spr.material.map) spr.material.map.dispose();
      spr.material.map = drawGeoLabelTexture(name, kind, isLight);
      spr.material.needsUpdate = true;
    });

    if (state.activeView === 'sea') buildBoundingFrame();
  }

  function captureScreenshot() {
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  }

  function onWindowResize() {
    if (!container || !renderer || !camera) return;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  }

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const elapsed = clock.getElapsedTime();

    if (state.activeView === 'globe') {
      if (cloudMesh) cloudMesh.rotation.y += 0.00025;

      if (globeCurrentParticles && state.showGlobeParticles && globeParticleData.length > 0) {
        const pos = globeCurrentParticles.geometry.attributes.position.array;
        for (let i = 0; i < globeParticleData.length; i++) {
          const p = globeParticleData[i];
          p.lon += p.dLon * p.speed * 0.14;
          p.lat += p.dLat * 0.04;
          if (p.lon > 180) p.lon -= 360;
          if (p.lon < -180) p.lon += 360;
          const v = latLonToVector3(p.lat, p.lon, p.rad);
          pos[i * 3] = v.x;
          pos[i * 3 + 1] = v.y;
          pos[i * 3 + 2] = v.z;
        }
        globeCurrentParticles.geometry.attributes.position.needsUpdate = true;
      }

      if (pinRing && pinGroup.visible) {
        const s = 1 + Math.sin(elapsed * 4.0) * 0.18;
        pinRing.scale.set(s, s, 1);
      }
    } else {
      if (surfaceMesh && surfaceMesh.visible) {
        surfaceMesh.position.y = 0.02 + Math.sin(elapsed * 1.5) * 0.03;
      }
      updateSeaParticles();
    }

    if (controls) controls.update();
    renderer.render(scene, camera);
  }

  function init(containerEl, onHover, onGlobeClick) {
    container = containerEl;
    onHoverCb = onHover;
    onGlobeClickCb = onGlobeClick;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e14);

    camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 300);
    camera.position.copy(latLonToVector3(12, 72, 6.2));

    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    if (typeof THREE.OrbitControls === 'function') {
      controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.enablePan = false;
      controls.minDistance = 2.9;
      controls.maxDistance = 12.0;
      controls.autoRotateSpeed = 0.6;
      controls.target.set(0, 0, 0);
      controls.update();
    }

    ambientLight = new THREE.AmbientLight(0xdbeafe, 0.72);
    scene.add(ambientLight);

    sunLight = new THREE.DirectionalLight(0xffffff, 1.42);
    sunLight.position.set(9, 6, 8);
    scene.add(sunLight);

    rimLight = new THREE.DirectionalLight(0x38bdf8, 0.42);
    rimLight.position.set(-8, -4, -6);
    scene.add(rimLight);

    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();

    buildGlobeRoot();
    buildSeaRoot();

    window.addEventListener('resize', onWindowResize);
    setupRaycasting();
    animate();
  }

  return {
    init,
    getState: () => state,
    enterGlobeMode,
    enterSeaMode,
    placePin,
    focusGlobeOn,
    applyMode,
    setVariable,
    setDepthIndex,
    setCrossSection,
    setOpacity,
    setVerticalExaggeration,
    setIsoThresholds,
    setColorMap,
    toggleLayer,
    setCameraPreset,
    setArgoMarkers,
    rebuildAll: rebuildSeaColumn,
    captureScreenshot,
    setTheme,
    resize: onWindowResize
  };
})();
