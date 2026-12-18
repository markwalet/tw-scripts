import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targetUrl } from '../../src/tw-tracker-link/core/target-url.js';

const game = { world: 'zz1', screen: 'overview', playerId: '848881234' };
const at = (/** @type {string} */ screen, /** @type {string} */ search, extra = {}) => targetUrl({ ...game, screen, ...extra }, search);
const T = 'https://tw-tracker.net/worlds/zz1';

test('profiles open the same player, tribe or village on tw-tracker', () => {
  assert.equal(at('info_player', '?village=123&screen=info_player&id=7001'), `${T}/players/7001?utm_source=quickbar`);
  assert.equal(at('info_ally', '?village=123&screen=info_ally&id=42'), `${T}/tribes/42?utm_source=quickbar`);
  assert.equal(at('info_village', '?village=123&screen=info_village&id=9876'), `${T}/villages/9876?utm_source=quickbar`);
});

test('the current village (&village=) is never taken for the profile id', () => {
  assert.equal(at('info_village', '?village=123&screen=info_village&id=456'), `${T}/villages/456?utm_source=quickbar`);
});

test('extra parameters (sitting, tabs, hash) do not change the target', () => {
  assert.equal(at('info_player', '?village=1&screen=info_player&mode=awards&id=7001&t=555'), `${T}/players/7001?utm_source=quickbar`);
});

test('the map opens the world map, without coordinates', () => {
  assert.equal(at('map', '?village=123&screen=map'), `${T}/map?utm_source=quickbar`);
  assert.equal(at('map', '?village=123&screen=map&x=500&y=500'), `${T}/map?utm_source=quickbar`);
});

test('any other screen opens the visitor\'s own player page', () => {
  for (const screen of ['overview', 'place', 'ally', 'overview_villages', 'report', 'main', 'settings']) {
    assert.equal(at(screen, `?village=123&screen=${screen}&id=99`), `${T}/players/848881234?utm_source=quickbar`, screen);
  }
});

test('a profile without a usable id falls back to the own player page', () => {
  for (const search of ['?screen=info_player', '?screen=info_player&id=', '?screen=info_player&id=abc', '?screen=info_player&id=0', '?screen=info_player&id=12a']) {
    assert.equal(at('info_player', search), `${T}/players/848881234?utm_source=quickbar`, search);
  }
});

test('only the three profile screens read &id=', () => {
  for (const screen of ['constructor', '__proto__', 'toString', 'info_command', 'info_member']) {
    assert.equal(at(screen, `?screen=${screen}&id=42`), `${T}/players/848881234?utm_source=quickbar`, screen);
  }
});

test('the screen comes from game_data, else from the URL', () => {
  assert.equal(targetUrl({ ...game, screen: undefined }, '?screen=info_ally&id=42'), `${T}/tribes/42?utm_source=quickbar`);
  assert.equal(targetUrl({ ...game, screen: 'info_ally' }, '?screen=overview&id=42'), `${T}/tribes/42?utm_source=quickbar`);
});

test('player id as a number works too', () => {
  assert.equal(at('overview', '', { playerId: 848881234 }), `${T}/players/848881234?utm_source=quickbar`);
});

test('every world code is used as is: classic, casual, speed, other markets, beta', () => {
  for (const world of ['en154', 'enc1', 'enp19', 'ens1', 'nl119', 'de261', 'zz1']) {
    assert.equal(at('map', '', { world }), `https://tw-tracker.net/worlds/${world}/map?utm_source=quickbar`, world);
  }
});

test('without an own player id: the world page', () => {
  assert.equal(at('overview', '', { playerId: undefined }), `${T}?utm_source=quickbar`);
  assert.equal(at('overview', '', { playerId: '0' }), `${T}?utm_source=quickbar`);
});

test('no or odd world code (not a game page): nothing to open', () => {
  for (const world of [undefined, null, '', 'zz1/../x', 'ZZ1', 'zz 1']) {
    assert.equal(at('map', '', { world }), null, String(world));
  }
});
