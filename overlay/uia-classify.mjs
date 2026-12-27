import { DEFAULT_UIA_RULES } from './uia-rules.mjs';

export function physToWindowCss(rect, win, scale = 1) {
  const s = typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;
  const wx = Number(win?.x) || 0;
  const wy = Number(win?.y) || 0;
  const [l = 0, t = 0, w = 0, h = 0] = Array.isArray(rect) ? rect : [0, 0, 0, 0];
  return {
    x: (l - wx) / s,
    y: (t - wy) / s,
    width: w / s,
    height: h / s,
  };
}

function inZone(rect, winW, winH, zone) {
  if (!zone) return true;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  if (zone === 'top') return cy <= winH * 0.35;
  if (zone === 'bottom') return cy >= winH * 0.45;
  if (zone === 'left') return cx <= winW * 0.55;
  if (zone === 'right') return cx >= winW * 0.45;
  return true;
}

function isVisibleInWindow(rect, winW, winH) {
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (rect.x + rect.width <= 0 || rect.x >= winW) return false;
  if (rect.y + rect.height <= 0 || rect.y >= winH) return false;
  return true;
}

function compileRules(rules) {
  return (Array.isArray(rules) ? rules : []).map((r) => ({
    region: r.region,
    roles: String(r.role || '').split('|').filter(Boolean),
    nameRe: r.nameRe ? new RegExp(r.nameRe, 'i') : null,
    aidRe: r.aidRe ? new RegExp(r.aidRe, 'i') : null,
    clsRe: r.clsRe ? new RegExp(r.clsRe, 'i') : null,
    zone: r.zone || null,
    maxWidthFrac: typeof r.maxWidthFrac === 'number' ? r.maxWidthFrac : null,
  }));
}

const COMPILED_DEFAULT_RULES = compileRules(DEFAULT_UIA_RULES);

export function classifyUia(els, win, rules = DEFAULT_UIA_RULES, scale = 1, opts = {}) {
  const s = typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;
  const winW = Math.max(1, (Number(win?.width) || 1280) / s);
  const winH = Math.max(1, (Number(win?.height) || 800) / s);
  const targetKind = opts?.targetKind === 'app' ? 'app' : 'ide';
  const compiled = rules === DEFAULT_UIA_RULES ? COMPILED_DEFAULT_RULES : compileRules(rules);

  const out = {
    chatInput: undefined,
    sidePane: undefined,
    sidebar: undefined,
    editorPane: undefined,
    terminal: undefined,
    editorTabs: [],
    approval: false,
    runningControl: false,
  };

  if (!Array.isArray(els)) return out;

  // First pass: locate container bounds (tabs-container / editor part / sidePane) to clip occluded tabs
  // and scope approval buttons away from editor CodeLens / toolbar buttons.
  let tabsClip = null;
  let editorClip = null;
  const rawTabs = [];
  const approvalCandidates = [];
  const runningCandidates = [];

  for (const el of els) {
    if (!el || typeof el !== 'object') continue;
    const rect = physToWindowCss(el.rect, win, s);
    if (!isVisibleInWindow(rect, winW, winH)) continue;

    if (el.role === 'Tab' && String(el.cls || '').includes('tabs-container')) {
      tabsClip = rect;
    } else if (el.aid === 'workbench.parts.editor') {
      editorClip = rect;
    }

    for (const rule of compiled) {
      if (rule.roles.length && !rule.roles.includes(el.role)) continue;
      if (rule.nameRe && !rule.nameRe.test(String(el.name || ''))) continue;
      if (rule.aidRe && !rule.aidRe.test(String(el.aid || ''))) continue;
      if (rule.clsRe && !rule.clsRe.test(String(el.cls || ''))) continue;
      if (!inZone(rect, winW, winH, rule.zone)) continue;
      if (rule.maxWidthFrac !== null && rect.width > winW * rule.maxWidthFrac) continue;

      if (rule.region === 'chatInput') {
        if (!out.chatInput || rect.width > out.chatInput.width) {
          out.chatInput = rect;
        }
      } else if (rule.region === 'sidePane') {
        if (!out.sidePane || rect.height > out.sidePane.height) {
          out.sidePane = rect;
        }
      } else if (rule.region === 'sidebar') {
        if (!out.sidebar || rect.height > out.sidebar.height) {
          out.sidebar = rect;
        }
      } else if (rule.region === 'editorPane') {
        if (!out.editorPane || rect.width * rect.height > out.editorPane.width * out.editorPane.height) {
          out.editorPane = rect;
        }
      } else if (rule.region === 'terminal') {
        if (!out.terminal || rect.width * rect.height > out.terminal.width * out.terminal.height) {
          out.terminal = rect;
        }
      } else if (rule.region === 'editorTab') {
        const label = String(el.name || '').trim();
        if (label) {
          rawTabs.push({ label, rect });
        }
      } else if (rule.region === 'approvalButton') {
        approvalCandidates.push(rect);
      } else if (rule.region === 'runningControl') {
        runningCandidates.push(rect);
      }
      break;
    }
  }

  // Clip scrolled/occluded editorTabs against tabs-container, editor part, and sidePane boundary (left or right docked).
  let tabMinX = tabsClip ? tabsClip.x - 4 : editorClip ? editorClip.x - 4 : 0;
  let tabMaxX = tabsClip ? tabsClip.x + tabsClip.width + 4 : editorClip ? editorClip.x + editorClip.width + 4 : winW;
  if (out.sidePane) {
    const spCenterX = out.sidePane.x + out.sidePane.width / 2;
    if (spCenterX < winW * 0.45) {
      tabMinX = Math.max(tabMinX, out.sidePane.x + out.sidePane.width);
    } else {
      tabMaxX = Math.min(tabMaxX, out.sidePane.x);
    }
  }
  for (const tab of rawTabs) {
    const left = Math.max(tab.rect.x, tabMinX);
    const right = Math.min(tab.rect.x + tab.rect.width, tabMaxX);
    const visWidth = right - left;
    if (visWidth >= 40) {
      out.editorTabs.push({
        label: tab.label,
        rect: { x: left, y: tab.rect.y, width: visWidth, height: tab.rect.height },
      });
    }
  }

  const inAgentRegion = (r) => {
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    if (out.sidePane) {
      const sp = out.sidePane;
      return cx >= sp.x && cx <= sp.x + sp.width && cy >= sp.y && cy <= sp.y + sp.height;
    }
    if (targetKind === 'app') {
      return cx >= winW * 0.15 && cx <= winW * 0.95 && cy >= winH * 0.15 && cy <= winH * 0.95;
    }
    return cx >= winW * 0.45;
  };

  // Scope approval and Stop/Cancel controls to sidePane in IDE (avoiding CodeLens / debug toolbar buttons);
  // in Antigravity App the conversation fills the main canvas without a VS Code sidePane.
  for (const r of approvalCandidates) {
    if (inAgentRegion(r)) {
      out.approval = true;
      break;
    }
  }
  for (const r of runningCandidates) {
    if (inAgentRegion(r)) {
      out.runningControl = true;
      break;
    }
  }

  return out;
}

