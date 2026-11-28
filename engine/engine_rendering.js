/**
 * engine_rendering.js - 2D Canvas Battle Renderer & 7-Layer Visual Pipeline
 *
 * Core responsibilities:
 * - Viewport, DPR & Virtual-to-Screen Coordinate Scaling (mapping EngineArena virtual bounds to Canvas 2D)
 * - Entity Normalization, Deduplication & Y-Axis / Z-Index Depth Sorting (delegating unit/team helpers to EngineUnit & EngineArena)
 * - Modular VFX, Status & UI Drawing Routines (decals, hazards, lane waves, weather, telegraphs, barricades, beams, projectiles, particles, auras, health bars, damage bars & banners)
 * - Ordered 7-Layer Frame Compositing Pipeline (renderLayer1 through renderLayer7 orchestrated by renderAllLayers)
 */

(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) module.exports = exported;
  const g = typeof globalThis !== 'undefined' ? globalThis : root;
  if (g) g.EngineRendering = exported;
  if (typeof window !== 'undefined') window.EngineRendering = exported;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const viewport = { cssWidth: 800, cssHeight: 1000, dpr: 1 };
  let hasCustomViewportMetrics = false;
  const fontCache = new Map();

  const getVirtualBounds = () => globalThis.EngineArena?.VIRTUAL_BOUNDS || { WIDTH: 1000, HEIGHT: 1250 };

  function safeNumber(val, fallback) {
    return (typeof val === 'number' && Number.isFinite(val)) ? val : fallback;
  }

  function safePositive(val, fallback) {
    return (typeof val === 'number' && Number.isFinite(val) && val > 0) ? val : fallback;
  }

  function safeRadius(val, fallback = 0.1) {
    const resolved = (typeof val === 'number' && Number.isFinite(val)) ? val : fallback;
    return Math.max(0.1, resolved);
  }

  function isVfxInactiveOrExpired(item) {
    if (!item) return true;
    if (item.expired === true || item.isDead === true || item.active === false) return true;
    if (item.isPermanent !== true && typeof item.duration === 'number' && item.duration <= 0) return true;
    if (typeof item.alpha === 'number' && item.alpha <= 0) return true;
    return false;
  }

  function isForegroundTelegraph(telegraph) {
    if (!telegraph || typeof telegraph !== 'object') return false;
    const layer = typeof telegraph.layer === 'string' ? telegraph.layer.trim().toLowerCase() : '';
    return Boolean(
      telegraph.renderAboveUnits === true ||
      layer === 'top' ||
      layer === 'above_units'
    );
  }

  function resolveCanvasContext(ctxOrCanvas) {
    if (!ctxOrCanvas) return null;
    if (typeof ctxOrCanvas.getContext === 'function') {
      return ctxOrCanvas.getContext('2d');
    }
    if (typeof ctxOrCanvas.clearRect === 'function') {
      return ctxOrCanvas;
    }
    return null;
  }

  function collectUniqueItems(primaryArr, aliasArr) {
    const hasPrimary = Array.isArray(primaryArr);
    const hasAlias = Array.isArray(aliasArr);
    if (!hasPrimary && !hasAlias) return [];
    if (hasPrimary && !hasAlias) return primaryArr;
    if (!hasPrimary && hasAlias) return aliasArr;
    if (primaryArr === aliasArr) return primaryArr;

    const seen = new Set();
    const merged = [];
    for (let i = 0; i < primaryArr.length; i++) {
      const item = primaryArr[i];
      if (item && !seen.has(item)) {
        seen.add(item);
        merged.push(item);
      }
    }
    for (let i = 0; i < aliasArr.length; i++) {
      const item = aliasArr[i];
      if (item && !seen.has(item)) {
        seen.add(item);
        merged.push(item);
      }
    }
    return merged;
  }

  function setViewportMetrics(metrics) {
    if (!metrics) return;
    let updated = false;
    if (typeof metrics.cssWidth === 'number' && Number.isFinite(metrics.cssWidth) && metrics.cssWidth > 0) {
      viewport.cssWidth = metrics.cssWidth;
      updated = true;
    }
    if (typeof metrics.cssHeight === 'number' && Number.isFinite(metrics.cssHeight) && metrics.cssHeight > 0) {
      viewport.cssHeight = metrics.cssHeight;
      updated = true;
    }
    if (typeof metrics.dpr === 'number' && Number.isFinite(metrics.dpr) && metrics.dpr > 0) {
      viewport.dpr = metrics.dpr;
      updated = true;
    }
    if (updated) {
      hasCustomViewportMetrics = true;
    }
  }

  function resolveViewportForContext(ctx) {
    const effectiveDpr = safePositive(viewport.dpr, 1);
    let renderWidth = safePositive(viewport.cssWidth, 800);
    let renderHeight = safePositive(viewport.cssHeight, 1000);

    const canvas = ctx?.canvas;
    const hasCanvasSize = Boolean(
      canvas &&
      typeof canvas.width === 'number' && Number.isFinite(canvas.width) && canvas.width > 0 &&
      typeof canvas.height === 'number' && Number.isFinite(canvas.height) && canvas.height > 0
    );

    if (hasCanvasSize) {
      const expectedPhysicalW = renderWidth * effectiveDpr;
      const expectedPhysicalH = renderHeight * effectiveDpr;
      const isDefaultViewport = !hasCustomViewportMetrics || (renderWidth === 800 && renderHeight === 1000);
      const divergesFromCanvas =
        Math.abs(canvas.width - expectedPhysicalW) > 2 ||
        Math.abs(canvas.height - expectedPhysicalH) > 2;

      if (isDefaultViewport && divergesFromCanvas) {
        renderWidth = canvas.width / effectiveDpr;
        renderHeight = canvas.height / effectiveDpr;
      } else if (divergesFromCanvas) {
        renderWidth = canvas.width / effectiveDpr;
        renderHeight = canvas.height / effectiveDpr;
      }
    }

    const clearWidth = hasCanvasSize ? canvas.width : renderWidth * effectiveDpr;
    const clearHeight = hasCanvasSize ? canvas.height : renderHeight * effectiveDpr;

    return { effectiveDpr, renderWidth, renderHeight, clearWidth, clearHeight };
  }

  function clearCanvas(ctxOrCanvas) {
    const ctx = resolveCanvasContext(ctxOrCanvas);
    if (!ctx) return;

    const canvas = ctx.canvas;
    const clearWidth = (canvas && typeof canvas.width === 'number' && Number.isFinite(canvas.width) && canvas.width > 0)
      ? canvas.width
      : safePositive(viewport.cssWidth, 800) * safePositive(viewport.dpr, 1);
    const clearHeight = (canvas && typeof canvas.height === 'number' && Number.isFinite(canvas.height) && canvas.height > 0)
      ? canvas.height
      : safePositive(viewport.cssHeight, 1000) * safePositive(viewport.dpr, 1);

    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, clearWidth, clearHeight);
    } finally {
      ctx.restore();
    }
  }

  function resolveScale(scaleX, scaleY, uniformScale) {
    if (
      typeof scaleX === 'number' && Number.isFinite(scaleX) && scaleX > 0 &&
      typeof scaleY === 'number' && Number.isFinite(scaleY) && scaleY > 0 &&
      typeof uniformScale === 'number' && Number.isFinite(uniformScale) && uniformScale > 0
    ) {
      return { scaleX, scaleY, uniformScale };
    }
    const bounds = getVirtualBounds();
    const width = safePositive(bounds?.WIDTH, 1000);
    const height = safePositive(bounds?.HEIGHT, 1250);
    const sx = safePositive(scaleX, safePositive(viewport.cssWidth, 800) / width);
    const sy = safePositive(scaleY, safePositive(viewport.cssHeight, 1000) / height);
    const uScale = safePositive(uniformScale, Math.min(sx, sy));
    return { scaleX: sx, scaleY: sy, uniformScale: uScale };
  }

  function parseColorToRgba(colorStr, alpha = 1) {
    const safeAlpha = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
    if (!colorStr) return `rgba(243, 208, 120, ${safeAlpha})`;
    const str = String(colorStr).trim();
    if (str.startsWith('#')) {
      let hex = str.slice(1);
      if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
      if (hex.length === 6) {
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
          return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
        }
      }
    }
    const rgb = str.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (rgb) {
      const origAlpha = rgb[4] !== undefined ? parseFloat(rgb[4]) : 1;
      const finalAlpha = Number.isFinite(origAlpha) ? origAlpha * safeAlpha : safeAlpha;
      return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${finalAlpha})`;
    }
    return str.startsWith('rgb') ? str : (safeAlpha === 0 ? 'rgba(243, 208, 120, 0)' : str);
  }

  /* --- Canonical Unit & Normalization Helpers --- */

  const unwrapUnit = (obj) =>
    globalThis.EngineUnit?.unwrapUnit
      ? globalThis.EngineUnit.unwrapUnit(obj)
      : (obj?.unit && !Array.isArray(obj.unit) ? obj.unit : obj);

  const getUnitId = (obj) =>
    globalThis.EngineUnit?.getUnitId
      ? globalThis.EngineUnit.getUnitId(obj)
      : (obj?.instanceId ?? obj?.id ?? obj?.unit?.instanceId ?? obj?.unit?.id ?? null);

  function getNormalizedTeam(entity) {
    if (globalThis.EngineArena?.getNormalizedTeam) return globalThis.EngineArena.getNormalizedTeam(entity);
    const raw = typeof entity === 'string' ? entity : (entity?.team ?? entity?.side ?? '');
    const norm = String(raw).trim().toLowerCase();
    if (norm === 'player') return 'user';
    if (norm === 'ai') return 'enemy';
    return norm;
  }

  const isUserSide = (entity) =>
    globalThis.EngineArena?.isUserSide
      ? globalThis.EngineArena.isUserSide(entity)
      : getNormalizedTeam(entity) === 'user';

  function isHiddenStealthedUnit(unitOrWrapper) {
    if (!unitOrWrapper || typeof unitOrWrapper !== 'object') return false;
    const u = unwrapUnit(unitOrWrapper);
    if (!u || typeof u !== 'object') return false;
    const stealthed = Boolean(
      u.isStealthed ||
      u.stealth ||
      unitOrWrapper.isStealthed ||
      unitOrWrapper.stealth ||
      u.main_stats?.isStealthed ||
      u.main_stats?.stealth
    );
    if (!stealthed) return false;
    const hasTeam = Boolean(u.team || u.side || unitOrWrapper.team || unitOrWrapper.side);
    if (!hasTeam) return false;
    return !isUserSide(u) && !isUserSide(unitOrWrapper);
  }

  function isEntityLivingForRender(entity) {
    if (!entity || typeof entity !== 'object') return false;
    if (entity.isDead === true || entity.despawned === true || entity.breached === true || entity.hasReachedZone === true) {
      return false;
    }
    const u = unwrapUnit(entity);
    if (!u || typeof u !== 'object') return false;
    if (u.isDead === true || u.despawned === true || u.breached === true || u.hasReachedZone === true) {
      return false;
    }
    const hp = u.main_stats?.health_current ?? u.health_current;
    if (typeof hp === 'number' && Number.isFinite(hp) && hp <= 0) {
      return false;
    }
    return true;
  }

  function resolveAttachedHost(entity, entityList) {
    if (!entity || typeof entity !== 'object') return null;
    const u = unwrapUnit(entity) || entity;
    const isAttached = Boolean(entity.isAttached === true || u.isAttached === true);
    if (!isAttached) return null;

    let rawHost = entity.attachedTo || entity.attachedTarget || u.attachedTo || u.attachedTarget || null;
    if (!rawHost && Array.isArray(entityList)) {
      const hostId = entity.attachedAllyId ?? u.attachedAllyId;
      if (hostId != null) {
        rawHost = entityList.find(e => getUnitId(e) === hostId) || null;
      }
    }
    if (!rawHost) return null;
    const host = unwrapUnit(rawHost) || rawHost;
    if (!isEntityLivingForRender(rawHost) || !isEntityLivingForRender(host)) return null;
    return host;
  }

  function isHostOverlayUnit(entity) {
    if (!entity || typeof entity !== 'object') return false;
    const u = unwrapUnit(entity);
    return Boolean(
      entity.isAttached === true ||
      entity.renderAboveHost === true ||
      u?.isAttached === true ||
      u?.renderAboveHost === true
    );
  }

  function getEntityZIndex(entity) {
    if (!entity || typeof entity !== 'object') return 0;
    const u = unwrapUnit(entity);
    if (typeof entity.zIndex === 'number' && Number.isFinite(entity.zIndex)) {
      return entity.zIndex;
    }
    if (typeof u?.zIndex === 'number' && Number.isFinite(u.zIndex)) {
      return u.zIndex;
    }
    return 0;
  }

  function isAttachedToHost(child, potentialHost) {
    if (!child || !potentialHost || child === potentialHost) return false;
    const c = unwrapUnit(child) || child;
    const h = unwrapUnit(potentialHost) || potentialHost;
    if (c === h) return false;

    const directHost = child.attachedTo || child.attachedTarget || c.attachedTo || c.attachedTarget || null;
    if (directHost && (directHost === potentialHost || directHost === h || unwrapUnit(directHost) === h)) {
      return true;
    }

    const hostId = child.attachedAllyId ?? c.attachedAllyId;
    const targetId = getUnitId(potentialHost) ?? getUnitId(h);
    if (hostId != null && targetId != null && hostId === targetId) {
      return true;
    }

    return false;
  }

  function compareUnitsForPainterSort(a, b) {
    const aOverlay = isHostOverlayUnit(a);
    const bOverlay = isHostOverlayUnit(b);
    if (aOverlay !== bOverlay) return aOverlay ? 1 : -1;

    const az = getEntityZIndex(a);
    const bz = getEntityZIndex(b);
    if (az !== bz) return az - bz;

    if (aOverlay && bOverlay) {
      if (isAttachedToHost(a, b)) return 1;
      if (isAttachedToHost(b, a)) return -1;
    }

    const ay = safeNumber(a?.y, 0);
    const by = safeNumber(b?.y, 0);
    if (ay !== by) return ay - by;
    return 0;
  }

  function isTelegraphBoundToStealthedEnemy(telegraph, entityList) {
    if (!telegraph || typeof telegraph !== 'object') return false;
    if (telegraph.target) {
      return isHiddenStealthedUnit(telegraph.target);
    }
    if (telegraph.targetId != null && Array.isArray(entityList)) {
      const targetMatch = entityList.find(e => getUnitId(e) === telegraph.targetId);
      if (targetMatch) return isHiddenStealthedUnit(targetMatch);
    }
    const boundOwner = telegraph.unit || telegraph.caster || telegraph.owner;
    if (boundOwner && isHiddenStealthedUnit(boundOwner)) {
      return true;
    }
    return false;
  }

  function isActiveTargetObject(target) {
    if (!target || typeof target !== 'object') return false;
    if (target.isDead === true || target.despawned === true || target.expired === true || target.active === false) {
      return false;
    }
    const unwrapped = unwrapUnit(target);
    if (unwrapped && unwrapped !== target) {
      if (unwrapped.isDead === true || unwrapped.despawned === true || unwrapped.expired === true || unwrapped.active === false) {
        return false;
      }
    }
    return true;
  }

  function extractTargetCoordinates(target) {
    if (!target || typeof target !== 'object') return null;
    const unwrapped = unwrapUnit(target);
    const rawX =
      (typeof target.x === 'number' && Number.isFinite(target.x)) ? target.x :
      (typeof target.position?.x === 'number' && Number.isFinite(target.position.x)) ? target.position.x :
      (typeof unwrapped?.x === 'number' && Number.isFinite(unwrapped.x)) ? unwrapped.x :
      (typeof unwrapped?.position?.x === 'number' && Number.isFinite(unwrapped.position.x)) ? unwrapped.position.x :
      null;
    const rawY =
      (typeof target.y === 'number' && Number.isFinite(target.y)) ? target.y :
      (typeof target.position?.y === 'number' && Number.isFinite(target.position.y)) ? target.position.y :
      (typeof unwrapped?.y === 'number' && Number.isFinite(unwrapped.y)) ? unwrapped.y :
      (typeof unwrapped?.position?.y === 'number' && Number.isFinite(unwrapped.position.y)) ? unwrapped.position.y :
      null;
    if (rawX === null || rawY === null) return null;
    return { x: rawX, y: rawY };
  }

  function getUnitRadius(entity) {
    if (globalThis.EngineArena?.getUnitRadius) {
      const r = globalThis.EngineArena.getUnitRadius(entity, 20);
      return safePositive(r, 20);
    }
    const u = unwrapUnit(entity);
    if (!u) return 20;
    const baseR = safePositive(u.model_config?.radius ?? u.radius, 20);
    const scale = safePositive(u.model_config?.scale ?? u.scale, 1);
    return safePositive(baseR * scale, 20);
  }

  function getAttachedHudLift(unit, uniformScale) {
    if (!unit || unit.isAttached !== true) return 0;
    const baseLift = 14 * uniformScale;
    const host = resolveAttachedHost(unit);
    if (!host || typeof host.y !== 'number' || !Number.isFinite(host.y) || typeof unit.y !== 'number' || !Number.isFinite(unit.y)) {
      return baseLift;
    }
    const hostR = safeRadius(getUnitRadius(host) * uniformScale, 0.1);
    const unitR = safeRadius(getUnitRadius(unit) * uniformScale, 0.1);
    const hostStatusTopY = (host.y - unit.y) * uniformScale - hostR - 32 * uniformScale;
    const defaultUnitBarBottomY = -unitR - 8 * uniformScale - baseLift;
    if (defaultUnitBarBottomY > hostStatusTopY - 4 * uniformScale) {
      return baseLift + (defaultUnitBarBottomY - (hostStatusTopY - 4 * uniformScale));
    }
    return baseLift;
  }

  function getDamageBarUnitRadius(unit, innerUnit) {
    if (globalThis.EngineArena?.getUnitRadius) {
      const r = globalThis.EngineArena.getUnitRadius(unit, 45);
      if (typeof r === 'number' && Number.isFinite(r) && r > 0) return r;
    }
    const u = innerUnit || unwrapUnit(unit) || unit;
    const baseR = safePositive(
      unit?.model_config?.radius ?? u?.model_config?.radius ?? unit?.radius ?? u?.radius,
      45
    );
    const scale = safePositive(
      unit?.model_config?.scale ?? u?.model_config?.scale ?? unit?.scale ?? u?.scale,
      1
    );
    return safePositive(baseR * scale, 45);
  }

  function resolveDamageBarState(unit) {
    if (!unit || typeof unit !== 'object') {
      return { hasVisibleBar: false, innerUnit: null, barObj: null, maxVal: 0, curVal: 0 };
    }
    const innerUnit = unwrapUnit(unit) || unit;
    if (
      unit.isDead ||
      innerUnit?.isDead ||
      unit.isVisualEffectOnly === true ||
      innerUnit?.isVisualEffectOnly === true ||
      unit.showHealthBar === false ||
      innerUnit?.showHealthBar === false
    ) {
      return { hasVisibleBar: false, innerUnit, barObj: null, maxVal: 0, curVal: 0 };
    }

    const userSide = isUserSide(unit) || isUserSide(innerUnit);
    const isStealthed = Boolean(
      unit.isStealthed ||
      unit.stealth ||
      innerUnit?.isStealthed ||
      innerUnit?.stealth ||
      innerUnit?.main_stats?.isStealthed ||
      innerUnit?.main_stats?.stealth
    );
    if (!userSide && isStealthed) {
      return { hasVisibleBar: false, innerUnit, barObj: null, maxVal: 0, curVal: 0 };
    }

    const barObj = unit.damageBar || innerUnit?.damageBar || null;
    const maxVal = safeNumber(barObj?.max ?? unit.damageBarMax ?? innerUnit?.damageBarMax, 0);
    const curVal = safeNumber(barObj?.current ?? unit.damageBarCurrent ?? innerUnit?.damageBarCurrent, 0);
    const hasVisibleBar = maxVal > 0 && barObj?.visible !== false && barObj?.active !== false;

    return { hasVisibleBar, innerUnit, barObj, maxVal, curVal };
  }

  const getUnitHealthMax = (u) => safePositive(u?.main_stats?.health_max ?? u?.health_max, 100);
  const getUnitHealthCurrent = (u) => safeNumber(u?.main_stats?.health_current ?? u?.health_current, getUnitHealthMax(u));
  const extractUnitIcon = (entity) => entity?.icon || '⚔️';

  function getNormalizedEntities(simulationData) {
    const rawEntities = Array.isArray(simulationData?.entities)
      ? simulationData.entities
      : (Array.isArray(simulationData?.units) ? simulationData.units : null);
    if (!Array.isArray(rawEntities)) return [];

    const activeMap = new Map();
    for (let i = 0; i < rawEntities.length; i++) {
      const entry = rawEntities[i];
      if (!entry || entry.isDead) continue;
      const unit = unwrapUnit(entry);
      if (!unit || unit.isDead) continue;

      const key = getUnitId(entry) ?? getUnitId(unit) ?? `ent_${i}`;
      if (!activeMap.has(key)) activeMap.set(key, unit);
    }

    return Array.from(activeMap.values()).sort(compareUnitsForPainterSort);
  }

  /* --- Individual Drawing Routines --- */

  function drawSafeIcon(ctx, iconStr, x, y, size, fallbackColor) {
    if (!ctx || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const safeSize = safePositive(size, 16);
    const text = String(iconStr || '⚔️');
    const fontPx = Math.max(1, Math.round(safeSize));
    const cacheKey = `${text}_${fontPx}`;
    const font = `${fontPx}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

    ctx.save();
    try {
      let supported = fontCache.get(cacheKey);
      if (supported === undefined) {
        ctx.font = font;
        const w = ctx.measureText(text).width;
        supported = typeof w === 'number' && w > 0 && !Number.isNaN(w);
        fontCache.set(cacheKey, supported);
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (supported) {
        ctx.font = font;
        ctx.fillText(text, x, y);
      } else {
        ctx.fillStyle = fallbackColor || '#c89d38';
        ctx.beginPath();
        ctx.arc(x, y, safeRadius(safeSize * 0.5, 8), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.max(1, Math.round(safeSize * 0.5))}px sans-serif`;
        ctx.fillText(text.charAt(0) || 'U', x, y);
      }
    } finally {
      ctx.restore();
    }
  }

  function drawDecal(ctx, decal, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(decal)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const cx = safeNumber(decal.x, 0) * scaleX;
    const cy = safeNumber(decal.y, 0) * scaleY;
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;

    const radius = safeRadius(safeNumber(decal.radius, 15) * uniformScale, 0.1);
    const radiusY = safeRadius(radius * 0.5, 0.1);
    const rotation = safeNumber(decal.rotation, 0);

    ctx.save();
    try {
      ctx.globalAlpha = Number.isFinite(decal.alpha) ? Math.max(0, Math.min(1, decal.alpha)) : 0.4;
      ctx.fillStyle = decal.color || '#1e1b18';
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius, radiusY, rotation, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0a0806';
      ctx.lineWidth = Math.max(1, uniformScale);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  function drawTacticalWaves(ctx, wave, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(wave)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const x = safeNumber(wave.x, 0) * scaleX;
    const y = safeNumber(wave.y, 0) * scaleY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    const currentRadius = safeRadius(safeNumber(wave.radius, 30) * uniformScale, 0.1);
    const maxRadius = safeRadius(safeNumber(wave.maxRadius, 100) * uniformScale, 1);
    const isCross = wave.symbol === '+' || wave.shape === 'cross';
    const color = wave.color || (isCross ? '#22c55e' : '#f3d078');
    const alpha = Math.max(0, 1.0 - Math.min(1.0, currentRadius / maxRadius));

    ctx.save();
    try {
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha * 0.8;
      ctx.lineWidth = 2 * uniformScale;
      ctx.setLineDash([8 * uniformScale, 4 * uniformScale]);
      ctx.beginPath();
      ctx.arc(x, y, currentRadius, 0, Math.PI * 2);
      ctx.stroke();

      const time = Date.now() / 400;
      ctx.fillStyle = color;
      if (isCross) {
        const crossRadius = Math.max(0.5, 5 * uniformScale);
        const arm = crossRadius * 1.25;
        const thickness = Math.max(1.5, crossRadius * 0.55);
        const halfT = thickness / 2;
        ctx.globalAlpha = alpha;
        for (let i = 0; i < 6; i++) {
          const angle = (i * (Math.PI * 2) / 6) + time;
          const cx = x + Math.cos(angle) * currentRadius;
          const cy = y + Math.sin(angle) * currentRadius;
          ctx.fillRect(cx - arm, cy - halfT, arm * 2, thickness);
          ctx.fillRect(cx - halfT, cy - arm, thickness, arm * 2);
        }
      } else {
        const dotRadius = safeRadius(3 * uniformScale, 0.1);
        for (let i = 0; i < 4; i++) {
          const angle = (i * Math.PI / 2) + time;
          ctx.beginPath();
          ctx.arc(x + Math.cos(angle) * currentRadius, y + Math.sin(angle) * currentRadius, dotRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } finally {
      ctx.restore();
    }
  }

  function drawLaneWave(ctx, wave, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(wave)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);

    const width = (typeof wave.width === 'number' && Number.isFinite(wave.width)) ? wave.width : 500;
    const startX = (typeof wave.startX === 'number' && Number.isFinite(wave.startX))
      ? wave.startX
      : (safeNumber(wave.x, 250) - width * 0.5);
    const height = (typeof wave.height === 'number' && Number.isFinite(wave.height)) ? wave.height : 72;
    const centerY = (typeof wave.y === 'number' && Number.isFinite(wave.y)) ? wave.y : 625;
    const dirY = (typeof wave.dirY === 'number' && Number.isFinite(wave.dirY)) ? wave.dirY : -1;

    const screenX = startX * scaleX;
    const screenW = width * scaleX;
    const screenH = height * scaleY;
    const screenTopY = (centerY - height * 0.5) * scaleY;
    if (
      !Number.isFinite(screenX) ||
      !Number.isFinite(screenW) ||
      !Number.isFinite(screenH) ||
      !Number.isFinite(screenTopY) ||
      screenW <= 0 ||
      screenH <= 0
    ) {
      return;
    }

    const edgeFade = (typeof wave.duration === 'number' && Number.isFinite(wave.duration) && wave.duration < 0.25)
      ? Math.max(0, Math.min(1, wave.duration / 0.25))
      : 1.0;
    const baseAlpha = Number.isFinite(wave.alpha) ? Math.max(0, Math.min(1, wave.alpha)) : 1.0;
    const alpha = edgeFade * baseAlpha;
    if (alpha <= 0) return;

    const leadingY = dirY < 0 ? screenTopY : screenTopY + screenH;
    const trailingY = dirY < 0 ? screenTopY + screenH : screenTopY;
    const surgeColor = wave.color || 'rgba(14, 165, 233, 0.45)';
    const crestColor = wave.crestColor || '#e0f2fe';
    const strokeColor = wave.strokeColor || '#0284c7';

    ctx.save();
    try {
      ctx.globalAlpha *= alpha;

      // Linear gradient water body oriented along dirY (trailing water -> surge fill -> foam crest)
      if (typeof ctx.createLinearGradient === 'function') {
        const grad = ctx.createLinearGradient(screenX, trailingY, screenX, leadingY);
        grad.addColorStop(0, 'rgba(2, 132, 199, 0.12)');
        grad.addColorStop(0.65, surgeColor);
        grad.addColorStop(1, crestColor);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = surgeColor;
      }
      ctx.fillRect(screenX, screenTopY, screenW, screenH);

      // Outer lane wave border
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(1.5, 2.5 * uniformScale);
      ctx.strokeRect(screenX, screenTopY, screenW, screenH);

      // Sinusoidal foaming wave crest along leading edge
      const elapsed = safeNumber(wave.elapsed, 0);
      const phase = elapsed * 8;
      const amplitude = Math.min(screenH * 0.18, 5 * uniformScale);
      const wavelength = Math.max(24 * uniformScale, screenW / 6);
      const frequency = (Math.PI * 2) / wavelength;
      const step = Math.max(4, 8 * uniformScale);

      ctx.strokeStyle = crestColor;
      ctx.lineWidth = Math.max(2, 3 * uniformScale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let dx = 0; dx < screenW; dx += step) {
        const px = screenX + dx;
        const py = leadingY + Math.sin(dx * frequency + phase) * amplitude;
        if (dx === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.lineTo(screenX + screenW, leadingY + Math.sin(screenW * frequency + phase) * amplitude);
      ctx.stroke();

      // Centered wave icon
      drawSafeIcon(
        ctx,
        wave.symbol || '🌊',
        screenX + screenW * 0.5,
        centerY * scaleY,
        Math.max(1, Math.round(30 * uniformScale)),
        strokeColor
      );
    } finally {
      ctx.restore();
    }
  }

  function drawGroundHazard(ctx, hazard, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(hazard)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const hx = safeNumber(hazard.x, 0) * scaleX;
    const hy = safeNumber(hazard.y, 0) * scaleY;
    if (!Number.isFinite(hx) || !Number.isFinite(hy)) return;

    const typeStyles = {
      poison: ['rgba(34, 197, 94, 0.3)', '#22c55e'],
      frost: ['rgba(56, 189, 248, 0.3)', '#38bdf8'],
      void: ['rgba(168, 85, 247, 0.3)', '#a855f7']
    };
    const [defaultFill, defaultBorder] = typeStyles[hazard.type] || ['rgba(239, 68, 68, 0.3)', '#ef4444'];
    const borderColor = hazard.borderColor || hazard.color || defaultBorder;
    const fillColor = hazard.fillColor || hazard.color || defaultFill;

    const radius = safeNumber(hazard.radius, 40) * uniformScale;
    const drawRadius = safeRadius(Math.max(10 * uniformScale, radius + Math.sin(Date.now() / 250) * (3 * uniformScale)), 0.1);
    const borderW = (typeof hazard.borderWidth === 'number' && Number.isFinite(hazard.borderWidth) && hazard.borderWidth > 0) ? hazard.borderWidth : 2;

    ctx.save();
    try {
      ctx.fillStyle = fillColor;
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = borderW * uniformScale;
      ctx.beginPath();
      ctx.arc(hx, hy, drawRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.setLineDash([6 * uniformScale, 3 * uniformScale]);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  function drawWeather(ctx, weather, sX, sY, uScale) {
    if (
      !ctx ||
      !weather ||
      weather.expired === true ||
      weather.isDead === true ||
      weather.active === false ||
      (typeof weather.duration === 'number' && weather.duration <= 0) ||
      (typeof weather.alpha === 'number' && weather.alpha <= 0)
    ) {
      return;
    }

    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const bounds = getVirtualBounds();
    const width = (typeof weather.width === 'number' && Number.isFinite(weather.width) && weather.width > 0)
      ? weather.width
      : safePositive(bounds?.WIDTH, 1000);
    const height = (typeof weather.height === 'number' && Number.isFinite(weather.height) && weather.height > 0)
      ? weather.height
      : safePositive(bounds?.HEIGHT, 1250);
    const drawW = width * scaleX;
    const drawH = height * scaleY;
    if (!Number.isFinite(drawW) || !Number.isFinite(drawH) || drawW <= 0 || drawH <= 0) return;

    const elapsed = (typeof weather.elapsed === 'number' && Number.isFinite(weather.elapsed)) ? weather.elapsed : 0;
    const duration = (typeof weather.duration === 'number' && Number.isFinite(weather.duration)) ? weather.duration : 10.0;
    const fadeIn = Math.min(1, Math.max(0, elapsed / 0.4));
    const fadeOut = Math.min(1, Math.max(0, duration / 0.6));
    const baseAlpha = ((typeof weather.alpha === 'number' && Number.isFinite(weather.alpha)) ? weather.alpha : 1.0) * fadeIn * fadeOut;
    if (baseAlpha <= 0) return;

    const accentColor = weather.accentColor || '#f59e0b';

    ctx.save();
    try {
      // 1. Full-arena atmospheric sandstorm gradient tint
      if (typeof ctx.createLinearGradient === 'function') {
        const tintGrad = ctx.createLinearGradient(0, 0, drawW, drawH);
        tintGrad.addColorStop(0, `rgba(217, 119, 6, ${0.24 * baseAlpha})`);
        tintGrad.addColorStop(0.5, `rgba(245, 158, 11, ${0.19 * baseAlpha})`);
        tintGrad.addColorStop(1, `rgba(180, 83, 9, ${0.14 * baseAlpha})`);
        ctx.fillStyle = tintGrad;
      } else {
        ctx.fillStyle = `rgba(217, 119, 6, ${0.22 * baseAlpha})`;
      }
      ctx.fillRect(0, 0, drawW, drawH);

      // 2. Animated diagonal wind-driven sand streaks sweeping across the full arena
      const streakCount = 22;
      const streakColors = [
        `rgba(253, 230, 138, ${0.42 * baseAlpha})`,
        `rgba(251, 191, 36, ${0.36 * baseAlpha})`,
        `rgba(245, 158, 11, ${0.32 * baseAlpha})`,
        `rgba(217, 119, 6, ${0.28 * baseAlpha})`
      ];
      ctx.lineCap = 'round';
      for (let i = 0; i < streakCount; i++) {
        const seedA = ((i * 73 + 19) % 97) / 97;
        const seedB = ((i * 41 + 31) % 89) / 89;
        const streakLen = (75 + (i % 5) * 28) * uniformScale;
        const angle = 0.22 + ((i % 3) - 1) * 0.04;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);

        const speed = (360 + (i % 6) * 55) * uniformScale;
        const spanX = drawW + streakLen * 2;
        const spanY = drawH + streakLen * 2;

        const rawX = seedA * spanX + elapsed * speed * cosA;
        const rawY = seedB * spanY + elapsed * speed * sinA;
        const headX = (((rawX % spanX) + spanX) % spanX) - streakLen;
        const headY = (((rawY % spanY) + spanY) % spanY) - streakLen;
        const tailX = headX - cosA * streakLen;
        const tailY = headY - sinA * streakLen;

        ctx.strokeStyle = streakColors[i % streakColors.length];
        ctx.lineWidth = Math.max(1, (1.2 + (i % 3) * 0.65) * uniformScale);
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(headX, headY);
        ctx.stroke();
      }

      // 3. Drifting swirling dust motes across both lanes scaled by uScale
      const moteCount = 28;
      const moteColors = [
        `rgba(254, 243, 199, ${0.55 * baseAlpha})`,
        `rgba(253, 224, 71, ${0.45 * baseAlpha})`,
        `rgba(245, 158, 11, ${0.50 * baseAlpha})`,
        `rgba(217, 119, 6, ${0.42 * baseAlpha})`
      ];
      for (let i = 0; i < moteCount; i++) {
        const laneOffset = (i % 2 === 0) ? 0 : 0.5;
        const laneFracX = (((i * 29 + 11) % 47) / 47) * 0.5 + laneOffset;
        const fracY = ((i * 53 + 17) % 83) / 83;

        const driftX = elapsed * (110 + (i % 5) * 28) * scaleX;
        const swirlX = Math.cos(elapsed * (2.2 + (i % 4) * 0.45) + i * 1.7) * (18 + (i % 3) * 8) * uniformScale;
        const swirlY = Math.sin(elapsed * (2.6 + (i % 5) * 0.4) + i * 2.1) * (14 + (i % 4) * 6) * uniformScale;

        const mx = ((((laneFracX * drawW + driftX) % drawW) + drawW) % drawW) + swirlX;
        const my = ((((fracY * drawH + elapsed * 24 * scaleY) % drawH) + drawH) % drawH) + swirlY;
        const moteRadius = safeRadius((1.8 + (i % 4) * 0.75) * uniformScale, 0.5);

        ctx.fillStyle = moteColors[i % moteColors.length];
        ctx.beginPath();
        ctx.arc(mx, my, moteRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Subtle arena perimeter border glow
      const borderInset = Math.max(1.5, 3 * uniformScale);
      ctx.save();
      try {
        ctx.strokeStyle = accentColor;
        ctx.globalAlpha = 0.55 * baseAlpha;
        ctx.lineWidth = Math.max(2, 4 * uniformScale);
        if ('shadowColor' in ctx) {
          ctx.shadowColor = accentColor;
          ctx.shadowBlur = 12 * uniformScale;
        }
        ctx.strokeRect(
          borderInset,
          borderInset,
          Math.max(1, drawW - borderInset * 2),
          Math.max(1, drawH - borderInset * 2)
        );
      } finally {
        ctx.restore();
      }

      // 5. Small non-intrusive weather badge near the top-center arena edge
      const badgeX = drawW * 0.5;
      const badgeY = 28 * scaleY;
      const badgeRadius = safeRadius(16 * uniformScale, 4);
      const badgeIconSize = Math.max(1, Math.round(18 * uniformScale));

      ctx.save();
      try {
        ctx.globalAlpha = 0.88 * baseAlpha;
        ctx.fillStyle = 'rgba(28, 16, 8, 0.72)';
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, badgeRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = accentColor;
        ctx.lineWidth = Math.max(1, 1.5 * uniformScale);
        ctx.stroke();
      } finally {
        ctx.restore();
      }

      ctx.save();
      try {
        ctx.globalAlpha = baseAlpha;
        drawSafeIcon(ctx, weather.symbol || '🏜️', badgeX, badgeY, badgeIconSize, accentColor);
      } finally {
        ctx.restore();
      }
    } finally {
      ctx.restore();
    }
  }

  function drawMinionTethers(ctx, minion, master, sX, sY, uScale) {
    if (!ctx || !minion || !master || minion.isDead || master.isDead) return;
    if ((!isUserSide(minion) && minion.isStealthed) || (!isUserSide(master) && master.isStealthed)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);

    const mx = minion.x * scaleX;
    const my = minion.y * scaleY;
    const kx = master.x * scaleX;
    const ky = master.y * scaleY;
    if (!Number.isFinite(mx) || !Number.isFinite(my) || !Number.isFinite(kx) || !Number.isFinite(ky)) return;

    ctx.save();
    try {
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.5)';
      ctx.lineWidth = 1.5 * uniformScale;
      ctx.setLineDash([4 * uniformScale, 4 * uniformScale]);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(kx, ky);
      ctx.stroke();

      const progress = (Date.now() % 1000) / 1000;
      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.arc(mx + (kx - mx) * progress, my + (ky - my) * progress, safeRadius(3 * uniformScale, 0.1), 0, Math.PI * 2);
      ctx.fill();
    } finally {
      ctx.restore();
    }
  }

  function drawAttachmentTethers(ctx, entity, host, sX, sY, uScale) {
    if (!ctx || !entity || !host) return;
    if (!isEntityLivingForRender(entity) || !isEntityLivingForRender(host)) return;

    const entityStealthed = Boolean(
      entity.isStealthed || entity.stealth || entity.main_stats?.isStealthed || entity.main_stats?.stealth
    );
    const hostStealthed = Boolean(
      host.isStealthed || host.stealth || host.main_stats?.isStealthed || host.main_stats?.stealth
    );
    if ((!isUserSide(entity) && entityStealthed) || (!isUserSide(host) && hostStealthed)) return;

    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const ex = safeNumber(entity.x, NaN) * scaleX;
    const ey = safeNumber(entity.y, NaN) * scaleY;
    const hx = safeNumber(host.x, NaN) * scaleX;
    const hy = safeNumber(host.y, NaN) * scaleY;
    if (!Number.isFinite(ex) || !Number.isFinite(ey) || !Number.isFinite(hx) || !Number.isFinite(hy)) return;

    ctx.save();
    try {
      const now = Date.now();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
      ctx.lineWidth = 2 * uniformScale;
      ctx.setLineDash([5 * uniformScale, 4 * uniformScale]);
      ctx.lineDashOffset = -((now / 45) % 18) * uniformScale;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(hx, hy);
      ctx.stroke();

      const progress = (now % 1200) / 1200;
      const orbX = ex + (hx - ex) * progress;
      const orbY = ey + (hy - ey) * progress;
      const pulse = 0.85 + 0.3 * Math.sin(now / 140);
      const orbRadius = safeRadius(3 * uniformScale * pulse, 0.1);

      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.4)';
      ctx.beginPath();
      ctx.arc(orbX, orbY, safeRadius(orbRadius * 1.75, 0.1), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius, 0, Math.PI * 2);
      ctx.fill();
    } finally {
      ctx.restore();
    }
  }

  function drawTelegraph(ctx, telegraph, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(telegraph)) return;

    if (telegraph.followTarget === true && isActiveTargetObject(telegraph.target)) {
      const liveCoords = extractTargetCoordinates(telegraph.target);
      if (liveCoords) {
        const offsetX = safeNumber(telegraph.offsetX, 0);
        const offsetY = safeNumber(telegraph.offsetY, 0);
        telegraph.x = liveCoords.x + offsetX;
        telegraph.y = liveCoords.y + offsetY;
      }
    }

    const rawX = telegraph.x ?? telegraph.caster?.x;
    const rawY = telegraph.y ?? telegraph.caster?.y;
    if (typeof rawX !== 'number' || !Number.isFinite(rawX) || typeof rawY !== 'number' || !Number.isFinite(rawY)) return;

    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const x = rawX * scaleX;
    const y = rawY * scaleY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    const shape = telegraph.shape || 'circle';
    const color = telegraph.color || 'rgba(239, 68, 68, 0.35)';
    const strokeColor = telegraph.strokeColor || '#ef4444';

    let centerX = x;
    let centerY = y;
    let iconSize = Math.max(24 * uniformScale, safePositive(telegraph.radius, 50) * uniformScale * 1.15);

    ctx.save();
    try {
      if (typeof telegraph.alpha === 'number' && Number.isFinite(telegraph.alpha)) {
        ctx.globalAlpha *= Math.max(0, Math.min(1, telegraph.alpha));
      }

      if (telegraph.fadeOut) {
        const isPermanent = telegraph.isPermanent === true || telegraph.duration === Infinity || telegraph.maxDuration === Infinity;
        const fadeRatio = (!isPermanent && Number.isFinite(telegraph.duration) && Number.isFinite(telegraph.maxDuration) && telegraph.maxDuration > 0)
          ? Math.max(0, Math.min(1, telegraph.duration / telegraph.maxDuration))
          : 1.0;
        ctx.globalAlpha *= fadeRatio;
      }

      ctx.fillStyle = color;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2 * uniformScale;

      if (telegraph.solidStroke) {
        ctx.setLineDash([]);
      } else {
        ctx.setLineDash([6 * uniformScale, 6 * uniformScale]);
        ctx.lineDashOffset = -((Date.now() / 30) % 12);
      }

      const rawEndX = telegraph.endX ?? telegraph.targetX ?? telegraph.target?.x;
      const rawEndY = telegraph.endY ?? telegraph.targetY ?? telegraph.target?.y;
      const hasEndpoint = (typeof rawEndX === 'number' && Number.isFinite(rawEndX)) &&
        (typeof rawEndY === 'number' && Number.isFinite(rawEndY)) &&
        (rawEndX !== rawX || rawEndY !== rawY);

      if (shape === 'circle') {
        const radius = safeRadius(safeNumber(telegraph.radius, 50) * uniformScale, 0.1);
        if (telegraph.radialGradient) {
          const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
          grad.addColorStop(0, parseColorToRgba(color, 0.05));
          grad.addColorStop(0.75, parseColorToRgba(color, 0.25));
          grad.addColorStop(1, parseColorToRgba(strokeColor, 0.45));
          ctx.fillStyle = grad;
        }
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        centerX = x;
        centerY = y;
        iconSize = Math.max(24 * uniformScale, safePositive(telegraph.radius, 50) * uniformScale * 1.15);
      } else if (shape === 'rectangle' || shape === 'corridor') {
        const fallbackAngle = safeNumber(telegraph.caster?.facingAngle, 0);
        const angle = safeNumber(telegraph.angle, hasEndpoint ? Math.atan2(rawEndY - rawY, rawEndX - rawX) : fallbackAngle);
        const h = safeNumber(telegraph.height, hasEndpoint ? Math.hypot(rawEndX - rawX, rawEndY - rawY) : 150);
        const w = safeNumber(telegraph.width, 40) * Math.hypot(Math.sin(angle) * scaleX, Math.cos(angle) * scaleY);
        const heightVal = h * Math.hypot(Math.cos(angle) * scaleX, Math.sin(angle) * scaleY);
        if (!Number.isFinite(w) || !Number.isFinite(heightVal)) return;

        ctx.save();
        try {
          ctx.translate(x, y);
          ctx.rotate(angle - Math.PI / 2);
          ctx.beginPath();
          ctx.rect(-w / 2, 0, w, heightVal);
          ctx.fill();
          ctx.stroke();
        } finally {
          ctx.restore();
        }

        centerX = x + Math.cos(angle) * (heightVal * 0.5);
        centerY = y + Math.sin(angle) * (heightVal * 0.5);
        iconSize = Math.max(20 * uniformScale, Math.min(Math.abs(w), Math.abs(heightVal)) * 0.75);
      } else if (shape === 'line') {
        let targetX, targetY;
        if (hasEndpoint) {
          targetX = rawEndX * scaleX;
          targetY = rawEndY * scaleY;
        } else if (typeof telegraph.angle === 'number' && Number.isFinite(telegraph.angle)) {
          const dist = safeNumber(telegraph.length ?? telegraph.height, 100);
          targetX = x + Math.cos(telegraph.angle) * dist * scaleX;
          targetY = y + Math.sin(telegraph.angle) * dist * scaleY;
        } else {
          return;
        }
        if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) return;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();

        centerX = (x + targetX) * 0.5;
        centerY = (y + targetY) * 0.5;
        iconSize = Math.max(22 * uniformScale, Math.min(48 * uniformScale, Math.hypot(targetX - x, targetY - y) * 0.35));
      } else if (shape === 'cone') {
        const angle = safeNumber(telegraph.angle, hasEndpoint ? Math.atan2(rawEndY - rawY, rawEndX - rawX) : 0);
        const radius = safeRadius(safeNumber(telegraph.radius, 100) * uniformScale, 0.1);
        const fov = safeNumber(telegraph.fov, Math.PI / 4);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, radius, angle - fov / 2, angle + fov / 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        centerX = x + Math.cos(angle) * (radius * 0.55);
        centerY = y + Math.sin(angle) * (radius * 0.55);
        iconSize = Math.max(22 * uniformScale, radius * 0.55);
      }

      const rawGlyph = (typeof telegraph.icon === 'string' && telegraph.icon.trim().length > 0)
        ? telegraph.icon
        : telegraph.symbol;
      const glyph = (typeof rawGlyph === 'string' && rawGlyph.trim().length > 0) ? rawGlyph : '';

      if (glyph && Number.isFinite(centerX) && Number.isFinite(centerY)) {
        const resolvedIconSize = safePositive(
          (typeof telegraph.iconSize === 'number' && Number.isFinite(telegraph.iconSize) && telegraph.iconSize > 0)
            ? telegraph.iconSize * uniformScale
            : iconSize,
          24 * uniformScale
        );
        const fallbackColor = telegraph.strokeColor || '#f59e0b';

        if (telegraph.pulseIcon === true) {
          const now = (typeof performance !== 'undefined' && typeof performance.now === 'function')
            ? performance.now()
            : Date.now();
          const pulseScale = 1 + 0.06 * Math.sin(now * 0.006);
          ctx.save();
          try {
            ctx.translate(centerX, centerY);
            ctx.scale(pulseScale, pulseScale);
            drawSafeIcon(ctx, glyph, 0, 0, resolvedIconSize, fallbackColor);
          } finally {
            ctx.restore();
          }
        } else {
          drawSafeIcon(ctx, glyph, centerX, centerY, resolvedIconSize, fallbackColor);
        }
      }
    } finally {
      ctx.restore();
    }
  }

  function drawBarricade(ctx, barricade, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(barricade)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const bounds = getVirtualBounds();

    const x1 = safeNumber(barricade.startX, 0) * scaleX;
    const x2 = safeNumber(barricade.endX ?? barricade.width, safePositive(bounds?.WIDTH, 1000)) * scaleX;
    const wallWidth = Math.max(0, x2 - x1);
    const wallThickness = Math.max(0, safeNumber(barricade.thickness ?? barricade.height, 24) * scaleY);
    const centerY = safeNumber(barricade.y, safePositive(bounds?.HEIGHT, 1250) * 0.5) * scaleY;
    if (!Number.isFinite(x1) || !Number.isFinite(wallWidth) || !Number.isFinite(wallThickness) || !Number.isFinite(centerY)) return;

    const topY = centerY - wallThickness * 0.5;
    const alpha = (typeof barricade.duration === 'number' && Number.isFinite(barricade.duration) && barricade.duration < 0.4)
      ? Math.max(0, Math.min(1, barricade.duration / 0.4))
      : 1.0;

    ctx.save();
    try {
      ctx.globalAlpha *= alpha;

      // Ground shadow & stone masonry body
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(x1, topY + 4 * uniformScale, wallWidth, wallThickness);
      ctx.fillStyle = barricade.fillColor || '#78716c';
      ctx.fillRect(x1, topY, wallWidth, wallThickness);

      // Mortar seams
      ctx.strokeStyle = '#44403c';
      ctx.lineWidth = Math.max(1, 1.5 * uniformScale);
      ctx.beginPath();
      ctx.moveTo(x1, centerY);
      ctx.lineTo(x1 + wallWidth, centerY);
      const blockSpacing = Math.max(8, 40 * scaleX);
      for (let bx = x1 + blockSpacing; bx < x1 + wallWidth; bx += blockSpacing) {
        ctx.moveTo(bx, topY);
        ctx.lineTo(bx, centerY);
      }
      for (let bx = x1 + blockSpacing * 0.5; bx < x1 + wallWidth; bx += blockSpacing) {
        ctx.moveTo(bx, centerY);
        ctx.lineTo(bx, topY + wallThickness);
      }
      ctx.stroke();

      // Crest border & center emblem
      const borderColor = barricade.strokeColor || barricade.color || '#3b82f6';
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 2.5 * uniformScale;
      ctx.strokeRect(x1, topY, wallWidth, wallThickness);
      drawSafeIcon(ctx, barricade.symbol || '🧱', x1 + wallWidth * 0.5, centerY, Math.max(1, Math.round(18 * uniformScale)), barricade.strokeColor || '#f3d078');
    } finally {
      ctx.restore();
    }
  }

  function drawHasteAura(ctx, unit, sX, sY, uScale) {
    if (!ctx || !unit || (!isUserSide(unit) && unit.isStealthed)) return;
    const movespeed = unit.main_stats?.movespeed ?? unit.movespeed;
    const baseSpeed = unit.main_stats?.baseMovespeed ?? unit.baseMovespeed ?? 40;
    const isHasted = unit.isHasted || (unit.movespeedMult && unit.movespeedMult > 1.05) || (movespeed !== undefined && movespeed > baseSpeed);
    if (!isHasted) return;

    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const radius = safeRadius(getUnitRadius(unit) * uniformScale, 0.1);
    const sx = unit.x * scaleX;
    const sy = unit.y * scaleY;
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;

    ctx.save();
    try {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.6)';
      ctx.lineWidth = 2 * uniformScale;
      ctx.setLineDash([4 * uniformScale, 4 * uniformScale]);
      ctx.beginPath();
      ctx.ellipse(sx, sy + radius * 0.4, safeRadius(radius * 1.25, 0.1), safeRadius(radius * 0.5, 0.1), 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(245, 158, 11, 0.4)';
      ctx.setLineDash([]);
      ctx.lineWidth = 1.5 * uniformScale;
      for (let i = 0; i < 3; i++) {
        const offsetY = (i - 1) * 6 * uniformScale;
        ctx.beginPath();
        ctx.moveTo(sx - radius * 0.8, sy + offsetY);
        ctx.lineTo(sx - radius * 1.4, sy + offsetY);
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  function drawShieldDome(ctx, unit, sX, sY, uScale) {
    if (!ctx || !unit || (!isUserSide(unit) && unit.isStealthed)) return;
    if (!unit.isShielded && (!unit.shieldAmount || unit.shieldAmount <= 0)) return;

    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const radius = safeRadius(getUnitRadius(unit) * uniformScale, 0.1);
    const sx = unit.x * scaleX;
    const sy = unit.y * scaleY;
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;

    const domeRadius = safeRadius(radius * 1.35 + Math.sin(Date.now() / 200) * 0.4 * uniformScale, 0.1);
    const innerDomeRadius = safeRadius(domeRadius * 0.85, 0.1);

    ctx.save();
    try {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 2.5 * uniformScale;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
      ctx.beginPath();
      ctx.arc(sx, sy, domeRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.lineWidth = 1.5 * uniformScale;
      ctx.beginPath();
      ctx.arc(sx, sy, innerDomeRadius, -Math.PI * 0.3, Math.PI * 0.3);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  function drawIceBlock(ctx, unit, sX, sY, uScale) {
    if (!ctx || !unit || !unit.isFrozen || (!isUserSide(unit) && unit.isStealthed)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const size = safeRadius(getUnitRadius(unit) * uniformScale * 2.4, 0.1);
    const x = unit.x * scaleX - size / 2;
    const y = unit.y * scaleY - size / 2;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    ctx.save();
    try {
      ctx.fillStyle = 'rgba(186, 230, 253, 0.45)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.lineWidth = 2 * uniformScale;
      ctx.fillRect(x, y, size, size);
      ctx.strokeRect(x, y, size, size);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.beginPath();
      ctx.moveTo(x + 4 * uniformScale, y + 4 * uniformScale);
      ctx.lineTo(x + size * 0.4, y + 4 * uniformScale);
      ctx.moveTo(x + 4 * uniformScale, y + 4 * uniformScale);
      ctx.lineTo(x + 4 * uniformScale, y + size * 0.4);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  function drawStunStars(ctx, unit, sX, sY, uScale) {
    if (!ctx || !unit || !unit.isStunned || (!isUserSide(unit) && unit.isStealthed)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const radius = safeRadius(getUnitRadius(unit) * uniformScale, 0.1);
    const sx = unit.x * scaleX;
    const centerY = unit.y * scaleY - radius - 12 * uniformScale;
    if (!Number.isFinite(sx) || !Number.isFinite(centerY)) return;

    const orbitRadius = radius * 0.7;
    const starRadius = safeRadius(3 * uniformScale, 0.1);
    const time = Date.now() / 250;

    ctx.save();
    try {
      for (let i = 0; i < 3; i++) {
        const angle = time + (i * (Math.PI * 2 / 3));
        const starX = sx + Math.cos(angle) * orbitRadius;
        const starY = centerY + Math.sin(angle) * (orbitRadius * 0.35);

        ctx.fillStyle = '#f3d078';
        ctx.beginPath();
        ctx.arc(starX, starY, starRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = uniformScale;
        ctx.beginPath();
        ctx.moveTo(starX - 4 * uniformScale, starY);
        ctx.lineTo(starX + 4 * uniformScale, starY);
        ctx.moveTo(starX, starY - 4 * uniformScale);
        ctx.lineTo(starX, starY + 4 * uniformScale);
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  function drawBeam(ctx, beam, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(beam)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);

    const startX = safeNumber(beam.caster?.x ?? beam.startX ?? beam.fromX, 0) * scaleX;
    const startY = safeNumber(beam.caster?.y ?? beam.startY ?? beam.fromY, 0) * scaleY;
    const endX = safeNumber(beam.target?.x ?? beam.endX ?? beam.toX, 0) * scaleX;
    const endY = safeNumber(beam.target?.y ?? beam.endY ?? beam.toY, 0) * scaleY;
    if (!Number.isFinite(startX) || !Number.isFinite(startY) || !Number.isFinite(endX) || !Number.isFinite(endY)) return;

    const color = beam.color || '#38bdf8';
    const width = safeRadius(safePositive(beam.width, 4) * uniformScale, 0.1);
    const alpha = Number.isFinite(beam.alpha) ? Math.max(0, Math.min(1, beam.alpha)) : 1.0;
    const colorStr = String(color).trim().toLowerCase();
    const isYellowTether = beam.isTether || colorStr === '#facc15' || colorStr === '#eab308' || colorStr === 'yellow';

    ctx.save();
    try {
      ctx.lineCap = 'round';

      if (beam.isChain) {
        const chainColor = beam.color || '#cbd5e1';
        ctx.globalAlpha = alpha;

        ctx.strokeStyle = '#334155';
        ctx.lineWidth = width * 1.5;
        ctx.setLineDash([8 * uniformScale, 4 * uniformScale]);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.strokeStyle = chainColor;
        ctx.lineWidth = width * 0.85;
        ctx.setLineDash([6 * uniformScale, 6 * uniformScale]);
        ctx.lineDashOffset = 3 * uniformScale;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.strokeStyle = chainColor;
        ctx.lineWidth = 1.5 * uniformScale;
        const anchorRadius = safeRadius(width * 1.3, 0.1);
        for (const [ax, ay] of [[startX, startY], [endX, endY]]) {
          ctx.beginPath();
          ctx.arc(ax, ay, anchorRadius, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (isYellowTether) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = width * 1.6;
        ctx.strokeStyle = parseColorToRgba(color, 0.35);
        ctx.globalAlpha = alpha * 0.5;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = width * 2;
        ctx.globalAlpha = alpha * 0.4;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        if (beam.jitter) {
          const dx = endX - startX;
          const dy = endY - startY;
          const steps = Math.max(5, Math.floor(Math.hypot(dx, dy) / Math.max(1, 15 * uniformScale)));
          for (let i = 1; i < steps; i++) {
            const r = i / steps;
            ctx.lineTo(startX + dx * r + (Math.random() - 0.5) * 6 * uniformScale, startY + dy * r + (Math.random() - 0.5) * 6 * uniformScale);
          }
        }
        ctx.lineTo(endX, endY);
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  function drawSimpleTrail(ctx, proj, px, drawY, scaleX, scaleY, uniformScale) {
    if (!ctx || proj.prevX === undefined || proj.prevY === undefined) return;
    const prevPx = proj.prevX * scaleX;
    const prevDrawY = (proj.prevY - safeNumber(proj.prevZ ?? proj.z, 0)) * scaleY;
    if (!Number.isFinite(prevPx) || !Number.isFinite(prevDrawY) || !Number.isFinite(px) || !Number.isFinite(drawY)) return;

    const baseColor = proj.trailColor || proj.color || '#f3d078';

    const grad = ctx.createLinearGradient(prevPx, prevDrawY, px, drawY);
    grad.addColorStop(0, parseColorToRgba(baseColor, 0));
    grad.addColorStop(1, parseColorToRgba(baseColor, 1));

    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1, (safePositive(proj.radius, 5) * 0.8) * uniformScale);
    ctx.beginPath();
    ctx.moveTo(prevPx, prevDrawY);
    ctx.lineTo(px, drawY);
    ctx.stroke();
  }

  function drawProjectile(ctx, proj, sX, sY, uScale) {
    if (!ctx || !proj || proj.isDead || proj.expired) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);

    const px = safeNumber(proj.x, 0) * scaleX;
    const py = safeNumber(proj.y, 0) * scaleY;
    const drawY = py - safeNumber(proj.z, 0) * scaleY;
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(drawY)) return;

    const hasRibbon = proj.hasRibbon === true || proj.trailType === 'ribbon';
    const projBaseRadius = safePositive(proj.radius, 5);

    ctx.save();
    try {
      if (hasRibbon && Array.isArray(proj.trailHistory) && proj.trailHistory.length > 0) {
        const pts = [{ x: px, y: drawY }];
        for (let i = proj.trailHistory.length - 1; i >= 0; i--) {
          const pt = proj.trailHistory[i];
          if (!pt) continue;
          const hx = safeNumber(pt.x, 0) * scaleX;
          const hy = (safeNumber(pt.y, 0) - safeNumber(pt.z, 0)) * scaleY;
          if (!Number.isFinite(hx) || !Number.isFinite(hy)) continue;
          const last = pts[pts.length - 1];
          if (Math.hypot(hx - last.x, hy - last.y) > 0.01) pts.push({ x: hx, y: hy });
        }

        if (pts.length >= 2) {
          const headWidth = safePositive(proj.ribbonWidth, projBaseRadius * 1.2) * uniformScale;
          const ribbonColor = proj.ribbonColor || proj.trailColor || proj.color || '#dc2626';
          const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y);
          grad.addColorStop(0, parseColorToRgba(ribbonColor, 1));
          grad.addColorStop(1, parseColorToRgba(ribbonColor, 0));

          const left = [];
          const right = [];
          const n = pts.length;
          for (let i = 0; i < n; i++) {
            const prev = pts[Math.max(0, i - 1)];
            const next = pts[Math.min(n - 1, i + 1)];
            const vx = next.x - prev.x;
            const vy = next.y - prev.y;
            const len = Math.hypot(vx, vy);
            const halfW = (headWidth * (1 - i / (n - 1))) / 2;
            const nx = len > 0.0001 ? (-vy / len) * halfW : 0;
            const ny = len > 0.0001 ? (vx / len) * halfW : 0;
            left.push({ x: pts[i].x + nx, y: pts[i].y + ny });
            right.push({ x: pts[i].x - nx, y: pts[i].y - ny });
          }

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(left[0].x, left[0].y);
          for (let i = 1; i < n; i++) ctx.lineTo(left[i].x, left[i].y);
          for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
          ctx.closePath();
          ctx.fill();

          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.strokeStyle = grad;
          for (let i = 0; i < n - 1; i++) {
            const segW = headWidth * (1 - i / (n - 1));
            if (segW > 0.05) {
              ctx.lineWidth = segW;
              ctx.beginPath();
              ctx.moveTo(pts[i].x, pts[i].y);
              ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
              ctx.stroke();
            }
          }
        } else {
          drawSimpleTrail(ctx, proj, px, drawY, scaleX, scaleY, uniformScale);
        }
      } else {
        drawSimpleTrail(ctx, proj, px, drawY, scaleX, scaleY, uniformScale);
      }

      const rawAngle = proj.angle ?? Math.atan2(
        safeNumber(proj.vy, 0) * scaleY || (typeof proj.targetY === 'number' && Number.isFinite(proj.targetY) ? proj.targetY * scaleY - py : 0),
        safeNumber(proj.vx, 0) * scaleX || (typeof proj.targetX === 'number' && Number.isFinite(proj.targetX) ? proj.targetX * scaleX - px : 0)
      );
      const angle = safeNumber(rawAngle, 0);
      ctx.translate(px, drawY);
      ctx.rotate(angle);

      if (proj.symbol) {
        const iconSize = safePositive(proj.size, projBaseRadius * 2) * uniformScale;
        drawSafeIcon(ctx, proj.symbol, 0, 0, iconSize, proj.color || '#f3d078');
      } else {
        ctx.fillStyle = proj.color || '#f3d078';
        ctx.beginPath();
        ctx.arc(0, 0, safeRadius(projBaseRadius * uniformScale, 0.1), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = uniformScale;
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  function drawShockwave(ctx, sw, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(sw)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const sx = safeNumber(sw.x, 0) * scaleX;
    const drawY = (safeNumber(sw.y, 0) - safeNumber(sw.z, 0)) * scaleY;
    if (!Number.isFinite(sx) || !Number.isFinite(drawY)) return;

    const maxLife = safePositive(sw.maxLife ?? sw.duration, 1.0);
    const elapsed = (typeof sw.elapsed === 'number' && Number.isFinite(sw.elapsed))
      ? sw.elapsed
      : (typeof sw.life === 'number' && Number.isFinite(sw.life) ? maxLife - sw.life : 0);
    const progress = Math.max(0, Math.min(1, elapsed / maxLife));
    const baseAlpha = Number.isFinite(sw.alpha) ? sw.alpha : 0.85;
    const alpha = Math.max(0, Math.min(1, baseAlpha * (1 - progress)));
    if (alpha <= 0) return;

    const strokeColor = sw.color || '#f3d078';
    ctx.save();
    try {
      if (sw.shape === 'rectangle') {
        const curH = (typeof sw.maxHeight === 'number' && Number.isFinite(sw.maxHeight) && typeof sw.height === 'number' && Number.isFinite(sw.height))
          ? sw.height + (sw.maxHeight - sw.height) * progress
          : safeNumber(sw.height, 16);
        const drawW = safeNumber(sw.width, 40) * uniformScale;
        const drawH = curH * uniformScale;
        const angle = safeNumber(sw.angle, 0);

        ctx.translate(sx, drawY);
        ctx.rotate(Math.atan2(Math.sin(angle) * scaleY, Math.cos(angle) * scaleX));

        ctx.globalAlpha = alpha * 0.6;
        ctx.fillStyle = sw.fillColor || parseColorToRgba(strokeColor, 0.22);
        ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = Math.max(1.5, safePositive(sw.lineWidth, 2.5) * uniformScale);
        ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);

        ctx.globalAlpha = alpha * 0.75;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.5, (safePositive(sw.lineWidth, 2.5) * 0.4) * uniformScale);
        ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        const radius = safeRadius(safeNumber(sw.radius, 10) * uniformScale, 0.1);
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = Math.max(1, safePositive(sw.lineWidth, 2.5) * uniformScale);
        ctx.beginPath();
        ctx.arc(sx, drawY, radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = alpha * 0.7;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.5, (safePositive(sw.lineWidth, 2.5) * 0.4) * uniformScale);
        ctx.beginPath();
        ctx.arc(sx, drawY, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  function drawParticles(ctx, particles, sX, sY, uScale) {
    if (!ctx || !Array.isArray(particles)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);

    ctx.save();
    try {
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (
          !p ||
          p.active === false ||
          p.expired === true ||
          p.isDead === true ||
          (typeof p.alpha === 'number' && p.alpha <= 0) ||
          (typeof p.life === 'number' && p.life <= 0)
        ) {
          continue;
        }

        const maxLife = safePositive(p.lifespan, 1.0);
        const elapsed = (typeof p.elapsed === 'number' && Number.isFinite(p.elapsed))
          ? p.elapsed
          : (maxLife - safeNumber(p.life, 0));
        const progress = Math.max(0, Math.min(1, elapsed / maxLife));
        const baseAlpha = Number.isFinite(p.alpha) ? p.alpha : 1.0;
        const alpha = Math.max(0, Math.min(1, baseAlpha * (1 - progress)));
        if (progress >= 1 || alpha <= 0) continue;

        const px = safeNumber(p.x, 0) * scaleX;
        const drawY = (safeNumber(p.y, 0) - safeNumber(p.z, 0)) * scaleY;
        if (!Number.isFinite(px) || !Number.isFinite(drawY)) continue;

        const radius = Math.max(0.5, safeNumber(p.radius, 3) * uniformScale);

        if (p.shape === 'cross' || p.type === 'heal_cross') {
          const crossColor = p.color || '#4ade80';
          const arm = radius * 1.25;
          const halfT = Math.max(1.5, radius * 0.55) / 2;

          ctx.globalAlpha = alpha * 0.35;
          ctx.fillStyle = crossColor;
          ctx.beginPath();
          ctx.arc(px, drawY, safeRadius(radius * 1.4, 0.1), 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = alpha;
          ctx.fillRect(px - arm, drawY - halfT, arm * 2, halfT * 2);
          ctx.fillRect(px - halfT, drawY - arm, halfT * 2, arm * 2);
          continue;
        }

        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color || '#f3d078';
        ctx.beginPath();
        ctx.arc(px, drawY, radius, 0, Math.PI * 2);
        ctx.fill();

        if (p.strokeColor || p.stroke) {
          ctx.strokeStyle = p.strokeColor || '#ffffff';
          ctx.lineWidth = Math.max(0.5, safePositive(p.strokeWidth, 1) * uniformScale);
          ctx.stroke();
        }

        const vx = safeNumber(p.vx, 0);
        const vy = safeNumber(p.vy, 0);
        const speedSq = vx * vx + vy * vy;
        if (speedSq > 2500 && (p.isBurst || p.type === 'spark' || p.isImpact || p.trail)) {
          ctx.strokeStyle = p.color || '#f3d078';
          ctx.lineWidth = Math.max(0.5, radius * 0.8);
          ctx.beginPath();
          ctx.moveTo(px, drawY);
          ctx.lineTo(px - vx * scaleX * 0.04, drawY - vy * scaleY * 0.04);
          ctx.stroke();
        }
      }
    } finally {
      ctx.restore();
    }
  }

  function drawHealthBar(ctx, unit, sX, sY, uScale) {
    if (!ctx || !unit || unit.isDead) return;
    const innerUnit = unwrapUnit(unit);
    if (
      innerUnit?.isDead ||
      unit.isVisualEffectOnly === true ||
      innerUnit?.isVisualEffectOnly === true ||
      unit.showHealthBar === false ||
      innerUnit?.showHealthBar === false
    ) {
      return;
    }
    const userSide = isUserSide(unit);
    if (!userSide && unit.isStealthed) return;

    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const isAttached = Boolean(unit.isAttached === true);
    const rScreen = safeRadius(getUnitRadius(unit) * uniformScale, 0.1);
    const width = rScreen * 1.76 * (isAttached ? 0.75 : 1);
    const height = (isAttached ? 3.6 : 4.4) * uniformScale;
    const lift = getAttachedHudLift(unit, uniformScale);
    const x = unit.x * scaleX - width / 2;
    const y = unit.y * scaleY - rScreen - 12 * uniformScale - lift;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) return;

    const maxHp = Math.max(1, getUnitHealthMax(unit));
    const curHp = Math.max(0, Math.min(maxHp, getUnitHealthCurrent(unit)));
    const hpPct = curHp / maxHp;

    ctx.save();
    try {
      ctx.fillStyle = 'rgba(10, 10, 10, 0.85)';
      ctx.fillRect(x - uniformScale, y - uniformScale, width + 2 * uniformScale, height + 2 * uniformScale);

      ctx.fillStyle = (userSide && hpPct > 0.25) ? '#3b82f6' : '#e74c3c';
      ctx.fillRect(x, y, width * hpPct, height);

      if (typeof unit.shieldAmount === 'number' && Number.isFinite(unit.shieldAmount) && unit.shieldAmount > 0) {
        const shieldPct = Math.min(1 - hpPct, unit.shieldAmount / maxHp);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.fillRect(x + width * hpPct, y, width * shieldPct, height);
      }

      ctx.strokeStyle = 'rgba(200, 157, 56, 0.6)';
      ctx.lineWidth = uniformScale;
      ctx.strokeRect(x - uniformScale, y - uniformScale, width + 2 * uniformScale, height + 2 * uniformScale);
    } finally {
      ctx.restore();
    }
  }

  function drawDamageBar(ctx, unit, sX, sY, uScale) {
    if (!ctx || !unit) return;
    const { hasVisibleBar, innerUnit, barObj, maxVal, curVal } = resolveDamageBarState(unit);
    if (!hasVisibleBar) return;

    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const rawX = safeNumber(unit.x ?? innerUnit?.x, NaN);
    const rawY = safeNumber(unit.y ?? innerUnit?.y, NaN);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return;

    const isAttached = Boolean(unit.isAttached === true || innerUnit?.isAttached === true);
    const lift = getAttachedHudLift(unit, uniformScale);
    const unitRadius = getDamageBarUnitRadius(unit, innerUnit);
    const hpRScreen = safeRadius(getUnitRadius(unit) * uniformScale, 0.1);
    const screenX = rawX * scaleX;
    const screenY = rawY * scaleY;
    const barWidth = Math.max(isAttached ? 33 : 44, unitRadius * 1.6 * (isAttached ? 0.75 : 1)) * uniformScale;
    const dmgBarHeight = Math.max(4, (isAttached ? 5 : 6) * uniformScale);
    const barX = screenX - barWidth / 2;
    const hpOuterTopY = (screenY - hpRScreen - 12 * uniformScale - lift) - uniformScale;
    const dmgBarY = hpOuterTopY - 3 * uniformScale - dmgBarHeight;
    if (!Number.isFinite(barX) || !Number.isFinite(dmgBarY) || !Number.isFinite(barWidth) || !Number.isFinite(dmgBarHeight)) {
      return;
    }

    const ratio = Math.max(0, Math.min(1, curVal / maxVal));
    const fillWidth = barWidth * ratio;
    const cornerRadius = Math.min(dmgBarHeight * 0.4, 3 * uniformScale);

    ctx.save();
    try {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(barX, dmgBarY, barWidth, dmgBarHeight, cornerRadius);
      } else {
        ctx.rect(barX, dmgBarY, barWidth, dmgBarHeight);
      }
      ctx.fill();

      if (fillWidth > 0) {
        if (typeof ctx.clip === 'function') {
          ctx.save();
          ctx.clip();
        }
        if (typeof ctx.createLinearGradient === 'function') {
          const grad = ctx.createLinearGradient(barX, dmgBarY, barX + barWidth, dmgBarY);
          grad.addColorStop(0, barObj?.color || '#f97316');
          grad.addColorStop(1, barObj?.fillColor || '#facc15');
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = barObj?.color || '#f97316';
        }
        ctx.fillRect(barX, dmgBarY, fillWidth, dmgBarHeight);
        if (typeof ctx.clip === 'function') {
          ctx.restore();
        }
      }

      ctx.strokeStyle = barObj?.borderColor || '#fbbf24';
      ctx.lineWidth = Math.max(1, 1.2 * uniformScale);
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(barX, dmgBarY, barWidth, dmgBarHeight, cornerRadius);
      } else {
        ctx.rect(barX, dmgBarY, barWidth, dmgBarHeight);
      }
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  function drawStatusIndicators(ctx, unit, sX, sY, uScale) {
    if (!ctx || !unit || unit.isDead) return;
    const innerUnit = unwrapUnit(unit) || unit;
    if (innerUnit?.isDead || unit.isVisualEffectOnly === true || innerUnit?.isVisualEffectOnly === true) return;
    const userSide = isUserSide(unit) || isUserSide(innerUnit);
    const isStealthed = Boolean(
      unit.isStealthed ||
      unit.stealth ||
      innerUnit?.isStealthed ||
      innerUnit?.stealth ||
      innerUnit?.main_stats?.isStealthed ||
      innerUnit?.main_stats?.stealth
    );
    if (!userSide && isStealthed) return;

    const badges = [];
    if (unit.isStunned) badges.push('💫');
    if (unit.isFrozen) badges.push('❄️');
    if (unit.isSilenced) badges.push('🤐');
    if (unit.isDisarmed) badges.push('🚫');
    if (unit.isTaunting) badges.push('🛡️');
    if (isStealthed && userSide) badges.push('👤');
    if (unit.isRooted) badges.push('⚓');
    if (unit.isBlind || unit.isBlinded) badges.push('🙈');
    if (unit.isCharmed) badges.push('💖');
    if (unit.isFeared) badges.push('😱');
    if (unit.isAsleep || unit.isSleeping || unit.isSlept) badges.push('💤');
    if (unit.isGlacialSlow || unit.isSlowed || unit.statusEffects?.some(s => s?.id === 'glacial_slow' || s?.isGlacialSlow)) {
      badges.push('🧊');
    }
    if ((getUnitHealthCurrent(unit) / Math.max(1, getUnitHealthMax(unit))) <= 0.2) badges.push('⚠️');

    if (!badges.length) return;

    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const isAttached = Boolean(unit.isAttached === true || innerUnit?.isAttached === true);
    const lift = getAttachedHudLift(unit, uniformScale);
    const rScreen = safeRadius(getUnitRadius(unit) * uniformScale, 0.1);
    const badgeSize = Math.max(1, Math.round((isAttached ? 12 : 14) * uniformScale));
    const startX = unit.x * scaleX - ((badges.length - 1) * badgeSize) / 2;
    const baseY = unit.y * scaleY - rScreen - (isAttached ? 22 : 24) * uniformScale - lift;
    const dmgBarHeight = Math.max(4, (isAttached ? 5 : 6) * uniformScale);
    const { hasVisibleBar } = resolveDamageBarState(unit);
    const indicatorY = hasVisibleBar ? (baseY - (dmgBarHeight + 4 * uniformScale)) : baseY;
    if (!Number.isFinite(startX) || !Number.isFinite(indicatorY)) return;

    ctx.save();
    try {
      for (let i = 0; i < badges.length; i++) {
        drawSafeIcon(ctx, badges[i], startX + i * badgeSize, indicatorY, badgeSize, '#f3d078');
      }
    } finally {
      ctx.restore();
    }
  }

  function renderTextNode(ctx, node, scaleX, scaleY, uniformScale) {
    if (!node || node.active === false || (typeof node.life === 'number' && node.life <= 0)) return;
    const maxLife = safePositive(node.maxLife ?? node.lifespan, 1.0);
    const alpha = (typeof node.life === 'number' && Number.isFinite(node.life))
      ? Math.max(0, Math.min(1, node.life / maxLife))
      : Math.max(0, Math.min(1, safeNumber(node.alpha, 1)));
    if (alpha <= 0) return;

    const sx = safeNumber(node.x, 0) * scaleX;
    const sy = safeNumber(node.y, 0) * scaleY;
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;

    const fontSize = Math.max(1, Math.round(safePositive(node.fontSize, 16) * uniformScale));
    ctx.globalAlpha = alpha;
    ctx.font = `bold ${fontSize}px 'Inter', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const label = String(node.text ?? '');

    ctx.strokeStyle = node.strokeColor || '#000000';
    ctx.lineWidth = 3 * uniformScale;
    ctx.strokeText(label, sx, sy);
    ctx.fillStyle = node.color || '#ffffff';
    ctx.fillText(label, sx, sy);
  }

  function drawFloatingTexts(ctx, simulationData, sX, sY, uScale) {
    if (!ctx) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const pool = globalThis.EngineVFX?.getTextPool?.();
    const list = simulationData?.floatingTexts;

    ctx.save();
    try {
      const rendered = new Set();
      if (Array.isArray(pool)) {
        for (let i = 0; i < pool.length; i++) {
          if (pool[i]?.active) {
            rendered.add(pool[i]);
            renderTextNode(ctx, pool[i], scaleX, scaleY, uniformScale);
          }
        }
      }
      if (Array.isArray(list)) {
        for (let i = 0; i < list.length; i++) {
          if (list[i] && !rendered.has(list[i])) {
            renderTextNode(ctx, list[i], scaleX, scaleY, uniformScale);
          }
        }
      }
    } finally {
      ctx.restore();
    }
  }

  function drawAbilityBanner(ctx, banner, sX, sY, uScale) {
    if (!ctx || isVfxInactiveOrExpired(banner)) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const bounds = getVirtualBounds();
    const caster = banner.unit || banner.caster;

    const virtualX = (caster && !banner.hasExplicitPosition && Number.isFinite(caster.x))
      ? caster.x
      : safeNumber(banner.x, safePositive(bounds?.WIDTH, 1000) * 0.5);
    const virtualY = (caster && !banner.hasExplicitPosition && Number.isFinite(caster.y))
      ? (caster.y - getUnitRadius(caster) - 30)
      : safeNumber(banner.y, 100);
    const x = virtualX * scaleX;
    const y = virtualY * scaleY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    const text = String(banner.text || banner.abilityName || 'ABILITY CAST');
    const icon = (caster && (!banner.icon || banner.icon === '⚡')) ? extractUnitIcon(caster) : (banner.icon || '⚡');

    ctx.save();
    try {
      ctx.globalAlpha = Number.isFinite(banner.alpha) ? Math.max(0, Math.min(1, banner.alpha)) : 1.0;
      ctx.font = `bold ${Math.max(1, Math.round(14 * uniformScale))}px "Cinzel", serif`;

      const bannerWidth = ctx.measureText(text).width + 50 * uniformScale;
      const bannerHeight = 28 * uniformScale;

      ctx.fillStyle = 'rgba(18, 10, 6, 0.9)';
      ctx.strokeStyle = '#f3d078';
      ctx.lineWidth = 1.5 * uniformScale;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x - bannerWidth / 2, y - bannerHeight / 2, bannerWidth, bannerHeight, 14 * uniformScale);
      } else {
        ctx.rect(x - bannerWidth / 2, y - bannerHeight / 2, bannerWidth, bannerHeight);
      }
      ctx.fill();
      ctx.stroke();

      drawSafeIcon(ctx, icon, x - bannerWidth / 2 + 16 * uniformScale, y, Math.max(1, Math.round(16 * uniformScale)), '#f3d078');

      ctx.fillStyle = '#f3d078';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + 8 * uniformScale, y);
    } finally {
      ctx.restore();
    }
  }

  /* --- 7-Layer Rendering Pipeline --- */

  function renderLayer1(ctx, simulationData, entities, sX, sY, uScale) {
    if (!ctx || !simulationData) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const entityList = Array.isArray(entities) ? entities : [];

    simulationData.decals?.forEach(decal => drawDecal(ctx, decal, scaleX, scaleY, uniformScale));

    entityList.forEach(unit => {
      if (!unit) return;
      const innerUnit = unwrapUnit(unit);
      if (
        unit.isVisualEffectOnly === true ||
        innerUnit?.isVisualEffectOnly === true ||
        unit.hasShadow === false ||
        innerUnit?.hasShadow === false ||
        (!isUserSide(unit) && (unit.isStealthed || innerUnit?.isStealthed))
      ) {
        return;
      }
      const ux = unit.x * scaleX;
      const uy = unit.y * scaleY;
      if (!Number.isFinite(ux) || !Number.isFinite(uy)) return;

      const radius = safeRadius(getUnitRadius(unit) * uniformScale, 0.1);
      ctx.save();
      try {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(ux, uy + radius * 0.35, safeRadius(radius * 0.85, 0.1), safeRadius(radius * 0.35, 0.1), 0, 0, Math.PI * 2);
        ctx.fill();
      } finally {
        ctx.restore();
      }
    });

    simulationData.projectiles?.forEach(p => {
      if (!p || p.isDead || p.expired) return;
      if (p.profile === 'lobbed' || p.shadowX !== undefined || p.z > 0) {
        const shX = safeNumber(p.shadowX ?? p.x, 0) * scaleX;
        const shY = safeNumber(p.shadowY ?? p.y, 0) * scaleY;
        if (!Number.isFinite(shX) || !Number.isFinite(shY)) return;

        const defaultSRad = Math.max(3, safePositive(p.radius, 5) * 0.8);
        const sRad = safeRadius(safeNumber(p.shadowRadius, defaultSRad) * uniformScale, 0.1);
        ctx.save();
        try {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
          ctx.beginPath();
          ctx.ellipse(shX, shY, safeRadius(sRad * 1.2, 0.1), safeRadius(sRad * 0.6, 0.1), 0, 0, Math.PI * 2);
          ctx.fill();
        } finally {
          ctx.restore();
        }
      }
    });
  }

  function renderLayer2(ctx, simulationData, entities, sX, sY, uScale) {
    if (!ctx || !simulationData) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const entityList = Array.isArray(entities) ? entities : [];

    const waves = collectUniqueItems(simulationData.tacticalWaves, simulationData.waves);
    waves.forEach(wave => drawTacticalWaves(ctx, wave, scaleX, scaleY, uniformScale));

    entityList.forEach(unit => {
      if (!unit) return;
      const hasGroundStatus = unit.statusEffects?.some(s => s?.layerFilter === 'ground');
      if (!unit.auraColor && !unit.isCommandAura && !hasGroundStatus) return;

      const sx = unit.x * scaleX;
      const sy = unit.y * scaleY;
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;

      const vRadius = safePositive(getUnitRadius(unit), 20);
      const radius = safeRadius(vRadius * uniformScale, 0.1);
      const pulseRadius = safeRadius(radius + ((Date.now() / 300) % Math.max(0.1, vRadius * 1.8)) * uniformScale, 0.1);
      const outerRadius = safeRadius(radius * 1.2, 0.1);

      ctx.save();
      try {
        ctx.strokeStyle = unit.auraColor || '#f3d078';
        ctx.lineWidth = 1.5 * uniformScale;
        ctx.setLineDash([6 * uniformScale, 3 * uniformScale]);
        ctx.beginPath();
        ctx.arc(sx, sy, pulseRadius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(sx, sy, outerRadius, 0, Math.PI * 2);
        ctx.stroke();
      } finally {
        ctx.restore();
      }
    });

    const hazards = collectUniqueItems(simulationData.hazards, simulationData.groundHazards);
    hazards.forEach(hazard => drawGroundHazard(ctx, hazard, scaleX, scaleY, uniformScale));

    if (Array.isArray(simulationData.laneWaves)) {
      simulationData.laneWaves.forEach(wave => drawLaneWave(ctx, wave, scaleX, scaleY, uniformScale));
    }
  }

  function renderLayer3(ctx, simulationData, entities, sX, sY, uScale) {
    if (!ctx || !simulationData) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const entityList = Array.isArray(entities) ? entities : getNormalizedEntities(simulationData);
    const drawAttachmentTethersFn = (this && typeof this.drawAttachmentTethers === 'function')
      ? this.drawAttachmentTethers
      : drawAttachmentTethers;

    entityList.forEach(unit => {
      if (!unit || !isEntityLivingForRender(unit)) return;
      if (unit.isMinion) {
        const ownerId = unit.summonerId ?? unit.masterId;
        const master = unit.masterRef || unit.master || (ownerId != null ? entityList.find(e => getUnitId(e) === ownerId) : null);
        if (master) drawMinionTethers(ctx, unit, master, scaleX, scaleY, uniformScale);
      }
      if (unit.isAttached === true) {
        const host = resolveAttachedHost(unit, entityList);
        if (host) {
          drawAttachmentTethersFn(ctx, unit, host, scaleX, scaleY, uniformScale);
        }
      }
    });

    simulationData.telegraphs?.forEach(t => {
      if (!isForegroundTelegraph(t)) {
        drawTelegraph(ctx, t, scaleX, scaleY, uniformScale);
      }
    });
    simulationData.barricades?.forEach(b => drawBarricade(ctx, b, scaleX, scaleY, uniformScale));
  }

  function renderLayer4(ctx, simulationData, entities, sX, sY, uScale) {
    if (!ctx || !simulationData) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const rawEntityList = Array.isArray(entities) ? entities : getNormalizedEntities(simulationData);
    const entityList = rawEntityList.slice().sort(compareUnitsForPainterSort);

    entityList.forEach(entity => {
      if (!entity) return;
      const innerEntity = unwrapUnit(entity);
      const userSide = isUserSide(entity) || isUserSide(innerEntity);
      if (!userSide && (entity.isStealthed || innerEntity?.isStealthed)) return;

      const isVisualEffectOnly = Boolean(
        entity.isVisualEffectOnly === true ||
        innerEntity?.isVisualEffectOnly === true
      );

      const radius = safeRadius(getUnitRadius(entity) * uniformScale, 0.1);
      const sx = entity.x * scaleX;
      const jitterDuration = safePositive(entity.jitterDuration, 0.15);
      const jitterOffset = (typeof entity.jitterTimer === 'number' && entity.jitterTimer > 0)
        ? -Math.sin(Math.max(0, Math.min(1, 1 - entity.jitterTimer / jitterDuration)) * Math.PI) * (10 * uniformScale)
        : 0;
      const sy = entity.y * scaleY + jitterOffset;
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;

      ctx.save();
      try {
        if (entity.isStealthed) {
          ctx.globalAlpha = 0.15 + 0.45 * (0.5 + 0.5 * Math.sin(Date.now() / 150));
        }

        ctx.translate(sx, sy);

        if (entity.isCasting) {
          const cast = entity.currentCast || entity.castState || {};
          const abilityId = cast.abilityId ?? entity.currentCast?.abilityId ?? entity.castState?.abilityId;
          const abilityObj = abilityId
            ? (entity.ability?.[abilityId] || entity.abilities?.[abilityId] || innerEntity?.ability?.[abilityId] || innerEntity?.abilities?.[abilityId])
            : null;
          const castAnimation =
            entity.currentCast?.castAnimation ||
            entity.castState?.castAnimation ||
            entity.castAnimation ||
            abilityObj?.castAnimation ||
            innerEntity?.currentCast?.castAnimation ||
            innerEntity?.castState?.castAnimation ||
            innerEntity?.castAnimation;

          if (castAnimation === 'full_rotation') {
            const timer = safeNumber(
              entity.currentCast?.timer ?? entity.castState?.timer ?? entity.castTimer ?? innerEntity?.currentCast?.timer ?? innerEntity?.castState?.timer ?? innerEntity?.castTimer,
              0
            );
            const total = safePositive(
              entity.currentCast?.duration ?? entity.currentCast?.maxDuration ?? entity.castState?.duration ?? entity.castState?.maxDuration ?? entity.castDuration ?? innerEntity?.currentCast?.duration ?? innerEntity?.currentCast?.maxDuration ?? innerEntity?.castState?.duration ?? innerEntity?.castDuration,
              1.0
            );
            ctx.rotate(Math.max(0, Math.min(1, 1 - timer / total)) * Math.PI * 2);
          } else if (castAnimation === 'half_left_right_rotation') {
            const timer = safeNumber(
              entity.currentCast?.timer ?? entity.castState?.timer ?? entity.castTimer ?? innerEntity?.currentCast?.timer ?? innerEntity?.castState?.timer ?? innerEntity?.castTimer,
              0
            );
            const total = safePositive(
              entity.currentCast?.duration ?? entity.currentCast?.maxDuration ?? entity.castState?.duration ?? entity.castState?.maxDuration ?? entity.castDuration ?? innerEntity?.currentCast?.duration ?? innerEntity?.currentCast?.maxDuration ?? innerEntity?.castState?.duration ?? innerEntity?.castDuration,
              1.0
            );
            const progress = Math.max(0, Math.min(1, 1 - timer / total));
            const rotationOffset = -Math.sin(progress * Math.PI * 2) * (Math.PI / 2);
            ctx.rotate(rotationOffset);
          }
        }

        // Medallion fill, gold border & inner rim
        ctx.fillStyle = userSide ? '#0F2C59' : '#7A0C0C';
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#D4AF37';
        ctx.lineWidth = 4 * uniformScale;
        ctx.stroke();

        ctx.strokeStyle = '#FFD700';
        ctx.lineWidth = 1.5 * uniformScale;
        ctx.beginPath();
        ctx.arc(0, 0, safeRadius(radius - 2 * uniformScale, 0.1), 0, Math.PI * 2);
        ctx.stroke();

        if (entity.isAttached === true) {
          const haloPulse = 1 + 0.06 * Math.sin(Date.now() / 220);
          const haloRadius = safeRadius((radius + 4 * uniformScale) * haloPulse, 0.1);
          ctx.save();
          try {
            ctx.strokeStyle = 'rgba(253, 224, 71, 0.75)';
            ctx.lineWidth = 2.5 * uniformScale;
            if ('shadowColor' in ctx) {
              ctx.shadowColor = 'rgba(253, 224, 71, 0.65)';
              ctx.shadowBlur = 8 * uniformScale;
            }
            ctx.beginPath();
            ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
            ctx.stroke();
          } finally {
            ctx.restore();
          }
        }

        drawSafeIcon(ctx, extractUnitIcon(entity), 0, 0, radius * 1.2, '#FFFFFF');
        if (typeof entity.drawCustom === 'function') {
          ctx.save();
          try {
            entity.drawCustom(ctx, entity, scaleX, scaleY, uniformScale);
          } finally {
            ctx.restore();
          }
        }
      } finally {
        ctx.restore();
      }

      if (!isVisualEffectOnly) {
        if (typeof entity.damageFlashTimer === 'number' && entity.damageFlashTimer > 0) {
          ctx.save();
          try {
            ctx.globalAlpha = Math.min(1, entity.damageFlashTimer / 0.15);
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(sx, sy, radius, 0, Math.PI * 2);
            ctx.fill();
          } finally {
            ctx.restore();
          }
        }

        drawHasteAura(ctx, entity, scaleX, scaleY, uniformScale);
        drawShieldDome(ctx, entity, scaleX, scaleY, uniformScale);
        drawIceBlock(ctx, entity, scaleX, scaleY, uniformScale);
        drawStunStars(ctx, entity, scaleX, scaleY, uniformScale);
      }
    });

    simulationData.beams?.forEach(beam => drawBeam(ctx, beam, scaleX, scaleY, uniformScale));
  }

  function renderLayer5(ctx, simulationData, entities, sX, sY, uScale) {
    if (!ctx || !simulationData) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);

    simulationData.projectiles?.forEach(p => drawProjectile(ctx, p, scaleX, scaleY, uniformScale));
    simulationData.shockwaves?.forEach(sw => drawShockwave(ctx, sw, scaleX, scaleY, uniformScale));

    if (simulationData.particles) {
      drawParticles(ctx, simulationData.particles, scaleX, scaleY, uniformScale);
    }
  }

  function renderLayer6(ctx, simulationData, entities, sX, sY, uScale) {
    if (!ctx || !simulationData) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    const entityList = Array.isArray(entities) ? entities : getNormalizedEntities(simulationData);
    const drawWeatherFn = (this && typeof this.drawWeather === 'function')
      ? this.drawWeather
      : drawWeather;
    const drawTelegraphFn = (this && typeof this.drawTelegraph === 'function')
      ? this.drawTelegraph
      : drawTelegraph;
    const drawHealthBarFn = (this && typeof this.drawHealthBar === 'function')
      ? this.drawHealthBar
      : drawHealthBar;
    const drawDamageBarFn = (this && typeof this.drawDamageBar === 'function')
      ? this.drawDamageBar
      : drawDamageBar;
    const drawStatusIndicatorsFn = (this && typeof this.drawStatusIndicators === 'function')
      ? this.drawStatusIndicators
      : drawStatusIndicators;

    if (Array.isArray(simulationData.weathers)) {
      simulationData.weathers.forEach(weather => {
        drawWeatherFn(ctx, weather, scaleX, scaleY, uniformScale);
      });
    }

    simulationData.telegraphs?.forEach(telegraph => {
      if (!isForegroundTelegraph(telegraph) || isVfxInactiveOrExpired(telegraph)) return;
      if (isTelegraphBoundToStealthedEnemy(telegraph, entityList)) return;
      drawTelegraphFn(ctx, telegraph, scaleX, scaleY, uniformScale);
    });

    entityList.forEach(unit => {
      if (!unit || unit.isDead) return;
      const innerUnit = unwrapUnit(unit);
      if (innerUnit?.isDead) return;
      if (
        unit.isVisualEffectOnly === true ||
        innerUnit?.isVisualEffectOnly === true ||
        unit.showHealthBar === false ||
        innerUnit?.showHealthBar === false
      ) {
        return;
      }
      const userSide = isUserSide(unit) || isUserSide(innerUnit);
      const isStealthed = Boolean(
        unit.isStealthed ||
        unit.stealth ||
        innerUnit?.isStealthed ||
        innerUnit?.stealth
      );
      if (!userSide && isStealthed) return;

      drawHealthBarFn(ctx, unit, scaleX, scaleY, uniformScale);
      drawDamageBarFn(ctx, unit, scaleX, scaleY, uniformScale);
      drawStatusIndicatorsFn(ctx, unit, scaleX, scaleY, uniformScale);
    });
  }

  function renderLayer7(ctx, simulationData, entities, sX, sY, uScale) {
    if (!ctx || !simulationData) return;
    const { scaleX, scaleY, uniformScale } = resolveScale(sX, sY, uScale);
    drawFloatingTexts(ctx, simulationData, scaleX, scaleY, uniformScale);

    const banners = collectUniqueItems(simulationData.abilityBanners, simulationData.banners);
    banners.forEach(b => drawAbilityBanner(ctx, b, scaleX, scaleY, uniformScale));
  }

  /* --- Master Entry Point --- */

  function renderAllLayers(arg1, arg2) {
    const hasExplicitCtx = arg1 && arg2 && typeof arg2 === 'object' && !Array.isArray(arg2);
    const simulationData = hasExplicitCtx ? arg2 : arg1;
    if (!simulationData || typeof simulationData !== 'object') return;

    const rawCtx = hasExplicitCtx ? arg1 : (simulationData.ctx || simulationData.canvas);
    const ctx = resolveCanvasContext(rawCtx);
    if (!ctx) return;

    const entities = getNormalizedEntities(simulationData);
    const { effectiveDpr, renderWidth, renderHeight, clearWidth, clearHeight } = resolveViewportForContext(ctx);
    const bounds = getVirtualBounds();
    const boundsWidth = safePositive(bounds?.WIDTH, 1000);
    const boundsHeight = safePositive(bounds?.HEIGHT, 1250);
    const scaleX = renderWidth / boundsWidth;
    const scaleY = renderHeight / boundsHeight;
    const uniformScale = Math.min(scaleX, scaleY);

    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, clearWidth, clearHeight);
      ctx.scale(effectiveDpr, effectiveDpr);

      if (typeof ctx.beginPath === 'function' && typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
        ctx.beginPath();
        ctx.rect(0, 0, renderWidth, renderHeight);
        ctx.clip();
      }

      renderLayer1(ctx, simulationData, entities, scaleX, scaleY, uniformScale);
      renderLayer2(ctx, simulationData, entities, scaleX, scaleY, uniformScale);
      renderLayer3(ctx, simulationData, entities, scaleX, scaleY, uniformScale);
      renderLayer4(ctx, simulationData, entities, scaleX, scaleY, uniformScale);
      renderLayer5(ctx, simulationData, entities, scaleX, scaleY, uniformScale);
      renderLayer6(ctx, simulationData, entities, scaleX, scaleY, uniformScale);
      renderLayer7(ctx, simulationData, entities, scaleX, scaleY, uniformScale);
    } finally {
      ctx.restore();
    }
  }

  return {
    init() {},
    setViewportMetrics,
    clearCanvas,
    renderAllLayers,
    getNormalizedEntities,
    drawDecal,
    drawTacticalWaves,
    drawLaneWave,
    drawGroundHazard,
    drawWeather,
    drawMinionTethers,
    drawAttachmentTethers,
    drawTelegraph,
    drawBarricade,
    extractUnitIcon,
    drawSafeIcon,
    drawHasteAura,
    drawShieldDome,
    drawIceBlock,
    drawStunStars,
    drawBeam,
    drawProjectile,
    drawShockwave,
    drawParticles,
    drawHealthBar,
    drawDamageBar,
    drawStatusIndicators,
    drawFloatingTexts,
    drawAbilityBanner,
    renderLayer1,
    renderLayer2,
    renderLayer3,
    renderLayer4,
    renderLayer5,
    renderLayer6,
    renderLayer7
  };
}));