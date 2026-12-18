// tw-tracker-link/bootstrap.js, the entry point of TW Tracker Link. One quickbar click
// opens the matching tw-tracker page in a new tab. No requests, no storage, no settings and no
// text of its own (so nothing to translate). It does not call ScriptAPI.register either:
// that POSTs to the game server, and this script makes no requests at all.

import * as tw from './adapter/tw.js';
import { targetUrl } from './core/target-url.js';

const url = targetUrl(tw.game(), tw.search());
if (url) tw.openTab(url);