export function createLayoutMemory() {
  const misses = { chatInput: 0, sidePane: 0, sidebar: 0, editorPane: 0, terminal: 0 };
  const held = { chatInput: undefined, sidePane: undefined, sidebar: undefined, editorPane: undefined, terminal: undefined };
  const tabState = new Map();

  return function remember(next) {
    const src = next && typeof next === 'object' ? next : { editorTabs: [], approval: false };

    for (const key of ['chatInput', 'sidePane', 'sidebar', 'editorPane', 'terminal']) {
      if (src[key]) {
        held[key] = src[key];
        misses[key] = 0;
      } else if (held[key]) {
        misses[key]++;
        if (misses[key] >= 2) {
          held[key] = undefined;
          misses[key] = 0;
        }
      }
    }

    const seenKeys = new Set();
    const incomingTabs = Array.isArray(src.editorTabs) ? src.editorTabs : [];
    for (const tab of incomingTabs) {
      if (!tab || !tab.label || !tab.rect) continue;
      // Quantize x so duplicate filenames (e.g. multiple progress.md tabs) don't overwrite each other.
      const key = `${tab.label}@${Math.round(tab.rect.x / 24)}`;
      seenKeys.add(key);
      tabState.set(key, { label: tab.label, rect: tab.rect, misses: 0 });
    }
    for (const [key, entry] of tabState.entries()) {
      if (seenKeys.has(key)) continue;
      entry.misses++;
      if (entry.misses >= 2) {
        tabState.delete(key);
      }
    }

    return {
      chatInput: held.chatInput,
      sidePane: held.sidePane,
      sidebar: held.sidebar,
      editorPane: held.editorPane,
      terminal: held.terminal,
      editorTabs: [...tabState.values()].map((e) => ({ label: e.label, rect: e.rect })),
      approval: Boolean(src.approval),
      runningControl: Boolean(src.runningControl),
    };
  };
}
