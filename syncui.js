// The Settings card for sync, and the forms for turning it on, pairing the other phone and turning it off.
import { h, icon, toast, fmtBytes } from './util.js';
import { S, rerender, go, liveDocs, docState, fileCounts } from './store.js';
import { card, cardHead, btn, field, segmented, iconChip, pill, openSheet, askConfirm, actionRow } from './ui.js';
import { connect, connectWithCode, runSync, disconnect, setupCode, syncSummary, syncRepo, fileTrouble } from './sync.js';
import { REPO_FOLDERS, FILE_ROOT, PRIVATE_FOLDER, MAX_FILE_BYTES } from './synccore.js';
import { importFromPicker, exportBackup } from './data.js';

// When the app is served from GitHub Pages, the account name is in the address, so the form can
// suggest the storage repository without any name being written into the app itself.
const owner = () => (location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '');
const defaultRepo = () => (owner() ? `${owner()}/trip-hub-data` : '');

/** GitHub's "new token" page, with the name, lifetime and permission already filled in. */
function tokenLink() {
  const q = new URLSearchParams({
    name: 'Trip Hub sync',
    description: 'Lets the Trip Hub app keep two phones in sync. Give it Contents: Read and write, on the trip-hub-data repository only.',
    expires_in: '180',
    contents: 'write',
  });
  if (owner()) q.set('target_name', owner());
  return 'https://github.com/settings/personal-access-tokens/new?' + q;
}

const step = (n, title, ...text) => h('li', { class: 'step' }, h('span', { class: 'step-n' }, String(n)), h('div', null, h('div', { class: 'row-title' }, title), h('div', { class: 'row-sub' }, text)));

export function syncCard() {
  const s = S.sync;
  const byFile = [
    h('div', { class: 'eyebrow sub' }, s.on ? 'With no internet' : 'Without sync'),
    h('ul', { class: 'rows' },
      actionRow('upload', 'slate', 'Send my changes as a file', 'For AirDrop or WhatsApp.', () => exportBackup(false)),
      actionRow('download', 'slate', 'Add changes from a file', 'The newest change wins, item by item.', importFromPicker)),
  ];
  if (!s.on) {
    return card(cardHead('Phone sync'),
      h('p', { class: 'muted small' }, 'Turn this on and each phone updates the other on its own, a few seconds after any change.'),
      btn('Set up sync', () => setupSheet(), 'primary wide', 'refresh'),
      byFile);
  }
  const fc = fileCounts();
  const tone = s.state === 'error' ? 'red' : s.pending || s.state === 'offline' || s.state === 'waiting' || fc.sending || fc.arriving ? 'amber' : 'green';
  const label = tone === 'red' ? 'Needs attention' : tone === 'amber' ? 'Waiting' : 'On';
  const trouble = fileTrouble();
  return card(cardHead('Phone sync', pill(label, tone === 'green' ? 'good' : tone === 'red' ? 'bad' : 'warn')),
    h('div', { class: 'sync-status' }, h('span', { class: 'sync-dot ' + tone, 'aria-hidden': 'true' }), h('p', { class: 'small', 'aria-live': 'polite' }, syncSummary())),
    trouble ? h('p', { class: 'small form-error' }, trouble) : null,
    s.kind === 'key' ? btn('Use this phone’s data instead', replaceStored, 'soft wide', 'upload') : null,
    s.kind === 'auth' || s.kind === 'forbidden' || s.kind === 'missing' ? btn('Enter a new access token', () => setupSheet(), 'soft wide', 'edit') : null,
    h('ul', { class: 'rows' },
      actionRow('refresh', 'green', 'Sync now', '', async () => { const ok = await runSync({ manual: true }); toast(ok ? 'Up to date' : 'Could not sync just now'); }),
      actionRow('docs', 'violet', 'Where your files are kept', `${fc.synced} synced${fc.sending ? `, ${fc.sending} waiting to send` : ''}${fc.arriving + fc.waiting ? `, ${fc.arriving + fc.waiting} still to arrive` : ''}. See the folders and check they are locked.`, storageSheet),
      actionRow('people', 'blue', 'Set up the other phone', 'Give it this phone’s setup code.', () => shareSheet()),
      actionRow('close', 'slate', 'Turn off sync on this phone', 'Nothing is deleted.', turnOff)),
    byFile);
}

async function turnOff() {
  if (!(await askConfirm('Turn off sync on this phone?', 'Your data stays on this phone and in the stored copy. The other phone keeps syncing.', 'Turn off'))) return;
  await disconnect();
  rerender();
  toast('Sync is off on this phone');
}

