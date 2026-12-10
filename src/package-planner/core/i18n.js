// package-planner/core/i18n.js — the labels the three planner scripts share, in English and
// Dutch (a language is only a table entry). Each script adds its own labels
// (strings-<mode>.js), so each file ships only its own text. Translator logic is
// shared/i18n.js. `{name}` placeholders are filled by `fill()`.

import { createI18n, fill } from '../../shared/i18n.js';
import { fmt } from './plan-view.js';

/** Shared labels per language (exported for the tests: same keys and placeholders in each). */
export const STRINGS = {
  en: {
    loading: 'Reading your villages…',
    noPremium: 'This script needs a premium account: it reads the premium village overviews.',
    failed: 'Something went wrong while reading your villages. The button above tries again.',
    calculating: 'Calculating the plan…',
    lastArrival: 'Last arrival in {time} · {sent} of {total} sent',
    totalResources: 'Total in your villages:',
    totalProduction: 'Production (estimate):',
    perHour: 'per hour',
    productionTitle: 'From the mine levels; paladin and flag bonuses not included',
    fromVillages: 'from {n} villages',
    fromVillagesOne: 'from 1 village',
    cardLastArrival: 'last arrival in {time}',
    farthest: 'Farthest source: {name} ({x}|{y}), travel time {time}',
    request: 'Request',
    send: 'Send',
    sent: '✓ Sent',
    sendFailed: '✗ Failed',
    notSent: 'Not sent',
    pending: '… Sending',
    skipped: '– Skipped',
    skippedNote: 'Skipped: the game reports its source villages no longer have these resources or merchants.',
    rowLine: '{n} merchants · arrival in {time}',
    rowLineOne: '1 merchant · arrival in {time}',
    failCard: 'The game answered: {message}',
    failHttp: 'The game answered with an error ({message}). Nothing more was sent: refresh the page and run the script again.',
    failBotProtect: 'The game asks for a captcha. Solve it, refresh the page and run the script again.',
    failTimeout: 'No answer from the game. Check Market › Transports, then refresh the page and run the script again.',
    failUnavailable: 'Sending is not available on this page. Refresh the page and run the script again.',
    failRepeated: 'The game refused twice in a row ({message}). Nothing more is sent: refresh the page and run the script again.',
    fallback: 'Send village by village',
    wood: 'Wood',
    stone: 'Clay',
    iron: 'Iron',
    // The settings form: short labels, the explanation in the tooltip.
    travelLabel: 'Max travel time',
    noLimit: 'no limit',
    villagesLabel: 'Villages',
    villagesTitle: 'Transports go from the villages of the first group to those of the second (your village groups; All = every village).',
    allGroups: 'All',
    senderGroupTitle: 'Village group that sends',
    keepLabel: 'Reserve resources',
    keepTitle: 'Resources that stay home in every village that sends',
    merchantsLabel: 'Reserve merchants',
    keepMerchantsTitle: 'Merchants that stay home in every village that sends',
    settingsTitle: 'Settings',
    lineTravel: 'max {time}',
    lineNoTravel: 'no travel limit',
    lineReserve: 'reserve {wood}/{stone}/{iron}',
    lineMerchants: '{n} merchants',
    invalidSetting: 'Not a valid value: the previous one is kept.',
    warnings: 'Warnings',
    enterHint: 'Tip: hold Enter to send the cards one by one.',
  },
  nl: {
    loading: 'Je dorpen worden gelezen…',
    noPremium: 'Dit script heeft een premium-account nodig: het leest de premium dorpsoverzichten.',
    failed: 'Er ging iets mis bij het lezen van je dorpen. De knop hierboven probeert het opnieuw.',
    calculating: 'Het plan wordt berekend…',
    lastArrival: 'Laatste aankomst over {time} · {sent} van {total} verstuurd',
    totalResources: 'Totaal in je dorpen:',
    totalProduction: 'Productie (schatting):',
    perHour: 'per uur',
    productionTitle: 'Uit de levels van houthakkers, leemgroeve en ijzermijn; bonussen van ridder en vlaggen niet meegeteld',
    fromVillages: 'uit {n} dorpen',
    fromVillagesOne: 'uit 1 dorp',
    cardLastArrival: 'laatste aankomst over {time}',
    farthest: 'Verste bron: {name} ({x}|{y}), looptijd {time}',
    request: 'Aanvragen',
    send: 'Versturen',
    sent: '✓ Verstuurd',
    sendFailed: '✗ Mislukt',
    notSent: 'Niet verstuurd',
    pending: '… Versturen',
    skipped: '– Overgeslagen',
    skippedNote: 'Overgeslagen: volgens het spel hebben de bronnen deze grondstoffen of handelaren niet meer.',
    rowLine: '{n} handelaren · aankomst over {time}',
    rowLineOne: '1 handelaar · aankomst over {time}',
    failCard: 'Het spel antwoordde: {message}',
    failHttp: 'Het spel antwoordde met een fout ({message}). Er is niets meer verstuurd: ververs de pagina en start het script opnieuw.',
    failBotProtect: 'Het spel vraagt om een captcha. Los die op, ververs de pagina en start het script opnieuw.',
    failTimeout: 'Geen antwoord van het spel. Kijk bij Marktplaats › Transporten, ververs dan de pagina en start het script opnieuw.',
    failUnavailable: 'Versturen kan niet op deze pagina. Ververs de pagina en start het script opnieuw.',
    failRepeated: 'Het spel weigerde twee keer achter elkaar ({message}). Er wordt niets meer verstuurd: ververs de pagina en start het script opnieuw.',
    fallback: 'Per dorp versturen',
    wood: 'Hout',
    stone: 'Leem',
    iron: 'IJzer',
    travelLabel: 'Max. looptijd',
    noLimit: 'geen limiet',
    villagesLabel: 'Dorpen',
    villagesTitle: 'Transporten gaan van de dorpen in de eerste groep naar die in de tweede (je dorpsgroepen; Alle = elk dorp).',
    allGroups: 'Alle',
    senderGroupTitle: 'Dorpsgroep die verstuurt',
    keepLabel: 'Grondstoffen reserveren',
    keepTitle: 'Grondstoffen die in elk versturend dorp blijven',
    merchantsLabel: 'Handelaren reserveren',
    keepMerchantsTitle: 'Handelaren die in elk versturend dorp blijven',
    settingsTitle: 'Instellingen',
    lineTravel: 'max. {time}',
    lineNoTravel: 'geen looptijdlimiet',
    lineReserve: 'reserve {wood}/{stone}/{iron}',
    lineMerchants: '{n} handelaren',
    invalidSetting: 'Geen geldige waarde: de vorige blijft staan.',
    warnings: 'Waarschuwingen',
    enterHint: 'Tip: houd Enter ingedrukt om de kaarten een voor een te versturen.',
  },
};

// The game's market picks the language: Dutch on tribalwars.nl, English everywhere else.
const i18n = createI18n({ tables: STRINGS, marketToLang: { nl: 'nl' } });

export const { resolveLang } = i18n;

/**
 * A translator: the script's own labels, then the shared ones; each in `lang`, else English.
 * @param {string} lang @param {Record<string, Record<string, string>>} [own]  the script's labels per language
 * @returns {(key: string) => string}
 */
export const makeTranslator = (lang, own = {}) => {
  const shared = i18n.makeTranslator(lang);
  const mine = own[lang] ?? {};
  const mineEn = own.en ?? {};
  return (key) => mine[key] ?? (shared(key) !== key ? shared(key) : mineEn[key] ?? key);
};

export { fill };

/**
 * A counted label: `key` with `{n}` filled, or its `keyOne` variant for exactly 1.
 * @param {(key: string) => string} t @param {string} key @param {number} n
 * @param {Record<string, string | number>} [vars]
 */
export const plural = (t, key, n, vars = {}) => fill(t(n === 1 ? `${key}One` : key), { n: fmt(n), ...vars });
