// package-planner/ui/settings-panel.js — the settings at the top of the popup
// (DESIGN-package-planner.md §1/§6): a form, always open, only the script's own settings
// (core/settings.js formRows), in two columns: what to plan (the script's own time, travel
// time, villages, nobles) and what stays home (reserve, merchants). Each setting is a header
// with its input under it; what it means is in its tooltip, a default is the input's
// placeholder. Mobile: one column. A bar above it folds it away (remembered per script);
// folded, the bar shows the settings in one line.
// Every change is parsed and saved at once (per world, via `save`); the next plan uses it.
// Inputs are never rebuilt while typing (that would drop focus): a change only marks
// invalid fields, and popup renders reuse the panel element (rebuilt only when the group
// list changes, which arrives with a plan's first read).

import { h, injectStyle } from '../../shared/dom.js';
import { formFields, readForm, formRows, defaultTravelSeconds, duration, settingsLine } from '../core/settings.js';

const CSS = `
.pp-root .pp-sethead{display:flex;align-items:baseline;gap:8px;margin:4px 0 0;cursor:pointer;user-select:none}
.pp-root .pp-sethead b{white-space:nowrap}
.pp-root .pp-sethead .pp-muted{min-width:0}
.pp-root .pp-form.pp-folded{display:none}
.pp-root .pp-form{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 20px;background:#fff5da;border:1px solid #c1a264;padding:6px 10px 8px;margin:4px 0 0}
.pp-root .pp-col{display:flex;flex-direction:column;gap:8px;min-width:0}
.pp-root .pp-field{display:flex;flex-direction:column;gap:3px;min-width:0}
.pp-root .pp-field>.pp-l{font-weight:bold}
.pp-root .pp-field>.pp-c{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0}
.pp-root .pp-form input[type=text]{padding:1px 3px;width:7em;box-sizing:border-box}
.pp-root .pp-form select{min-width:7em;max-width:11em}
.pp-root .pp-form .pp-pair{display:inline-flex;align-items:center;gap:4px;max-width:100%}
.pp-root .pp-form .pp-invalid{border:1px solid #b5482b;background:#f8d8d0}
.pp-root .pp-form-note{grid-column:1/-1;color:#b5482b;font-size:11px}
.pp-root .pp-form-note:empty{display:none}
.pp-root .pp-field>.pp-l.pp-tip{cursor:help}
.pp-root.pp-mobile .pp-form{grid-template-columns:minmax(0,1fr)}
.pp-root.pp-mobile .pp-col+.pp-col{margin-top:8px}
.pp-root.pp-mobile .pp-form input[type=text]{min-height:32px}
`;

/** @typedef {import('../core/settings.js').Settings} Settings */
/** @typedef {import('../core/settings.js').FormFields} FormFields */

/**
 * @template {Settings} S
 * @param {{ t: (key: string) => string, get: () => S, save: (s: S) => void }} deps
 */
