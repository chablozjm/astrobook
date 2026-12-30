import { useEffect, useMemo, useRef, useState } from 'react';
import inputsConfig from './data/inputs.json';
import revealsConfig from './data/reveals.json';
import languagesConfig from './data/languages.json';
import './App.css';

const DEFAULT_VARIANT = import.meta.env.VITE_APP_VARIANT || 'cards-en';
const STORAGE_KEY = 'notes_pwa_settings_v1';
const CUSTOM_TEMPLATES_KEY = 'notes_pwa_custom_templates_v1';
const HEADER_HEIGHT = 64;
const ROW_HEIGHT = 76; // Matches CSS --row-height
const SCROLL_COMMIT_THRESHOLD = 8; // px scrolled before locking in a variable

const AVAILABLE_LANGUAGES = Object.keys(languagesConfig);
const CUSTOM_SIZES = [3, 6, 10, 12, 100];
const BINARY_SIZES = [2, 4, 8, 16, 32, 64];
const BINARY_KEY_MAP = {
  'b2': { size: 2, bits: 1, inputId: 'binary-2' },
  'b4': { size: 4, bits: 2, inputId: 'binary-4' },
  'b8': { size: 8, bits: 3, inputId: 'binary-8' },
  'b16': { size: 16, bits: 4, inputId: 'binary-16' },
  'b32': { size: 32, bits: 5, inputId: 'binary-32' },
  'b64': { size: 64, bits: 6, inputId: 'binary-64' },
};

const SIZE_TO_INPUT_ID = {
  3: 'keypad-1x3',
  6: 'keypad-2x3',
  10: 'keypad-1digit',
  12: 'keypad-4x3',
  100: 'keypad-2digit',
  'b2': 'binary-2',
  'b4': 'binary-4',
  'b8': 'binary-8',
  'b16': 'binary-16',
  'b32': 'binary-32',
  'b64': 'binary-64',
};

const INPUT_ID_TO_SIZE = Object.fromEntries(
  Object.entries(SIZE_TO_INPUT_ID).map(([sz, inpId]) => [inpId, sz.startsWith('b') ? sz : Number(sz)])
);

function padOrClampLines(text, cap) {
  const lines = text.split('\n').slice(0, cap);
  while (lines.length < cap) {
    lines.push('');
  }
  return lines.join('\n');
}

function isBinarySize(size) {
  return typeof size === 'string' && Object.prototype.hasOwnProperty.call(BINARY_KEY_MAP, size);
}

function getSizeCapacity(size) {
  return isBinarySize(size) ? BINARY_KEY_MAP[size].size : Number(size);
}

// Deterministic seeded Fisher-Yates shuffle (single mechanism for all forces: cards, built-in lists, custom lists)
function getSeedFromString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicShuffle(arr, seedKey) {
  const result = arr.slice();
  let state = getSeedFromString(seedKey || 'default') || 1;
  for (let i = result.length - 1; i > 0; i--) {
    // Mulberry32 PRNG step
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const rand = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const j = Math.floor(rand * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function getBuiltInTemplatesForLang(langCode) {
  const suffix = `-${langCode}`;
  return Object.entries(revealsConfig)
    .filter(([key, cfg]) => cfg.lang === langCode && key.endsWith(suffix))
    .map(([key, cfg]) => ({
      key: key.slice(0, -suffix.length),
      fullKey: key,
      name: cfg.templateName || cfg.noteTitle || key,
      cfg,
    }));
}

function parseVariant(variant) {
  if (typeof variant === 'string' && variant.includes('-')) {
    const idx = variant.lastIndexOf('-');
    const template = variant.slice(0, idx);
    const lang = variant.slice(idx + 1);
    if (languagesConfig[lang] && revealsConfig[variant]) {
      return { template, lang, forceCard: 'S|A', forceItemIdx: 0, showHelperLabels: true };
    }
  }
  return { template: 'cards', lang: 'en', forceCard: 'S|A', forceItemIdx: 0, showHelperLabels: true };
}

function loadInitialSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && languagesConfig[parsed.lang] && typeof parsed.template === 'string') {
        return {
          template: parsed.template,
          lang: parsed.lang,
          forceCard: typeof parsed.forceCard === 'string' ? parsed.forceCard : 'S|A',
          forceItemIdx: Number.isInteger(parsed.forceItemIdx) ? parsed.forceItemIdx : 0,
          showHelperLabels: typeof parsed.showHelperLabels === 'boolean' ? parsed.showHelperLabels : true,
        };
      }
    }
  } catch {
    // Ignore storage read errors and fall back to default
  }
  return parseVariant(DEFAULT_VARIANT);
}

