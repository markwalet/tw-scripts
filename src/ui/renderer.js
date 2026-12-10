// ui/renderer.js — the one place the look is picked (DESIGN.md §7): native, TW's own
// parchment look. Everything imports the Renderer from here.
//
// The Renderer contract (all timing logic stays in controllers; renderers only paint
// and report input via handlers):
//
//   mount(rootEl, { t, initialValues:{date,time,ms,remember}, handlers })
//   renderBar({ percent, state, targetPct, clockText })           // state: waiting|ready|late|idle
//   renderSendTime({ sendText, tooLate })
//   reflectInputs({ date, time, ms, remember })                   // any subset
//   cue({ kind })                                                 // enter-green|send
//   styleIncomingSendCell(cellEl, { sendEndtime })
//   mountSettings(rootEl, { schema, values, onChange })
//   destroy()
//
//   handlers: onArrivalInput({date,time,ms}), onPaste(text, current{date,time,ms}),
//             onRememberToggle(bool), onOpenSettings()

export { Renderer } from './renderers/native.js';
