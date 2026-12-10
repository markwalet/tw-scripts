// core/i18n.js — timetool2's UI-label tables (DESIGN.md §9). The translator and
// market->language logic is the shared helper (shared/i18n.js).
// NOTE: reading TW DATA is language-agnostic (we read timestamps/data-* attributes,
// never translated text), so these tables only cover OUR OWN labels.

import { createI18n } from '../shared/i18n.js';

/** Our UI strings, keyed by semantic name. nl + en filled; add tables as needed. */
const STRINGS = {
  en: {
    snipeTime: 'snipe time',
    snipeMs: 'snipe ms',
    arrival: 'arrival',
    sendIn: 'Send in',
    remember: 'remember',
    sendTime: 'Send time',
    tooLate: 'Too Late!',
    settings: 'Settings',
    language: 'Language',
    colors: 'Colors',
    cues: 'Cues',
    export: 'Export',
    import: 'Import',
    colorWaiting: 'Waiting (counting down)',
    colorReady: 'Ready (click now)',
    colorIdle: 'No arrival set',
    cuesEnable: 'Beeps',
    cuesDesc: 'beeps 3·2·1 before the send moment, also when the tab is in the background',
    volume: 'Volume',
    tabTitle: 'Countdown in the tab title',
    afterReload: '(after reload)',
    copySettings: 'Copy settings',
    copied: 'Copied',
    pasteSettings: 'Paste copied settings here',
    noDuration: 'Send Timer: the travel time on this page could not be read, so it cannot show when to send.',
    wrongPage: 'Send Timer works on the attack confirmation: open it (Rally point or map › target and troops › Attack), then run Send Timer.',
  },
  nl: {
    snipeTime: 'snipe tijd',
    snipeMs: 'snipe ms',
    arrival: 'aankomst',
    sendIn: 'Verstuur over',
    remember: 'onthoud',
    sendTime: 'Stuurtijd',
    tooLate: 'Te laat!',
    settings: 'Instellingen',
    language: 'Taal',
    colors: 'Kleuren',
    cues: 'Signalen',
    export: 'Exporteren',
    import: 'Importeren',
    colorWaiting: 'Wachten (aftellen)',
    colorReady: 'Klaar (nu klikken)',
    colorIdle: 'Geen aankomst ingesteld',
    cuesEnable: 'Piepjes',
    cuesDesc: 'piept 3·2·1 voor het verstuurmoment, ook als het tabblad op de achtergrond staat',
    volume: 'Volume',
    tabTitle: 'Aftellen in de tabtitel',
    afterReload: '(na herladen)',
    copySettings: 'Instellingen kopiëren',
    copied: 'Gekopieerd',
    pasteSettings: 'Plak hier gekopieerde instellingen',
    noDuration: 'Send Timer: de looptijd op deze pagina kon niet worden gelezen, dus de verstuurtijd is onbekend.',
    wrongPage: 'Send Timer werkt op de aanvalsbevestiging: open die (Verzamelplaats of kaart › doel en troepen › Aanvallen) en start Send Timer dan.',
  },
  // de: { ... }  // stub — falls back to en per-key until filled
};

/** Map TW market code → our language table. */
const MARKET_TO_LANG = { nl: 'nl', en: 'en', us: 'en', de: 'de' };

const i18n = createI18n({ tables: STRINGS, marketToLang: MARKET_TO_LANG });

export const { resolveLang, makeTranslator } = i18n;
export const _availableLangs = i18n.availableLangs; // for the settings dropdown