function loadCustomTemplates() {
  try {
    const raw = localStorage.getItem(CUSTOM_TEMPLATES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

function saveCustomTemplates(list) {
  try {
    localStorage.setItem(CUSTOM_TEMPLATES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage write errors
  }
}

// Highest 1-based index of a non-empty line
function getHighestNonEmptyIndex(text) {
  const lines = text.split('\n');
  let maxIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().length > 0) {
      maxIdx = i + 1;
    }
  }
  return maxIdx;
}

// Build gutter labels for a given template size (binary 0000.., strictly capped at max size)
function getGutterLabels(size, textLineCount) {
  if (isBinarySize(size)) {
    const { size: cap, bits } = BINARY_KEY_MAP[size];
    const labels = [];
    for (let i = 0; i < cap; i++) {
      labels.push(i.toString(2).padStart(bits, '0'));
    }
    return labels;
  }

  const numSize = Number(size);
  const count = Math.max(numSize, textLineCount);
  const labels = [];
  for (let i = 1; i <= count; i++) {
    if (numSize === 10 && i === 10) {
      labels.push('0');
    } else if (numSize === 100 && i === 100) {
      labels.push('00');
    } else {
      labels.push(String(i));
    }
  }
  return labels;
}

// Deterministic decoy code so labels stay identical across re-renders
function getDecoyCode(year, monthIdx) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
  let seed = year * 37 + monthIdx * 101 + 17;
  let code = '#';
  for (let i = 0; i < 5; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    code += chars[seed % chars.length];
  }
  return code;
}

function generateMonthlyNotes(count, inputConfig, lang, langCode, showHelperLabels = true) {
  const now = new Date();
  const notes = [];
  const inputRows = inputConfig.rows || [];

  for (let i = 0; i < count; i++) {
    const monthsAgo = count - 1 - i;
    const d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
    const year = d.getFullYear();
    const monthIdx = d.getMonth();
    const isCurrentMonth = monthsAgo === 0;

    const rowDef = i < inputRows.length ? inputRows[i] : null;
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const dateLabel = isCurrentMonth
      ? lang.thisMonth
      : `${lang.shortMonths[monthIdx]} ${lastDay}`;

    const rowLabel = (showHelperLabels && rowDef) ? (rowDef.labels?.[langCode] ?? rowDef.label) : null;
    let preview;
    if (rowLabel) {
      preview = rowLabel;
    } else if (showHelperLabels && inputConfig.useDecoyCodes) {
      preview = getDecoyCode(year, monthIdx);
    } else {
      preview = isCurrentMonth ? lang.schedule : lang.defaultLog;
    }

    const prevRowDef = i > 0 && i - 1 < inputRows.length ? inputRows[i - 1] : null;
    const isNewVar = !inputConfig.markOnlyEnd && Boolean(rowDef && prevRowDef && rowDef.var !== prevRowDef.var);
    const isFirstGeneric = i === inputRows.length && inputRows.length > 0;

    notes.push({
      id: `${year}-${monthIdx + 1}-${i}`,
      title: `${lang.months[monthIdx]} ${year}`,
      date: dateLabel,
      preview,
      mark: isNewVar || isFirstGeneric,
    });
  }

  return notes;
}

function getNumericInput(recordedVars, size) {
  if (size === 100) {
    const tens = Number(recordedVars[0] ?? 0);
    const units = Number(recordedVars[1] ?? 0);
    const num = tens * 10 + units;
    return num === 0 ? 100 : num;
  }
  if (size === 10) {
    const val = Number(recordedVars[0] ?? 0);
    return val === 0 ? 10 : val;
  }
  return Number(recordedVars[0] ?? 0);
}

function resolveListForce(items, pos, forceItemIdx, seedKey) {
  if (!Array.isArray(items) || pos < 1 || pos > items.length) return null;
  const nonEmptyItems = items.map((s) => String(s).trim()).filter((s) => s.length > 0);
  if (nonEmptyItems.length === 0) return null;

  const safeIdx = Math.min(nonEmptyItems.length - 1, Math.max(0, forceItemIdx));
  const forceValue = nonEmptyItems[safeIdx];
  const rest = nonEmptyItems.filter((_, idx) => idx !== safeIdx);
  const shuffledRest = deterministicShuffle(rest, seedKey);
  const insertIdx = Math.min(shuffledRest.length, pos - 1);
  shuffledRest.splice(insertIdx, 0, forceValue);

  return shuffledRest.map((val, idx) => `${idx + 1}. ${val}`).join('\n');
}

function resolveRevealText(revealConfig, recordedVars, requiredVars, langCode, forceCard, customTemplate, forceItemIdx) {
  // 0. Custom template resolver (binary prediction, standard prediction, or force)
  if (customTemplate) {
    if (isBinarySize(customTemplate.size)) {
      const { size: cap, bits } = BINARY_KEY_MAP[customTemplate.size];
      let idx = 0;
      for (let b = 0; b < bits; b++) {
        const bit = Number(recordedVars[b] ?? 0);
        idx = (idx << 1) | (bit ? 1 : 0);
      }
      if (idx < 0 || idx >= cap) return null;
      const items = customTemplate.items || [];
      const targetRaw = items[idx];
      if (!targetRaw || targetRaw.trim().length === 0) return null;
      return targetRaw.trim();
    }

    const pos = getNumericInput(recordedVars, customTemplate.size);
    if (pos < 1 || pos > customTemplate.size) return null;

    const items = customTemplate.items || [];
    const targetRaw = items[pos - 1];
    // Guard: empty line or out of range blocks opening
    if (!targetRaw || targetRaw.trim().length === 0) return null;

    if (!customTemplate.isForce) {
      return targetRaw.trim();
    }

    return resolveListForce(items, pos, forceItemIdx, `custom:${customTemplate.id}`);
  }

  // 1. Generic built-in listForce resolver driven purely by reveals.json
  if (revealConfig.resolver === 'listForce') {
    const size = Array.isArray(revealConfig.items) ? revealConfig.items.length : 100;
    const inputSize = revealConfig.inputId === 'keypad-2digit' ? 100 : (size <= 10 ? 10 : size);
    const pos = getNumericInput(recordedVars, inputSize);
    return resolveListForce(revealConfig.items, pos, forceItemIdx, revealConfig.templateName || revealConfig.noteTitle || 'list');
  }

  // 2. Dynamic 1-100 number resolver (00 -> 100)
  if (revealConfig.resolver === 'number1to100') {
    const num = getNumericInput(recordedVars, 100);
    return String(num);
  }

  // 3. Dynamic DFB-style randomized deck force (uses the same resolveListForce mechanism)
  if (revealConfig.resolver === 'deckForce') {
    const pos = getNumericInput(recordedVars, 100);
    if (pos < 1 || pos > 52) return null;

    const cardsMap = revealsConfig[`cards-${langCode}`]?.map || revealsConfig['cards-en'].map;
    const cardKeys = Object.keys(cardsMap);
    const targetKey = cardsMap[forceCard] ? forceCard : 'S|A';
    const cardIdx = Math.max(0, cardKeys.indexOf(targetKey));
    const cardNames = cardKeys.map((k) => cardsMap[k]);

    return resolveListForce(cardNames, pos, cardIdx, `deck-${langCode}`);
  }

  // 4. Standard explicit map lookup (cards, zodiac, zodiac-binary, esp, or any new JSON map prediction)
  const orderedValues = requiredVars.map((v) => recordedVars[v]);
  const mapKey = orderedValues.join('|');
  if (revealConfig.map) {
    return Object.prototype.hasOwnProperty.call(revealConfig.map, mapKey)
      ? revealConfig.map[mapKey]
      : null;
  }

  return orderedValues.join(' ');
}

function splitCueLabel(label, zones) {
  if (!label || !Array.isArray(zones) || zones.length === 0) {
    return { prefix: label || '', highlight: '' };
  }
  const suffix = zones.length === 1
    ? String(zones[0])
    : (zones.length === 2 ? `${zones[0]}${zones[1]}` : `${zones[0]}${zones[zones.length - 1]}`);
  if (label.endsWith(suffix)) {
    return {
      prefix: label.slice(0, label.length - suffix.length),
      highlight: suffix,
    };
  }
  return { prefix: label, highlight: '' };
}

const SUIT_SYMBOLS = {
  S: { char: '♠', red: false },
  H: { char: '♥', red: true },
  C: { char: '♣', red: false },
  D: { char: '♦', red: true },
};

function InputDiagram({ inputId, inputConfig, lang, langCode, showHelperLabels }) {
  const rows = inputConfig?.rows || [];
  if (rows.length === 0) return null;

  const hint = lang.diagramHints?.[inputId] || '';
  const hasAnyLabel = showHelperLabels && rows.some((r) => Boolean(r.labels?.[langCode] ?? r.label));
  const isCards = inputId === 'cards-2plus5';

  return (
    <div className="input-diagram-wrap">
      {hint && <div className="input-diagram-hint">{hint}</div>}
      <div className="input-diagram-grid">
        {rows.map((row, idx) => {
          const prevRow = idx > 0 ? rows[idx - 1] : null;
          const isVarBoundary = Boolean(prevRow && row.var !== prevRow.var);
          const isNewVar = !inputConfig.markOnlyEnd && isVarBoundary;
          const rowLabel = showHelperLabels ? (row.labels?.[langCode] ?? row.label ?? '') : '';

          return (
            <div key={idx} className="input-diagram-row-wrap">
              <div
                className={`input-diagram-row${idx === 0 ? ' first' : ''}${isVarBoundary ? ' var-boundary' : ''}`}
              >
                {(row.zones || []).map((z, zIdx) => {
                  const suit = isCards ? SUIT_SYMBOLS[z] : null;
                  return (
                    <div
                      key={zIdx}
                      className={`input-diagram-cell${zIdx > 0 ? ' with-divider' : ''}${suit?.red ? ' red-suit' : ''}`}
                    >
                      {suit ? suit.char : z}
                    </div>
                  );
                })}
              </div>
              <div className={`input-diagram-gutter${hasAnyLabel ? ' wide' : ''}`}>
                <span className="input-diagram-star" aria-hidden="true">{isNewVar ? '★' : ''}</span>
                {hasAnyLabel && (() => {
                  const { prefix, highlight } = splitCueLabel(rowLabel, row.zones);
                  return (
                    <span className="input-diagram-code">
                      {prefix}
                      {highlight && <span className="input-diagram-code-cue">{highlight}</span>}
                    </span>
                  );
                })()}
              </div>
            </div>
          );
        })}

        {/* First filler note row with thick top border and final star */}
        <div className="input-diagram-row-wrap">
          <div className="input-diagram-row filler-row var-boundary last">
            <div className="input-diagram-cell filler-cell">
              {lang.firstFillerNote || 'First filler note'}
            </div>
          </div>
          <div className={`input-diagram-gutter${hasAnyLabel ? ' wide' : ''}`}>
            <span className="input-diagram-star" aria-hidden="true">★</span>
            {hasAnyLabel && <span className="input-diagram-code" />}
          </div>
        </div>
      </div>
    </div>
  );
}

function InstructionsView({ lang, langCode, onBack }) {
  const cardsInput = inputsConfig['cards-2plus5'];
  const keypad100Input = inputsConfig['keypad-2digit'];
  const keypad12Input = inputsConfig['keypad-4x3'];
  const binary16Input = inputsConfig['binary-16'];

  return (
    <>
      <header className="app-header">
        <button className="header-back" type="button" onClick={onBack}>
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
          <span>{lang.settingsTitle}</span>
        </button>
        <span className="header-page-label">{lang.guideTitle || 'Instructions'}</span>
      </header>

      <main className="guide-page">
        <details className="guide-accordion" open>
          <summary className="guide-summary">
            <span>Basics &amp; Use Cases</span>
          </summary>
          <div className="guide-body">
            <p className="guide-p">
              This app looks like a regular notes app, opening on a list of monthly notes, and can be used for both <strong>predictions</strong> and <strong>forces</strong>. Covert inputs are entered naturally while scrolling down to the highlighted yellow note at the bottom.
            </p>
            <p className="guide-p">
              Once a template is selected in <strong>Settings</strong>, no setup or performance mode is needed before using it. When you are ready to perform, unlock your phone, point to the app icon on your home screen, tell the spectator that you have a note inside your notes app, ask them for their choice, and then open the app and scroll down.
            </p>
            <ul className="guide-list">
              <li>
                <strong>Emergency out:</strong> Use the app to save yourself if another trick goes wrong—with zero setup. For example, leave it set to card prediction: if a routine goes off track, pivot to having the spectator name any card, then open the app, scroll down, and show that your note already predicted that exact card. It serves the same role as an Invisible Deck. While a digital out may not always carry the same weight as a physical gimmick because of suspicion around technology, you always have your phone with you—unlike an Invisible Deck. You can also choose from other built-in predictions or build your own.
              </li>
              <li>
                <strong>Turn mind reading into a prediction:</strong> Many routines (using impression pads or other peek methods) let a spectator make a free choice while you read their mind. With this app, you can turn that reveal into a prediction: tell them you have a note on your phone predicting their choice, let them decide, secretly read their mind, then open the app and scroll down to reveal the match. Even on a phone, it hits hard because spectators are left wondering <em>&ldquo;How could you possibly have known that?&rdquo;</em>
              </li>
              <li>
                <strong>Binary decoding:</strong> Binary-based routines give you a string of zeroes and ones that you normally have to sum, check against a crib, and translate into the spectator&apos;s choice. This app skips the math and crib lookup by encoding both inside the template. Prepare the prediction for your binary trick, tell the spectator you have a prediction on your phone, let them make their choice, collect the bits, and enter them directly as you scroll down—the note automatically displays their choice.
              </li>
              <li>
                <strong>Force:</strong> Using the principle popularized by the <strong>DFB</strong> coupled with this scroll-down input method, you can force any item from a list. Tell the spectator you have a list of things to choose from, ask them for a number, enter that number as you scroll down, and hand them the phone to look up the item at their freely chosen number—where your forced item will be waiting.
              </li>
            </ul>
          </div>
        </details>

        <details className="guide-accordion">
          <summary className="guide-summary">
            <span>1. Invisible Deck &amp; Emergency Outs</span>
          </summary>
          <div className="guide-body">
            <p className="guide-p">
              The app is initially set up as an <strong>invisible deck</strong>. It looks like a simple list of monthly notes with a highlighted yellow <strong>Prediction</strong> note at the bottom, but the monthly notes at the top are secret input fields organized as shown in the diagram below. Every row represents one note, and <strong>thick lines separate different variables</strong>—for the invisible deck, the <strong>suit</strong> is entered first, followed by the <strong>value</strong>.
            </p>

            <div className="guide-diagram-card">
              <InputDiagram
                inputId="cards-2plus5"
                inputConfig={cardsInput}
                lang={lang}
                langCode={langCode}
                showHelperLabels={true}
              />
            </div>

            <ul className="guide-list">
              <li>
                <strong>Entering the suit (area 1, notes 1–2):</strong> Touch the left or right half of the note to pick <strong>♠ / ♥</strong> (row 1) or <strong>♣ / ♦</strong> (row 2), then <strong>scroll slightly</strong> in either direction. As soon as you put your finger down on area 1 and scroll, the suit is <strong>locked</strong>—subsequent scrolls starting from area 1 are ignored.
              </li>
              <li>
                <strong>Entering the value (area 2, notes 3–7):</strong> Touch <strong>left, middle, or right</strong> on the matching row (<code>A/2/3</code>, <code>4/5/6</code>, <code>7/8/9</code>, <code>10/J/Q</code>, or anywhere on <code>K</code>) and scroll slightly to lock it in. Lifting your finger without scrolling cancels the input.
              </li>
              <li>
                <strong>Revealing:</strong> Scroll down to the highlighted yellow <strong>Prediction</strong> note and tap it. If both variables are locked, it opens to your spectator&apos;s card; if not, it stays closed.
              </li>
              <li>
                <strong>Fixing a mistake / resetting:</strong> If you make a mistake, scroll <strong>all the way back to the very top</strong> of the list, or tap the floating yellow <strong>compose button</strong> at the bottom right, to clear all locked inputs and start over.
              </li>
              <li>
                <strong>Stars (★) and cue codes:</strong> The subtle <strong>★</strong> marks the first note of a new variable (and the <strong>First filler note</strong> below the grid). When <strong>Show cue codes</strong> is turned on in Settings, each preview line ends with a <code>#XXXXX</code> code (highlighted in red in the diagram above) to help you find the right row at a glance. Turn it off once you know the layout for a completely clean list.
              </li>
            </ul>

            <h3 className="guide-subheading">Emergency Outs (Numeric Keypads)</h3>
            <p className="guide-p">
              Instead of the invisible deck, you can switch to other prediction effects in <strong>Settings</strong>—such as <strong>Number prediction (1–10)</strong>, <strong>Number prediction (1–100)</strong>, <strong>ESP prediction</strong>, or <strong>Zodiac prediction</strong>. They use the exact same touch-and-scroll input and variable-locking rules, just with numeric keypads:
            </p>

            <div className="guide-diagram-card">
              <InputDiagram
                inputId="keypad-2digit"
                inputConfig={keypad100Input}
                lang={lang}
                langCode={langCode}
                showHelperLabels={true}
              />
            </div>

            <div className="guide-diagram-card">
              <InputDiagram
                inputId="keypad-4x3"
                inputConfig={keypad12Input}
                lang={lang}
                langCode={langCode}
                showHelperLabels={true}
              />
            </div>

            <ul className="guide-list">
              <li><strong>10 outs:</strong> Same as the first half of the 100-out keypad (<code>1–9</code>, plus <code>0</code> for <code>10</code>). Used for <em>Number prediction (1–10)</em>.</li>
              <li><strong>6 outs:</strong> Two rows (<code>1–3</code>, <code>4–6</code>). Used for <em>ESP prediction</em> (<code>1–5</code>; slot <code>6</code> unused) and custom 6-out lists.</li>
              <li><strong>3 outs:</strong> One row (<code>1–3</code>). Used for custom 3-out lists.</li>
            </ul>
          </div>
        </details>

        <details className="guide-accordion">
          <summary className="guide-summary">
            <span>2. Creating Your Own Predictions</span>
          </summary>
          <div className="guide-body">
            <p className="guide-p">
              Open <strong>Settings</strong> (three dots → Open) to build your own predictions for any trick using the fixed-slot editor:
            </p>
            <ul className="guide-list">
              <li>
                <strong>+ New template:</strong> Give it a <strong>Template name</strong> (shown only in Settings) and a <strong>Note title</strong> (shown to the spectator), pick your <strong>Outs / Size</strong> (<code>3</code>, <code>6</code>, <code>10</code>, <code>12</code>, or <code>100</code>), and enter one prediction per line.
              </li>
              <li>
                <strong>Duplicate:</strong> Select any built-in or custom template and tap <strong>Duplicate</strong> to start from a pre-filled copy that preserves the original input layout and empty slots.
              </li>
            </ul>
            <p className="guide-p">
              The editor always allocates the exact number of lines for the chosen size. Pressing Enter shifts lines down and permanently drops any overflow past the end; to switch to a smaller size, clear the text from the extra lines first. Leaving a line empty safely keeps the prediction note closed if that slot is accidentally selected.
            </p>
          </div>
        </details>

        <details className="guide-accordion">
          <summary className="guide-summary">
            <span>3. Binary Predictions (Automatic Out Decoding)</span>
          </summary>
          <div className="guide-body">
            <p className="guide-p">
              Binary templates let the app automatically decode <strong>1 to 6 yes/no answers</strong> (<code>2</code>, <code>4</code>, <code>8</code>, <code>16</code>, <code>32</code>, or <code>64</code> outs) into a reveal—ideal for existing binary-based routines such as <em>Nasty Little Book on Astrology</em>.
            </p>
            <ul className="guide-list">
              <li>
                <strong>How to input:</strong> Every note row represents <strong>one bit</strong> (<code>left = 0</code>, <code>right = 1</code>), starting with the <strong>most significant bit (MSB) first</strong>. Each row is its own variable, so scroll slightly after each choice to lock it in before touching the next row. The <strong>★</strong> marks the <strong>First filler note</strong> below the grid.
              </li>
              <li>
                <strong>Example — <em>Nasty Little Book on Astrology</em> (4 bits):</strong> To decode <code>0101</code>, touch <strong>left</strong> on row 1 (<code>0</code>), <strong>right</strong> on row 2 (<code>1</code>), <strong>left</strong> on row 3 (<code>0</code>), and <strong>right</strong> on row 4 (<code>1</code>)—scrolling slightly between each—then open the note.
              </li>
            </ul>

            <div className="guide-diagram-card">
              <InputDiagram
                inputId="binary-16"
                inputConfig={binary16Input}
                lang={lang}
                langCode={langCode}
                showHelperLabels={false}
              />
            </div>

            <ul className="guide-list">
              <li>
                <strong>Cue codes:</strong> Binary templates do not use <code>#XXXXX</code> cue codes, so <strong>Show cue codes</strong> is automatically disabled in Settings.
              </li>
              <li>
                <strong>Creating your own:</strong> In the template editor, choose a <strong>Binary</strong> size (<code>Binary 2</code> to <code>Binary 64</code>). The gutter displays the exact binary codes (<code>0000</code>–<code>1111</code>, etc.), and <strong>Type</strong> is locked to <strong>Prediction</strong>. If your routine only uses, say, 12 or 13 outcomes out of 16, simply <strong>leave the unused lines empty</strong>—the note will stay safely closed if an unused code is entered.
              </li>
            </ul>
          </div>
        </details>

        <details className="guide-accordion">
          <summary className="guide-summary">
            <span>4. Forcing Items</span>
          </summary>
          <div className="guide-body">
            <p className="guide-p">
              The force mode is based on an idea popularized by the <strong>DFB</strong> (full credit to them): it generates a numbered list where your <strong>pre-selected item</strong> always appears at the <strong>exact position</strong> the spectator names.
            </p>
            <ul className="guide-list">
              <li>
                <strong>Performing:</strong> Beforehand, open <strong>Settings</strong> and select your target from <strong>Force card</strong> or <strong>Force item</strong> (built-in forces include cards, 100 cities, 100 classic songs, 50 animals, and 12 colors). During the performance, enter the spectator&apos;s number using the normal touch-and-scroll input and open the note—the forced item sits at their chosen number.
              </li>
              <li>
                <strong>Alphabetical vs. shuffled:</strong> Force items appear <strong>alphabetically</strong> in Settings so you can find them quickly (songs are listed as <em>Artist – Title</em>), while the revealed note uses a deterministic shuffled order so related items never cluster together.
              </li>
              <li>
                <strong>Creating your own:</strong> Tap <strong>+ New template</strong>, set <strong>Type</strong> to <strong>Force</strong>, choose a standard size (<code>3–100</code>), and enter one item per line in any natural order. Empty lines are skipped, and the remaining items are automatically shuffled around your forced item whenever the note is opened.
              </li>
            </ul>
          </div>
        </details>
      </main>
    </>
  );
}

export default function App() {
  const [settings, setSettings] = useState(loadInitialSettings);
  const [customTemplates, setCustomTemplates] = useState(loadCustomTemplates);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Full-screen Custom Template Editor state
  const [editorDraft, setEditorDraft] = useState(null); // null when closed

  const gutterRef = useRef(null);
  const textareaRef = useRef(null);

  const langCode = settings.lang || 'en';
  const lang = languagesConfig[langCode] || languagesConfig.en;

  // Built-in templates derived dynamically from reveals.json for the active language
  const builtInTemplates = useMemo(
    () => getBuiltInTemplatesForLang(langCode),
    [langCode]
  );

  // Custom templates visible ONLY in the currently selected language
  const langCustomTemplates = useMemo(
    () => customTemplates.filter((t) => t.lang === langCode),
    [customTemplates, langCode]
  );

  // Resolve active custom template (if selected & belongs to active language)
  const activeCustomTemplate = useMemo(() => {
    if (typeof settings.template === 'string' && settings.template.startsWith('custom:')) {
      const id = settings.template.slice('custom:'.length);
      return langCustomTemplates.find((t) => t.id === id) || null;
    }
    return null;
  }, [settings.template, langCustomTemplates]);

  const builtInExists = useMemo(
    () => builtInTemplates.some((t) => t.key === settings.template),
    [builtInTemplates, settings.template]
  );

  const effectiveTemplateKey = activeCustomTemplate
    ? settings.template
    : (builtInExists ? settings.template : (builtInTemplates[0]?.key || 'cards'));

  const activeVariantKey = `${effectiveTemplateKey}-${langCode}`;
  const revealConfig = activeCustomTemplate
    ? {
        lang: langCode,
        inputId: SIZE_TO_INPUT_ID[activeCustomTemplate.size] || 'keypad-1digit',
        noteTitle: activeCustomTemplate.noteTitle || lang.defaultPredictionTitle,
        revealSize: activeCustomTemplate.isForce ? 'small' : 'large',
        isForce: Boolean(activeCustomTemplate.isForce),
      }
    : (revealsConfig[activeVariantKey] || revealsConfig['cards-en']);

  const inputConfig = inputsConfig[revealConfig.inputId] || inputsConfig['cards-2plus5'];

  const localizedCardsMap = useMemo(
    () => revealsConfig[`cards-${langCode}`]?.map || revealsConfig['cards-en'].map,
    [langCode]
  );

  // Non-empty items for custom OR built-in listForce dropdown
  const forceItemOptions = useMemo(() => {
    if (activeCustomTemplate && activeCustomTemplate.isForce) {
      return (activeCustomTemplate.items || [])
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }
    if (!activeCustomTemplate && revealConfig.resolver === 'listForce' && Array.isArray(revealConfig.items)) {
      return revealConfig.items
        .map((s) => String(s).trim())
        .filter((s) => s.length > 0);
    }
    return [];
  }, [activeCustomTemplate, revealConfig]);

  const requiredVars = useMemo(() => {
    const unique = new Set(
      inputConfig.rows
        .filter((row) => row.var !== undefined)
        .map((row) => row.var)
    );
    return Array.from(unique).sort((a, b) => a - b);
  }, [inputConfig]);

  const [fillerCount, setFillerCount] = useState(
    Math.max(10, inputConfig.rows.length)
  );
  const [activeNote, setActiveNote] = useState(null);
  const [revealText, setRevealText] = useState('');

  const listRef = useRef(null);
  const pendingInputRef = useRef(null);  // { varIndex, value } set on touchstart
  const recordedVarsRef = useRef({});    // { [varIndex]: value } locked per variable
  const hasScrolledDownRef = useRef(false);
  const scrollEndTimerRef = useRef(null);

  useEffect(() => {
    const updateNoteCount = () => {
      const availableHeight = window.innerHeight - HEADER_HEIGHT;
      const rowsThatFit = Math.floor(availableHeight / ROW_HEIGHT);
      const minForInputs = inputConfig.rows.length;
      const minForOffscreen = Math.max(6, rowsThatFit + 2);
      const count = Math.min(24, Math.max(minForInputs, minForOffscreen));
      setFillerCount(count);
    };

    updateNoteCount();
    window.addEventListener('resize', updateNoteCount);
    return () => {
      window.removeEventListener('resize', updateNoteCount);
      if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
    };
  }, [inputConfig.rows.length]);

  const hasCueLabels = useMemo(
    () => (inputConfig.rows || []).some((r) => Boolean(r.labels?.[langCode] ?? r.label)),
    [inputConfig, langCode]
  );
  const effectiveShowHelperLabels = hasCueLabels && settings.showHelperLabels !== false;

  const visibleNotes = useMemo(
    () => generateMonthlyNotes(fillerCount, inputConfig, lang, langCode, effectiveShowHelperLabels),
    [fillerCount, inputConfig, lang, langCode, effectiveShowHelperLabels]
  );

  // Record a *pending* value when a finger lands on an active input row
  const handleRowTouchStart = (rowIndex, e) => {
    const rowDef = inputConfig.rows[rowIndex];
    if (!rowDef) return;

    // Ignore if this variable is already locked
    if (recordedVarsRef.current[rowDef.var] !== undefined) return;

    const touch = e.touches ? e.touches[0] : e;
    const x = touch.clientX;
    const width = window.innerWidth;
    const zones = rowDef.zones;
    if (!zones || zones.length === 0) return;

    const col = Math.min(
      zones.length - 1,
      Math.max(0, Math.floor((x / width) * zones.length))
    );

    pendingInputRef.current = {
      varIndex: rowDef.var,
      value: zones[col],
      startScrollTop: listRef.current ? listRef.current.scrollTop : 0,
    };
  };

  // Clear pending input if the user lifts without actually scrolling
  const handleRowTouchEnd = () => {
    if (!hasScrolledDownRef.current) {
      setTimeout(() => {
        if (!hasScrolledDownRef.current) {
          pendingInputRef.current = null;
        }
      }, 150);
    }
  };

  const handleScroll = () => {
    if (!listRef.current) return;
    const scrollTop = listRef.current.scrollTop;

    if (scrollTop >= SCROLL_COMMIT_THRESHOLD) {
      hasScrolledDownRef.current = true;
    }

    // Commit pending variable on either downward OR upward scroll
    if (pendingInputRef.current !== null) {
      const { varIndex, value, startScrollTop } = pendingInputRef.current;
      if (Math.abs(scrollTop - startScrollTop) >= SCROLL_COMMIT_THRESHOLD) {
        if (recordedVarsRef.current[varIndex] === undefined) {
          recordedVarsRef.current[varIndex] = value;
        }
        pendingInputRef.current = null;
      }
    }

    if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
    scrollEndTimerRef.current = setTimeout(() => {
      if (!listRef.current) return;
      const settledTop = listRef.current.scrollTop;
      if (hasScrolledDownRef.current && settledTop <= 2) {
        recordedVarsRef.current = {};
        pendingInputRef.current = null;
        hasScrolledDownRef.current = false;
      }
    }, 100);
  };

  const openPredictionNote = () => {
    const allLocked = requiredVars.every(
      (v) => recordedVarsRef.current[v] !== undefined
    );
    if (!allLocked) return;

    const text = resolveRevealText(
      revealConfig,
      recordedVarsRef.current,
      requiredVars,
      langCode,
      settings.forceCard,
      activeCustomTemplate,
      settings.forceItemIdx
    );
    if (text === null) return;

    setRevealText(text);
    setActiveNote({
      title: revealConfig.noteTitle || 'Prediction',
      date: lang.todayLower,
    });
  };

  const goBackToList = () => {
    setActiveNote(null);
  };

  const handleStealthReset = () => {
    if (scrollEndTimerRef.current) {
      clearTimeout(scrollEndTimerRef.current);
      scrollEndTimerRef.current = null;
    }

    pendingInputRef.current = null;
    recordedVarsRef.current = {};
    hasScrolledDownRef.current = false;

    setRevealText('');
    setActiveNote(null);

    requestAnimationFrame(() => {
      if (listRef.current) {
        listRef.current.scrollTop = 0;
      }
    });
  };

  const persistSettings = (next) => {
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
    handleStealthReset();
  };

  const handleSettingChange = (key, value) => {
    let next = { ...settings, [key]: value };
    // When switching language, if current template is a custom template for another language, fall back to cards
    if (key === 'lang' && typeof next.template === 'string' && next.template.startsWith('custom:')) {
      const id = next.template.slice('custom:'.length);
      const existsInNewLang = customTemplates.some((t) => t.id === id && t.lang === value);
      if (!existsInNewLang) {
        next.template = 'cards';
      }
    }
    if (key === 'template') {
      next.forceItemIdx = 0;
    }
    persistSettings(next);
  };

  const handleMenuClick = () => {
    setShowConfirmModal(true);
  };

  // --- Custom Template Editor actions ---
  const openNewTemplateEditor = () => {
    setEditorDraft({
      id: null,
      isEdit: false,
      name: '',
      noteTitle: lang.defaultPredictionTitle || 'Prediction',
      isForce: false,
      size: 10,
      text: padOrClampLines('', getSizeCapacity(10)),
    });
  };

  const openEditTemplateEditor = () => {
    if (!activeCustomTemplate) return;
    setEditorDraft({
      id: activeCustomTemplate.id,
      isEdit: true,
      name: activeCustomTemplate.name,
      noteTitle: activeCustomTemplate.noteTitle,
      isForce: Boolean(activeCustomTemplate.isForce),
      size: activeCustomTemplate.size,
      text: padOrClampLines((activeCustomTemplate.items || []).join('\n'), getSizeCapacity(activeCustomTemplate.size)),
    });
  };

  const openDuplicateTemplateEditor = () => {
    if (activeCustomTemplate) {
      setEditorDraft({
        id: null,
        isEdit: false,
        name: `${activeCustomTemplate.name}${lang.copySuffix || ' (copy)'}`,
        noteTitle: activeCustomTemplate.noteTitle,
        isForce: Boolean(activeCustomTemplate.isForce),
        size: activeCustomTemplate.size,
        text: padOrClampLines((activeCustomTemplate.items || []).join('\n'), getSizeCapacity(activeCustomTemplate.size)),
      });
      return;
    }

    // Duplicate ANY built-in template directly from reveals.json
    const builtInReveal = revealsConfig[`${effectiveTemplateKey}-${langCode}`] || revealsConfig['cards-en'];
    const baseName = builtInReveal.templateName || effectiveTemplateKey;

    let defaultSize = INPUT_ID_TO_SIZE[builtInReveal.inputId] ?? 100;
    let prefilledItems = [];
    const isForce = isBinarySize(defaultSize) ? false : Boolean(builtInReveal.isForce);

    if (Array.isArray(builtInReveal.items)) {
      prefilledItems = builtInReveal.items.map(String);
    } else if (builtInReveal.resolver === 'deckForce') {
      const cardsMap = revealsConfig[`cards-${langCode}`]?.map || revealsConfig['cards-en'].map;
      prefilledItems = Object.values(cardsMap);
      defaultSize = 100;
    } else if (builtInReveal.resolver === 'number1to100') {
      prefilledItems = Array.from({ length: 100 }, (_, i) => String(i + 1));
      defaultSize = 100;
    } else if (builtInReveal.map) {
      if (isBinarySize(defaultSize)) {
        const { size: cap, bits } = BINARY_KEY_MAP[defaultSize];
        prefilledItems = Array.from({ length: cap }, (_, i) => {
          const binKey = i.toString(2).padStart(bits, '0').split('').join('|');
          return Object.prototype.hasOwnProperty.call(builtInReveal.map, binKey)
            ? builtInReveal.map[binKey]
            : '';
        });
      } else {
        const cap = getSizeCapacity(defaultSize);
        prefilledItems = Array.from({ length: cap }, (_, i) => {
          const key = (defaultSize === 10 && i === 9) ? '0' : String(i + 1);
          return Object.prototype.hasOwnProperty.call(builtInReveal.map, key)
            ? builtInReveal.map[key]
            : '';
        });
      }
    }

    setEditorDraft({
      id: null,
      isEdit: false,
      name: `${baseName}${lang.copySuffix || ' (copy)'}`,
      noteTitle: builtInReveal.noteTitle || lang.defaultPredictionTitle,
      isForce,
      size: defaultSize,
      text: padOrClampLines(prefilledItems.join('\n'), getSizeCapacity(defaultSize)),
    });
  };

  const handleSaveDraft = () => {
    if (!editorDraft) return;
    const cap = getSizeCapacity(editorDraft.size);
    const isBinary = isBinarySize(editorDraft.size);
    const isForce = isBinary ? false : Boolean(editorDraft.isForce);
    const trimmedLines = editorDraft.text.split('\n').slice(0, cap);
    const id = editorDraft.isEdit && editorDraft.id
      ? editorDraft.id
      : `c_${Date.now()}`;

    const entry = {
      id,
      lang: langCode,
      name: editorDraft.name.trim() || lang.defaultCustomName || 'Custom list',
      noteTitle: editorDraft.noteTitle.trim() || (isForce ? (lang.defaultForceTitle || 'List') : (lang.defaultPredictionTitle || 'Prediction')),
      isForce,
      size: editorDraft.size,
      items: trimmedLines,
    };

    const nextList = editorDraft.isEdit
      ? customTemplates.map((t) => (t.id === id ? entry : t))
      : [...customTemplates, entry];

    setCustomTemplates(nextList);
    saveCustomTemplates(nextList);
    setEditorDraft(null);
    persistSettings({
      ...settings,
      template: `custom:${id}`,
      forceItemIdx: 0,
    });
  };

  const handleDeleteConfirmed = () => {
    if (!activeCustomTemplate) return;
    const nextList = customTemplates.filter((t) => t.id !== activeCustomTemplate.id);
    setCustomTemplates(nextList);
    saveCustomTemplates(nextList);
    setShowDeleteConfirm(false);
    persistSettings({
      ...settings,
      template: 'cards',
      forceItemIdx: 0,
    });
  };

  const handleEditorScroll = () => {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const isDetailOpen = activeNote !== null;
  const isEditorOpen = editorDraft !== null;
  const isListVisible = !isDetailOpen && !isSettingsOpen && !isEditorOpen && !isGuideOpen;
  const revealSizeClass = revealConfig.revealSize || 'large';
  const notesCountLabel = lang.notesCount.replace('{count}', String(visibleNotes.length + 1));

  // Editor derived values
  const draftHighestIndex = editorDraft ? getHighestNonEmptyIndex(editorDraft.text) : 0;
  const draftLineCount = editorDraft ? editorDraft.text.split('\n').length : 0;
  const draftGutterLabels = editorDraft
    ? getGutterLabels(editorDraft.size, draftLineCount)
    : [];

  return (
    <div
      className="app-root"
      style={{
        '--header-height': `${HEADER_HEIGHT}px`,
        '--row-height': `${ROW_HEIGHT}px`,
      }}
    >
      {/* List view stays mounted to preserve exact scroll position */}
      <div className={`notes-view${isListVisible ? '' : ' hidden'}`}>
        <header className="app-header">
          <span className="header-title">{lang.appTitle}</span>
          <div className="header-right">
            <span className="header-count">{notesCountLabel}</span>
            <button
              className="header-menu-btn"
              type="button"
              aria-label={lang.moreOptions}
              onClick={handleMenuClick}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </button>
          </div>
        </header>

        <div
          ref={listRef}
          className="notes-list"
          onScroll={handleScroll}
        >
          {visibleNotes.map((note, idx) => (
            <div
              key={note.id}
              className="note-row"
              onTouchStart={(e) => handleRowTouchStart(idx, e)}
              onTouchEnd={handleRowTouchEnd}
            >
              <div className="note-row-top">
                <span className="note-row-title">{note.title}</span>
                <span className="note-row-date">
                  {note.mark && <span className="row-marker" aria-hidden="true">★</span>}
                  {note.date}
                </span>
              </div>
              <div className="note-row-preview">{note.preview}</div>
            </div>
          ))}

          {/* Highlighted Prediction / Force Note */}
          <div
            className="note-row prediction-target clickable"
            onClick={openPredictionNote}
          >
            <div className="note-row-top">
              <span className="note-row-title">
                {revealConfig.noteTitle || 'Prediction'}
              </span>
              <span className="note-row-date">{lang.today}</span>
            </div>
            <div className="note-row-preview">{lang.savedNote}</div>
          </div>
        </div>

        {/* Floating "New note" button doubles as stealth reset (list view only) */}
        <button
          className="edit-fab"
          type="button"
          aria-label={lang.newNote}
          onClick={handleStealthReset}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
          </svg>
        </button>
      </div>

      {/* Prediction / Force detail view */}
      {isDetailOpen && !isSettingsOpen && !isEditorOpen && (
        <>
          <header className="app-header">
            <button className="header-back" type="button" onClick={goBackToList}>
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
              <span>{lang.appTitle}</span>
            </button>
            <button
              className="header-menu-btn"
              type="button"
              aria-label={lang.moreOptions}
              onClick={handleMenuClick}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </button>
          </header>

          <main className="note-detail">
            {!revealConfig.isForce && (
              <div className="detail-meta">{lang.editedPrefix} {activeNote.date}</div>
            )}
            <h1 className="detail-title">{activeNote.title}</h1>
            <div className={`detail-body ${revealSizeClass}${revealConfig.isForce ? ' force' : ''}`}>
              {revealText}
            </div>
          </main>
        </>
      )}

      {/* Full-screen Settings page */}
      {isSettingsOpen && !isEditorOpen && !isGuideOpen && (
        <>
          <header className="app-header">
            <button
              className="header-back"
              type="button"
              onClick={() => setIsSettingsOpen(false)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
              <span>{lang.appTitle}</span>
            </button>
            <button
              type="button"
              className="header-save-btn"
              onClick={() => setIsGuideOpen(true)}
            >
              {lang.guideButton || 'Guide'}
            </button>
          </header>

          <main className="settings-page">
            <div className="settings-group">
              <label className="settings-row">
                <span className="settings-label">{lang.languageLabel}</span>
                <select
                  className="settings-select"
                  value={settings.lang}
                  onChange={(e) => handleSettingChange('lang', e.target.value)}
                >
                  {AVAILABLE_LANGUAGES.map((code) => (
                    <option key={code} value={code}>
                      {languagesConfig[code].name || code}
                    </option>
                  ))}
                </select>
              </label>

              <label className="settings-row">
                <span className="settings-label">{lang.templateLabel}</span>
                <select
                  className="settings-select"
                  value={effectiveTemplateKey}
                  onChange={(e) => handleSettingChange('template', e.target.value)}
                >
                  <optgroup label={lang.builtInGroupLabel || 'Built-in'}>
                    {builtInTemplates.map((tpl) => (
                      <option key={tpl.key} value={tpl.key}>
                        {tpl.name}
                      </option>
                    ))}
                  </optgroup>
                  {langCustomTemplates.length > 0 && (
                    <optgroup label={lang.customGroupLabel || 'Custom'}>
                      {langCustomTemplates.map((ct) => (
                        <option key={ct.id} value={`custom:${ct.id}`}>
                          {ct.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>

              {!activeCustomTemplate && revealConfig.resolver === 'deckForce' && (
                <label className="settings-row">
                  <span className="settings-label">{lang.forceCardLabel}</span>
                  <select
                    className="settings-select"
                    value={settings.forceCard}
                    onChange={(e) => handleSettingChange('forceCard', e.target.value)}
                  >
                    {Object.entries(localizedCardsMap).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {forceItemOptions.length > 0 && (
                <label className="settings-row">
                  <span className="settings-label">{lang.forceItemLabel || 'Force item'}</span>
                  <select
                    className="settings-select"
                    value={Math.min(forceItemOptions.length - 1, settings.forceItemIdx)}
                    onChange={(e) => handleSettingChange('forceItemIdx', Number(e.target.value))}
                  >
                    {forceItemOptions.map((label, idx) => (
                      <option key={`${idx}-${label}`} value={idx}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className={`settings-row settings-toggle-row${hasCueLabels ? '' : ' disabled'}`}>
                <span className="settings-label">{lang.showHelperLabels || 'Show cue codes'}</span>
                <input
                  type="checkbox"
                  className="settings-checkbox"
                  disabled={!hasCueLabels}
                  checked={effectiveShowHelperLabels}
                  onChange={(e) => handleSettingChange('showHelperLabels', e.target.checked)}
                />
              </label>

              <div className="settings-row">
                <InputDiagram
                  inputId={revealConfig.inputId}
                  inputConfig={inputConfig}
                  lang={lang}
                  langCode={langCode}
                  showHelperLabels={effectiveShowHelperLabels}
                />
              </div>

              <div className="settings-actions-row">
                <div className="settings-btn-group">
                  {activeCustomTemplate && (
                    <button
                      type="button"
                      className="settings-btn secondary"
                      onClick={openEditTemplateEditor}
                    >
                      {lang.editTemplate || 'Edit'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="settings-btn secondary"
                    onClick={openDuplicateTemplateEditor}
                  >
                    {lang.duplicateTemplate || 'Duplicate'}
                  </button>
                  {activeCustomTemplate && (
                    <button
                      type="button"
                      className="settings-btn danger"
                      onClick={() => setShowDeleteConfirm(true)}
                    >
                      {lang.deleteTemplate || 'Delete'}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className="settings-btn primary full-width"
                  onClick={openNewTemplateEditor}
                >
                  {lang.newTemplate || '+ New template'}
                </button>
              </div>
            </div>
          </main>
        </>
      )}

      {/* Full-screen Instructions / Guide view */}
      {isGuideOpen && (
        <InstructionsView
          lang={lang}
          langCode={langCode}
          onBack={() => setIsGuideOpen(false)}
        />
      )}

      {/* Full-screen Custom Template Editor */}
      {isEditorOpen && (
        <>
          <header className="app-header">
            <button
              className="header-back"
              type="button"
              onClick={() => setEditorDraft(null)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
              <span>{lang.settingsTitle}</span>
            </button>
            <button
              type="button"
              className="header-save-btn"
              onClick={handleSaveDraft}
            >
              {lang.save || 'Save'}
            </button>
          </header>

          <main className="settings-page">
            <div className="settings-group">
              <label className="settings-row">
                <span className="settings-label">{lang.templateNameLabel || 'Template name'}</span>
                <input
                  type="text"
                  className="settings-input"
                  value={editorDraft.name}
                  onChange={(e) => setEditorDraft({ ...editorDraft, name: e.target.value })}
                  placeholder={lang.defaultCustomName || 'Custom list'}
                />
              </label>

              <label className="settings-row">
                <span className="settings-label">{lang.noteTitleLabel || 'Note title'}</span>
                <input
                  type="text"
                  className="settings-input"
                  value={editorDraft.noteTitle}
                  onChange={(e) => setEditorDraft({ ...editorDraft, noteTitle: e.target.value })}
                  placeholder={editorDraft.isForce ? (lang.defaultForceTitle || 'List') : (lang.defaultPredictionTitle || 'Prediction')}
                />
              </label>

              <div className="settings-row-inline">
                <label className="settings-row flex-1">
                  <span className="settings-label">{lang.modeLabel || 'Type'}</span>
                  <select
                    className="settings-select"
                    value={isBinarySize(editorDraft.size) ? 'prediction' : (editorDraft.isForce ? 'force' : 'prediction')}
                    disabled={isBinarySize(editorDraft.size)}
                    onChange={(e) => setEditorDraft({ ...editorDraft, isForce: e.target.value === 'force' })}
                  >
                    <option value="prediction">{lang.modePrediction || 'Prediction'}</option>
                    <option value="force">{lang.modeForce || 'Force'}</option>
                  </select>
                </label>

                <label className="settings-row flex-1">
                  <span className="settings-label">{lang.sizeLabel || 'Outs / Size'}</span>
                  <select
                    className="settings-select"
                    value={String(editorDraft.size)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const nextSize = raw.startsWith('b') ? raw : Number(raw);
                      const nextText = padOrClampLines(editorDraft.text, getSizeCapacity(nextSize));
                      setEditorDraft({
                        ...editorDraft,
                        size: nextSize,
                        text: nextText,
                        isForce: isBinarySize(nextSize) ? false : editorDraft.isForce,
                      });
                    }}
                  >
                    <optgroup label={lang.modePrediction || 'Standard'}>
                      {CUSTOM_SIZES.map((sz) => (
                        <option
                          key={sz}
                          value={String(sz)}
                          disabled={sz < draftHighestIndex}
                        >
                          {(lang.sizeOption || '{n} outs').replace('{n}', String(sz))}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Binary">
                      {BINARY_SIZES.map((sz) => {
                        const bKey = `b${sz}`;
                        return (
                          <option
                            key={bKey}
                            value={bKey}
                            disabled={sz < draftHighestIndex}
                          >
                            {(lang.binarySizeOption || 'Binary {n}').replace('{n}', String(sz))}
                          </option>
                        );
                      })}
                    </optgroup>
                  </select>
                </label>
              </div>

              <div className="settings-row">
                <span className="settings-label">{lang.itemsLabel || 'Items (one per line)'}</span>
                <div className="code-editor-box">
                  <div ref={gutterRef} className={`code-editor-gutter${isBinarySize(editorDraft.size) ? ' wide' : ''}`} aria-hidden="true">
                    {draftGutterLabels.map((lbl, idx) => (
                      <div key={idx} className="code-editor-line-num">{lbl}</div>
                    ))}
                  </div>
                  <textarea
                    ref={textareaRef}
                    className="code-editor-textarea"
                    style={{ height: `${Math.max(draftGutterLabels.length, 1) * 22 + 20}px` }}
                    wrap="off"
                    spellCheck={false}
                    value={editorDraft.text}
                    onChange={(e) => {
                      const el = e.target;
                      const selStart = el.selectionStart;
                      const selEnd = el.selectionEnd;
                      let nextText = el.value;
                      const cap = getSizeCapacity(editorDraft.size);
                      const lines = nextText.split('\n');
                      if (lines.length > cap) {
                        nextText = lines.slice(0, cap).join('\n');
                        const clampedStart = Math.min(selStart, nextText.length);
                        const clampedEnd = Math.min(selEnd, nextText.length);
                        setEditorDraft({ ...editorDraft, text: nextText });
                        requestAnimationFrame(() => {
                          if (textareaRef.current) {
                            textareaRef.current.selectionStart = clampedStart;
                            textareaRef.current.selectionEnd = clampedEnd;
                          }
                        });
                        return;
                      }
                      setEditorDraft({ ...editorDraft, text: nextText });
                    }}
                    onScroll={handleEditorScroll}
                  />
                </div>
              </div>
            </div>
          </main>
        </>
      )}

      {/* Custom confirmation modal before opening settings */}
      {showConfirmModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowConfirmModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">{lang.confirmSettingsTitle}</h2>
            <div className="modal-actions">
              <button
                type="button"
                className="modal-btn secondary"
                onClick={() => setShowConfirmModal(false)}
              >
                {lang.cancel}
              </button>
              <button
                type="button"
                className="modal-btn primary"
                onClick={() => {
                  setShowConfirmModal(false);
                  setIsSettingsOpen(true);
                }}
              >
                {lang.open}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom confirmation modal before deleting a custom template */}
      {showDeleteConfirm && (
        <div
          className="modal-backdrop"
          onClick={() => setShowDeleteConfirm(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">{lang.confirmDeleteTitle || 'Delete template?'}</h2>
            <div className="modal-actions">
              <button
                type="button"
                className="modal-btn secondary"
                onClick={() => setShowDeleteConfirm(false)}
              >
                {lang.cancel}
              </button>
              <button
                type="button"
                className="modal-btn danger"
                onClick={handleDeleteConfirmed}
              >
                {lang.deleteTemplate || 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
