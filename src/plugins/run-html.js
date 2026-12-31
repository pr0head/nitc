// Parts of the linking's panel as HTML text: the question about a throw, and what stands in place
// of the steps when there are none. No DOM here; names are the players' and are escaped.
import { esc } from '../ui/esc.js';
import { PHOTO_TIP } from '../ui/photo-reward.js';
import { pauseHtml } from './pause-line.js';
import { quoted } from './plan-steps.js';

export const btn = (act, text, more = '') => `<button type="button" class="ui-btn" data-act="${act}"${more}>${esc(text)}</button>`;

// throw e, marked by the player, that the map goes on not to show
// foreign: another faction's link is seen in its place
export const askHtml = (e, foreign = false) => `<div class="lr-ask" role="status"><p>${esc(foreign ? `Линк на ${quoted(e.to)}: на карте там чужой линк. Кинули свой?` : `Линк на ${quoted(e.to)} не виден на карте. Кинули?`)}</p>` +
  `<div class="pg-row">${btn('yes', 'Да, линк есть', ` data-e="${esc(e.id)}"`)}${btn('no', 'Нет, снять отметку', ` data-e="${esc(e.id)}"`)}</div></div>`;

// What came of what was asked for: a text, or a pause ({lead: what for, why, until}). Beside a lead
// the pause is .lr-held: it goes while the line of the check has the same
export const sayHtml = (what, bad = false) => {
  const cls = bad ? 'pg-warn' : 'lr-note';
  if (typeof what === 'string') return `<p class="${cls}" role="status">${esc(what)}</p>`;
  return what.lead ? `<p class="${cls}" role="status">${esc(what.lead)}<span class="lr-held">. ${pauseHtml(what)}</span></p>` : `<p class="${cls}" role="status">${pauseHtml(what)}</p>`;
};

// A new photo of the step's portal: up to the player, it is no task of the plan and isn't counted
export const photoHtml = (key, sent) => `<button type="button" class="lr-do lr-photo${sent ? ' hand' : ''}" data-act="photo" data-p="${esc(key)}" aria-pressed="${sent}" title="${esc(PHOTO_TIP)}">` +
  `<span class="lr-tick">${sent ? '✓' : ''}</span><span class="lr-what"><span>📷 Сделать новое фото <small>по желанию, +500 AP</small></span></span></button>`;

export const emptyHtml = () => '<div class="plan-empty"><p>В плане пока нет линков.</p><button type="button" class="ui-btn">К рисунку</button></div>';
export const brokenHtml = () => '<div class="plan-empty" role="alert"><p>Не получилось посчитать шаги. План и отметки на месте.</p><div class="pg-row">' +
  '<button type="button" class="ui-btn" data-broken="again">Посчитать ещё раз</button><button type="button" class="ui-btn">К рисунку</button></div></div>';
// the steps are being counted; seen only if it takes long enough
export const waitHtml = () => '<div class="plan-empty plan-waits" role="status"><p>Считаю план…</p></div>';