export function createSettingsPanel({ t, get, save }) {
  injectStyle('pp-settings-style', CSS);
  /** @type {HTMLElement | null} */
  let node = null;
  /** The group list the form was built with (a new one rebuilds it). */
  let shownGroups = '';
  /** A label, or nothing when this script has none. @param {string} key */
  const opt = (key) => (t(key) !== key ? t(key) : '');

  function build() {
    const s = get();
    const f = formFields(s);
    /** @type {Partial<Record<keyof FormFields, HTMLInputElement>>} */
    const inputs = {};
    function onChange() {
      // Fields this script has no row for keep their stored value.
      const shown = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
      const { settings, invalid } = readForm(/** @type {FormFields} */ ({ ...formFields(get()), ...shown }), get());
      save(settings);
      line.textContent = settingsLine(settings, t);
      // A wrong value: red, with a line under the form (TW's tooltips can't change their text).
      for (const [k, el] of Object.entries(inputs)) el.classList.toggle('pp-invalid', invalid.includes(/** @type {keyof FormFields} */ (k)));
      note.textContent = invalid.length ? t('invalidSetting') : '';
    }
    /** @param {keyof FormFields} k @param {{ placeholder?: string, title?: string, className?: string }} [o] */
    const input = (k, o = {}) => (inputs[k] = /** @type {HTMLInputElement} */ (h('input', {
      type: 'text', value: f[k], placeholder: o.placeholder || null, className: o.className || null,
      on: { change: onChange },
    })));
    /** A group dropdown: All + the groups last read from an overview. @param {'senderGroup' | 'receiverGroup'} k @param {string} title */
    const group = (k, title) => (inputs[k] = /** @type {HTMLInputElement} */ (h('select', { title, on: { change: onChange } },
      [[0, t('allGroups')], ...s.groups].map(([id, name]) => h('option', { value: id, text: name, selected: `${id}` === f[k] || null })))));
    /** @param {'wood' | 'stone' | 'iron'} k */
    const res = (k) => h('span', { className: 'pp-pair' }, [h('span', { className: `icon header ${k}`, title: t(k) }), input(k)]);
    /**
     * One setting: its header and its controls under it; the tooltip ("Header :: what it
     * means", TW's own) is on the header.
     * @param {string} label @param {string} title @param {Array<Node | null>} controls
     */
    const field = (label, title, controls) => h('div', { className: 'pp-field' }, [
      h('span', { className: title ? 'pp-l pp-tip' : 'pp-l', text: t(label), title: title ? `${t(label)} :: ${title}` : null }),
      h('div', { className: 'pp-c' }, controls.filter((c) => c != null)),
    ]);
    const travel = defaultTravelSeconds(s);
    const fields = {
      target: () => field('targetLabel', opt('targetHint'), [input('target', { placeholder: duration(/** @type {number} */ (s.targetSeconds)) })]),
      maxTravel: () => field('travelLabel', t('maxTravelHint'), [input('maxTravel', { placeholder: travel == null ? t('noLimit') : duration(travel) })]),
      villages: () => field('villagesLabel', t('villagesTitle'), [h('span', { className: 'pp-pair' }, [
        group('senderGroup', t('senderGroupTitle')),
        h('span', { className: 'pp-muted', text: '→' }),
        group('receiverGroup', t('receiverGroupTitle')),
      ])]),
      nobles: () => field('noblesLabel', t('noblesTitle'), [input('nobles', { placeholder: t('noLimit') })]),
      // What stays home in every village that sends: resources, then merchants.
      keepHome: () => [
        field('keepLabel', t('keepTitle'), [res('wood'), res('stone'), res('iron')]),
        field('merchantsLabel', t('keepMerchantsTitle'), [input('keepMerchants')]),
      ],
    };
    // Left: what to plan; right: what stays home.
    const keys = formRows(s);
    const left = keys.filter((k) => k !== 'keepHome').flatMap((k) => fields[k]());
    const right = keys.includes('keepHome') ? fields.keepHome() : [];
    const note = h('div', { className: 'pp-form-note' });
    const form = h('div', { className: s.formOpen ? 'pp-form' : 'pp-form pp-folded' }, [h('div', { className: 'pp-col' }, left), h('div', { className: 'pp-col' }, right), note]);
    // The bar: click folds or unfolds the form (hidden, not removed: typed text and focus stay).
    const arrow = h('span', { className: 'pp-muted', text: s.formOpen ? '▾' : '▸' });
    const line = h('span', { className: 'pp-muted', text: settingsLine(s, t) });
    line.style.display = s.formOpen ? 'none' : '';
    const head = h('div', { className: 'pp-sethead', role: 'button', tabindex: '0', on: {
      click: () => toggle(),
      keydown: (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) toggle(); } },
    } }, [h('b', { text: `⚙ ${t('settingsTitle')}` }), arrow, line]);
    function toggle() {
      const open = !get().formOpen;
      save({ ...get(), formOpen: open });
      form.classList.toggle('pp-folded', !open);
      arrow.textContent = open ? '▾' : '▸';
      line.style.display = open ? 'none' : '';
    }
    return h('div', {}, [head, form]);
  }

  return {
    /** The panel, for a popup render: the same element until the group list changes. */
    element() {
      const groups = JSON.stringify(get().groups);
      if (!node || groups !== shownGroups) {
        shownGroups = groups;
        const next = build();
        node?.replaceWith(next);
        node = next;
      }
      return /** @type {HTMLElement} */ (node);
    },
  };
}
