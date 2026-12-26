// Help for getting started: the "finish setting up" card, how the app works, and finding the trip file.
import { h, icon, isIOS, isStandalone } from './util.js';
import { S, planAll, liveDocs, saveSettings, rerender, go } from './store.js';
import { cardHead, count, iconChip, btn, openSheet } from './ui.js';
import { addDocuments } from './documents.js';
import { setupSheet } from './syncui.js';

const step = (n, title, ...text) => h('li', { class: 'step' }, h('span', { class: 'step-n' }, String(n)), h('div', null, h('div', { class: 'row-title' }, title), h('div', { class: 'row-sub' }, text)));
const about = (name, tone, title, text) => h('li', { class: 'step' }, iconChip(name, tone, 18), h('div', null, h('div', { class: 'row-title' }, title), h('div', { class: 'row-sub' }, text)));

/** What each part of the app is for. */
export function guideSheet() {
  openSheet('How Trip Hub works', [
    h('ul', { class: 'steps guide' },
      about('today', 'blue', 'Today', 'What is on now and next, today’s checklist and today’s spending. Before the trip it counts the days and shows what is left to get ready.'),
      about('plan', 'green', 'Plan', 'One page for each day. "Add" puts one plan in. Tap the pencil beside a plan to change or remove it, and tap its circle once you have done it. "Review" shows what you did and what you missed.'),
      about('edit', 'blue', 'Edit the whole day', 'Under each day’s plan. The day opens as plain text, one line for each plan: type over it, dictate it ("one dot breakfast, two dot castle at 10"), paste it, or read it from a photo of a printed plan. You see how the day will look before you save.'),
      about('edit', 'slate', 'The pencil', 'Anything with a pencil beside it can be changed or removed: plans, checklist items, hotels. Bookings and the budget open for changes when you tap them.'),
      about('lists', 'violet', 'Lists', 'Things to do before you go, packing, and a checklist for each day.'),
      about('case', 'amber', 'Suitcases and bags', 'In Lists, under Packing. Add a bag, then say, type or paste what you put in it and where: "left side: 3 shirts, jeans". Paste a longer list later and the bag is updated, with nothing added twice. Tap a place in the open case to see only what is there. Search finds which bag a thing is in.'),
      about('docs', 'amber', 'Docs', 'Your bookings with their reference numbers, and tickets or confirmations saved so they open with no signal. With sync on they reach the other phone too, except anything filed under Passports & visa.'),
      about('money', 'pink', 'Money', 'Scan a receipt or type an expense. Totals show in pounds and rupees, and it works out who owes whom.'),
      about('cash', 'green', 'Cash in hand', 'On the Money screen. Enter the cash each of you carries; paying an expense in cash takes it off. Add more after a cash machine, hand cash to each other, or count it to correct the figure.'),
      about('plus', 'blue', 'The + button', 'Adds a receipt, an expense, a plan, a checklist item, a file or a booking from any screen.'),
      about('mic', 'blue', 'Tell Trip Hub', 'Type a few words, or tap the microphone on the keyboard and say them: "done Westminster Abbey", "spent 12 pounds on lunch", "add dinner at 7 tomorrow". It shows what it understood and waits for your tap.'),
      about('search', 'slate', 'Search, top right', 'Finds an expense, a file or a booking by name, place, amount, date, reference or who paid. It also looks through the plan and the checklists.'),
      about('settings', 'slate', 'The round button, top right', 'Settings, phone sync and app updates. Its dot is green when both phones are up to date.')),
    h('div', { class: 'notice flat' }, iconChip('shield', 'green', 18), h('div', { class: 'grow' }, 'Everything is kept on this phone, so it all works with no internet. Sync catches up when you are back online.')),
  ]);
}

/** For when the trip file does not show in the phone's file picker. */
export function fileHelpSheet() {
  openSheet('Finding your trip file', [
    h('ol', { class: 'steps' },
      step(1, 'Tap "Load my trip file", then Choose File', 'If the phone offers Photo Library, Take Photo or Choose File, pick Choose File.'),
      step(2, 'Tap Browse, then iCloud Drive', 'The picker often opens on Recents, which will not show the file. Browse is at the bottom of the picker. If you see "On My iPhone", tap the back arrow at the top until iCloud Drive is listed.'),
      step(3, 'Open your trip folder, then "Trip Hub"', 'Choose the file whose name ends in .trip.json. A small cloud beside it only means it will download first.')),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Still not there?'),
      h('ul', { class: 'steps' },
        about('info', 'slate', 'Check iCloud Drive on the phone', 'In the phone’s Settings, tap your name, iCloud, then iCloud Drive, and switch it on. It must be the same Apple Account as the computer that holds the folder.'),
        about('share', 'blue', 'Send the file to the phone', 'On the computer, share the file by AirDrop. On the phone choose Save to Files, then pick it here from Recents.'),
        about('refresh', 'green', 'Or load it on the computer', 'Open Trip Hub in the computer’s browser and load the file there. Turn on sync there with this phone’s setup code, and the trip arrives on every phone that syncs.'))),
  ]);
}

function homeScreenSheet() {
  openSheet('Add to the Home Screen', [
    h('ol', { class: 'steps' },
      step(1, 'Open this page in Safari', 'It has to be Safari for the next step to appear.'),
      step(2, 'Tap the Share button', 'The square with an arrow pointing up.'),
      step(3, 'Choose Add to Home Screen', 'Then open Trip Hub from its new icon.')),
    h('div', { class: 'notice flat' }, iconChip('info', 'amber', 18), h('div', { class: 'grow' }, 'The Home Screen app keeps its own storage. Set up the trip and sync there, not in the Safari tab.')),
  ]);
}

/** A short list on the Today screen of what is left to set up. Goes away once everything is done. */
export function setupCard() {
  if (S.settings.hideSetup) return null;
  const steps = [
    isIOS() ? { done: isStandalone(), icon: 'phone', tone: 'blue', title: 'Add Trip Hub to the Home Screen', sub: 'It then opens like an app and keeps its data.', run: homeScreenSheet } : null,
    { done: planAll().length > 0, icon: 'plan', tone: 'green', title: 'Build the plan', sub: 'Add what you want to do each day.', run: () => go('plan') },
    { done: S.sync.on, icon: 'refresh', tone: 'violet', title: 'Turn on phone sync', sub: 'Each phone then updates the other on its own.', run: () => setupSheet() },
    { done: liveDocs().length > 0, icon: 'clip', tone: 'amber', title: 'Add tickets and confirmations', sub: 'They open with no signal, on both phones when sync is on.', run: () => addDocuments({}) },
  ].filter(Boolean);
  const left = steps.filter((s) => !s.done);
  if (!left.length) return null;
  const hide = async () => { S.settings.hideSetup = true; await saveSettings(); rerender(); };
  return h('section', { class: 'card setup' },
    cardHead('Finish setting up', count(`${steps.length - left.length} of ${steps.length}`)),
    h('ul', { class: 'rows' }, steps.map((s) => h('li', null, h('button', { type: 'button', class: 'rowitem' + (s.done ? ' is-done' : ''), onclick: s.run },
      s.done ? iconChip('check', 'green', 18) : iconChip(s.icon, s.tone, 18),
      h('div', { class: 'grow' }, h('div', { class: 'row-title' }, s.title), h('div', { class: 'row-sub' }, s.done ? 'Done' : s.sub)),
      h('span', { class: 'chev' }, icon('right', 18)))))),
    h('div', { class: 'row gap' }, btn('How Trip Hub works', guideSheet, 'soft grow', 'info'), btn('Hide', hide, 'soft')));
}
