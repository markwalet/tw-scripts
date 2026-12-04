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
    rowOwnVillages: 'In your other villages',
    rowOthers: 'Supporting others',
    rowMoving: 'In transit',
    rowTotal: 'Total',
    rowReceived: 'Received from others',
    rowHomeTitle: 'Your own troops in the village they belong to',
    rowOwnVillagesTitle: 'Your own troops supporting another one of your villages (counted once)',
    rowOthersTitle: 'Your own troops supporting villages of other players',
    rowMovingTitle: 'Your own troops on the way (attacks, support, returning)',
    rowTotalTitle: 'The four rows above added up: every unit once',
    rowReceivedTitle: 'Support from other players standing in your villages (not in your total)',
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
    found: '{groups} groups · {villages} villages · {pop} pop.',
    fromVillagesOne: 'from 1 village',
    fromVillagesN: 'from {n} villages',
    recallAll: '{action} all',
    recallAllShown: '{action} all shown ({villages} villages)',
    recallAllShownSure: 'Sure? Click again: {action} {villages} villages',
    recallTitle: 'One request: {villages} villages, {stacks} stacks',
    recalled: '{action}: {villages} villages ({stacks} stacks)',
    recallFailed_http: 'The game did not answer. Nothing is retried: press Refresh to see what happened.',
    recallFailed_still: 'The game still lists some of them. Press Refresh to see what happened.',
    recallFailed_unknown: 'Unexpected answer from the game (bot protection?). Check the game, then press Refresh.',
    recallFailed_game: 'The game refused the request.',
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