async function replaceStored() {
  if (!(await askConfirm('Use this phone’s data?', 'The stored copy was locked with a different setup code, so this phone cannot read it. Replacing it sends this phone’s data instead. The other phone will then need this phone’s setup code.', 'Replace', true))) return;
  const ok = await runSync({ replace: true, manual: true });
  rerender();
  toast(ok ? 'The stored copy now holds this phone’s data' : 'Could not replace it just now');
}

/** tab: 'new' for the first phone, 'code' for a phone joining with a setup code. */
export function setupSheet({ tab = 'new' } = {}) {
  const f = { tab, code: '', repo: S.sync.repo || defaultRepo(), token: '' };
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });

  const codeBox = h('textarea', { class: 'input mono', rows: '4', placeholder: 'TRIPHUB1.…', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Setup code', oninput: (e) => { f.code = e.target.value; } });
  const codePane = h('div', { class: 'pane' },
    h('p', { class: 'muted small' }, 'On the phone that already syncs, open Settings and choose "Set up the other phone". Paste the code it gives you here.'),
    codeBox,
    btn('Paste', async () => { try { const t = await navigator.clipboard.readText(); codeBox.value = t; f.code = t; } catch { toast('Press and hold in the box, then choose Paste'); } }, 'soft wide', 'copy'));

  const repoInput = h('input', { class: 'input mono', value: f.repo, placeholder: 'your-name/trip-hub-data', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', oninput: (e) => { f.repo = e.target.value; } });
  const tokenInput = h('input', { class: 'input mono', value: '', placeholder: 'github_pat_…', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', oninput: (e) => { f.token = e.target.value; } });
  const newPane = h('div', { class: 'pane' },
    h('ol', { class: 'steps' },
      step(1, 'Create an access token on GitHub', 'It lets the app write to one private repository and nothing else. ',
        h('a', { class: 'link inline', href: tokenLink(), target: '_blank', rel: 'noopener noreferrer' }, 'Open GitHub’s token page')),
      step(2, 'Choose what it can reach', 'Under Repository access pick "Only select repositories" and choose trip-hub-data. Under Permissions, Contents must say "Read and write".'),
      step(3, 'Paste the token below', 'GitHub shows it once, so copy it before leaving the page.')),
    field('Storage repository', repoInput),
    field('Access token', tokenInput, 'Kept only on this phone. It is never included in backups.'));

  const show = () => { codePane.hidden = f.tab !== 'code'; newPane.hidden = f.tab !== 'new'; error.hidden = true; };
  const connectBtn = btn('Turn on sync', async () => {
    error.hidden = true;
    connectBtn.disabled = true;
    connectBtn.textContent = 'Connecting…';
    try {
      const ok = f.tab === 'code' ? await connectWithCode(f.code) : await connect({ repo: f.repo, token: f.token });
      s.close();
      if (ok && f.tab === 'new') { rerender(); shareSheet(true); }
      else if (ok) { rerender(); toast('Sync is on'); }
      else { go('settings'); toast(S.sync.message || 'Sync is set up, but the first check did not finish'); }
    } catch (err) {
      error.textContent = err?.kind === 'network' ? 'No connection. Check the internet and try again.' : (err?.message || 'Could not connect.');
      error.hidden = false;
    } finally {
      connectBtn.disabled = false;
      connectBtn.textContent = 'Turn on sync';
    }
  }, 'primary grow');

  const s = openSheet('Set up sync', [
    h('p', { class: 'muted small' }, `Both phones keep a locked copy of the plan, ticks, bookings and expenses in a private GitHub repository that you own. Tickets, confirmations and receipt photos are kept there too. Everything is encrypted on the phone before it is sent. Files under ${PRIVATE_FOLDER} are never sent.`),
    segmented([['new', 'First phone'], ['code', 'I have a setup code']], f.tab, (v) => { f.tab = v; show(); }),
    newPane, codePane, error,
  ], { footer: [connectBtn] });
  show();
}

/** Shows where the files are kept in the repository, folder by folder, and how to check they are locked. */
export function storageSheet() {
  const repo = syncRepo();
  if (!repo) { toast('Turn on sync first'); return; }
  const docs = liveDocs();
  const stored = docs.filter((d) => d.remote?.path);
  const web = `https://github.com/${repo}`;
  const link = (href, ...kids) => h('a', { class: 'link inline', href, target: '_blank', rel: 'noopener noreferrer' }, kids);
  const folders = Object.entries(REPO_FOLDERS).map(([name, dir]) => {
    const list = stored.filter((d) => d.remote.path.startsWith(`${FILE_ROOT}/${dir}/`));
    return h('li', { class: 'tree-folder' },
      h('div', { class: 'tree-line' }, icon('docs', 15), h('span', { class: 'mono' }, `${FILE_ROOT}/${dir}/`), h('span', { class: 'tree-note' }, `${name} · ${list.length}`)),
      list.length ? h('ul', { class: 'tree-files' }, list.map((d) => h('li', null,
        link(`${web}/blob/HEAD/${d.remote.path.split('/').map(encodeURIComponent).join('/')}`, h('span', { class: 'mono breakable' }, d.remote.path.split('/').pop())),
        h('span', { class: 'tree-note' }, `${d.name} · ${fmtBytes(d.remote.size || 0)} locked`)))) : null);
  });
  const waiting = docs.filter((d) => docState(d) === 'sending').length;
  const big = docs.filter((d) => docState(d) === 'big').length;
  const priv = docs.filter((d) => docState(d) === 'private').length;
  openSheet('Where your files are kept', [
    h('p', { class: 'muted small' }, 'In your private GitHub repository ', h('span', { class: 'mono' }, repo), '. Folder and file names are readable so you can find things. What is inside each file is locked on the phone before it is sent.'),
    h('ul', { class: 'tree' },
      h('li', { class: 'tree-folder' }, h('div', { class: 'tree-line' }, icon('file', 15), h('span', { class: 'mono' }, 'trip-hub-sync.json'), h('span', { class: 'tree-note' }, 'Plan, ticks, bookings, expenses'))),
      folders),
    waiting || big ? h('p', { class: 'muted small' }, [waiting ? `${waiting} ${waiting === 1 ? 'file is' : 'files are'} waiting to be sent.` : '', big ? ` ${big} ${big === 1 ? 'file is' : 'files are'} over ${Math.round(MAX_FILE_BYTES / 1048576)} MB and stay on the phone that added them.` : ''].join('').trim()) : null,
    h('div', { class: 'notice flat' }, iconChip('lock', 'slate', 18), h('div', { class: 'grow' }, `${PRIVATE_FOLDER}: never sent. ${priv ? `${priv} ${priv === 1 ? 'file stays' : 'files stay'} on this phone only.` : 'Anything you file there stays on the phone that added it.'}`)),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'How to check a file is locked'),
      h('ol', { class: 'steps' },
        step(1, 'Open the folder on GitHub', 'Sign in if asked. Only your account can see this repository.'),
        step(2, 'Tap any file ending in .enc', 'Its first line reads "TRIP HUB ENCRYPTED FILE v1". Below that is only scrambled letters, never the ticket or photo itself.'),
        step(3, 'Open the same file in Trip Hub', 'It opens normally here, because this phone holds the setup code that unlocks it.'))),
  ], { footer: [h('a', { class: 'btn primary grow', href: stored.length ? `${web}/tree/HEAD/${FILE_ROOT}` : web, target: '_blank', rel: 'noopener noreferrer' }, icon('docs', 19), stored.length ? 'Open the files folder on GitHub' : 'Open the repository on GitHub')] });
}

export function shareSheet(justTurnedOn = false) {
  const code = setupCode();
  if (!code) { toast('Turn on sync first'); return; }
  const copy = async () => { try { await navigator.clipboard.writeText(code); toast('Setup code copied'); } catch { toast('Could not copy on this phone'); } };
  const share = async () => { try { await navigator.share({ title: 'Trip Hub setup code', text: code }); } catch { /* cancelled */ } };
  openSheet(justTurnedOn ? 'Sync is on' : 'Set up the other phone', [
    justTurnedOn ? h('p', null, 'This phone now keeps the stored copy up to date. Next, give the other phone the setup code.') : null,
    h('ol', { class: 'steps' },
      step(1, 'Send the code', 'Use AirDrop or a private message.'),
      step(2, 'On the other phone', 'Open Trip Hub and choose "Join with a setup code", or go to Settings and Set up sync. Paste the code there.')),
    h('div', { class: 'notice flat' }, iconChip('lock', 'amber', 18), h('div', { class: 'grow' }, 'Treat the code like a password. Anyone who has it can read and change your trip data.')),
  ], { footer: [btn('Copy code', copy, 'soft grow', 'copy'), navigator.share ? btn('Share', share, 'primary grow', 'share') : null] });
}
