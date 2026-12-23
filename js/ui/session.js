/* session.js: which closet this browser is looking at, local or synced. */
import { toast, ask } from './dom.js?v=5';
import { load, plan, changed, goToUpcoming, weekKeys, state } from './state.js?v=5';

const FLAG = 'workweek-signing-in';
export const markSigningIn = on => {
  try { on ? sessionStorage.setItem(FLAG, '1') : sessionStorage.removeItem(FLAG); } catch (e) {}
};
export const wasSigningIn = () => { try { return sessionStorage.getItem(FLAG) === '1'; } catch (e) { return false; } };

export async function reload() {
  await load();
  if (!weekKeys().includes(state.day)) goToUpcoming();
  plan();
  changed();
}

let migrating = null;

/** `migrate` settles this browser's own closet against the cloud's; skipped
    when resuming a session, so people are not asked on every visit. */
export async function becomeCloud({ migrate }) {
  Store.useCloud();
  if (migrate) {
    try { await (migrating = migrating || settle()); } catch (err) {
      console.error(err);
      toast('Could not move your closet to the cloud. Try signing in again.', 5000);
    }
  }
  migrating = null;
  markSigningIn(false);
  await reload();
}

/** Merging two closets would duplicate every shirt, so one side has to win. */
async function settle() {
  const cloudEmpty = Cloud.isEmpty();
  if (!(await DB.getItems()).length) return;
  if (cloudEmpty) {
    toast('Uploading your closet…', 8000);
    await Cloud.uploadLocal();
    toast('Uploaded. Sign in on your other devices to see it there.');
    return;
  }
  const keepCloud = await ask({
    title: 'Two closets found',
    body: 'There is one in the cloud and a different one saved in this browser. Which do you want to use?',
    yes: 'Use the cloud one', no: 'Replace it with this one'
  });
  if (keepCloud) return;
  const sure = await ask({
    title: 'Replace the cloud closet?', body: 'Everything in the cloud is deleted and swapped for what is in this browser.',
    yes: 'Replace it', no: 'Keep the cloud one', danger: true
  });
  if (!sure) return;
  toast('Replacing the cloud closet…', 8000);
  await Cloud.importAll(await DB.exportAll());
  toast('Cloud closet replaced.');
}
