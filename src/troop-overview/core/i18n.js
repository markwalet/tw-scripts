// troop-overview/core/i18n.js — the Troop Overview's UI labels (English only for now; a
// language is only a table entry). Unit names come from the game itself (translated).

import { createI18n } from '../../shared/i18n.js';

export { fill } from '../../shared/i18n.js';

const STRINGS = {
  en: {
    scriptName: 'Troop Overview',
    loading: 'Reading your troops…',
    noPremium: 'This script needs a premium account: it reads the premium troop overview.',
    failed: 'Something went wrong while reading your troops.',
    refresh: 'Refresh',
    readAt: '{villages} villages · read at {time}',
    pop: 'Pop.',
    popTitle: 'Population (farm space)',
    rowHome: 'At home',
    rowAway: 'Supporting',
    rowMoving: 'In transit',
    rowTotal: 'Total',
    rowReceived: 'Support received',
    rowHomeTitle: 'Your own troops in your villages',
    rowAwayTitle: 'Your own troops standing in other villages',
    rowMovingTitle: 'Your own troops on the way (attacks, support, returning)',
    rowReceivedTitle: 'Troops of others (and of your other villages) standing in your villages',
    tabOut: 'My support ({n})',
    tabIn: 'Support in my villages ({n})',
    groupBy: 'Group by',
    byPlayer: 'Player',
    byTribe: 'Tribe',
    byVillage: 'Village',
    byOwnOut: 'Sent from',
    byOwnIn: 'Standing in',
    unit: 'Unit',
    anyUnit: 'All units',
    search: 'Search player, tribe, village, x|y…',
    found: '{groups} groups · {stacks} stacks · {pop} pop.',
    ownVillages: 'Your own villages',
    noTribe: 'No tribe',
    villagesN: '{n} villages',
    villagesOne: '1 village',
    fields: '{n} fields',
    nothing: 'Nothing matches.',
    none: 'No support here.',
    showMore: 'Show {n} more',
  },
};

const i18n = createI18n({ tables: STRINGS, marketToLang: {} });
export const { resolveLang, makeTranslator } = i18n;
