// System assistants: every enabled account has one Bot named 「系统助手」 that answers how RokBot is
// used from the help center's knowledge base (help-center.mjs) and points people to the feedback
// window when it finds nothing. Only it has the search_help tool (host/runtime/system-assistant.mjs).
//
// It exists only while the help center is configured (ROKBOT_HELP_API_URL, ROKBOT_HELP_HOST_ID and
// ROKBOT_HELP_SECRET). The Host checks on start, every ten minutes and right after an account is
// created; one that is missing is made again. It is made like an expert's copy: the owner is on
// record first, then the sharing importer creates it; a failed import leaves nothing behind.
//
// Nobody can delete it or change its name, title or duties: every delete and profile path refuses
// (guardRpc here for the device and App Intent routes, the runtime guard for everything else),
// reading the map this service keeps in <dataDir>/system-assistants.json. The map is written here
// only, after the Bot exists, so a rollback of a half made one is never refused.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { HttpError } from './security.mjs';
import { normalizeRecipe, shareDigest } from './sharing-package.mjs';
import { JsonStore } from './storage.mjs';
import {
  SYSTEM_ASSISTANT_DELETE_REFUSAL, SYSTEM_ASSISTANT_EDIT_REFUSAL, SYSTEM_ASSISTANT_FILE, SYSTEM_ASSISTANT_PROFILE,
  changesSystemAssistantProfile, systemAssistantIdsOf, systemAssistantProfileOutdated,
} from './system-assistant-profile.mjs';

export const SYSTEM_ASSISTANT_INTERVAL_MS = 10 * 60_000;
// After the refusal has reached the interface, so the roster event is the last word.
const RESTORE_DELAY_MS = 300;
const AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** The recipe every system assistant is made from: the fixed profile and nothing else. */
export function systemAssistantRecipe() {
  return normalizeRecipe({ profile: { ...SYSTEM_ASSISTANT_PROFILE }, memory: [], skills: [], routines: [], plugins: [] });
}

export class SystemAssistants {
  /**
   * enabled() says whether the help center is configured; users() lists the accounts
   * ({ id, tenantId, disabled }); hostCall reaches the runtime; assign(agentId, user) records the
   * owner before the Bot exists and release(agentId) takes that back.
   */
  constructor({ dataDir, hostCall, users, enabled, assign = async () => {}, release = async () => {},
    log = message => console.warn(`[system-assistant] ${message}`), intervalMs = SYSTEM_ASSISTANT_INTERVAL_MS }) {
    Object.assign(this, { hostCall, users, enabled, assign, release, log, intervalMs });
    this.store = new JsonStore(join(dataDir, SYSTEM_ASSISTANT_FILE), { version: 1, users: {} });
    this.running = null;
    this.again = false;
  }
  async load() { await this.store.load(); return this; }

  /** Agent ids of every system assistant on record. */
  ids() { return systemAssistantIdsOf(this.store.value); }
  has(agentId) { return typeof agentId === 'string' && this.ids().has(agentId); }
  agentFor(userId) { return this.store.value.users?.[userId]?.agentId ?? null; }

  /**
   * Throws for a device or App Intent call that would delete a system assistant or change its
   * fixed profile. `input` is the call's JSON body.
   *
   * The interface renames or removes the Bot before the Host answers and keeps that when the call
   * fails, so right after the refusal the fixed profile is saved again: the roster event that
   * follows puts the true name (and a Bot taken off the list) back.
   */
  guardRpc(method, input) {
    const ids = this.ids();
    if (ids.size === 0) return;
    const refuse = (agentIds, message) => {
      const timer = setTimeout(() => void this.restore(agentIds), RESTORE_DELAY_MS);
      timer.unref?.();
      throw new HttpError(403, message);
    };
    if (method === 'deleteAgents' && Array.isArray(input?.ids) && input.ids.some(id => ids.has(id)))
      refuse(input.ids.filter(id => ids.has(id)), SYSTEM_ASSISTANT_DELETE_REFUSAL);
    if (method === 'deleteAgent' && ids.has(input?.id)) refuse([input.id], SYSTEM_ASSISTANT_DELETE_REFUSAL);
    if (method === 'updateAgent' && ids.has(input?.id) && changesSystemAssistantProfile(input?.profile))
      refuse([input.id], SYSTEM_ASSISTANT_EDIT_REFUSAL);
  }

  /** Save the fixed profile again; the runtime lets an unchanged profile through and sends the roster. */
  async restore(agentIds) {
    for (const id of agentIds) {
      await this.hostCall('updateAgent', { id, profile: { ...SYSTEM_ASSISTANT_PROFILE } })
        .catch(error => this.log(`could not restore ${id}: ${error?.message ?? error}`));
    }
  }

  /**
   * Take an account's assistant off the record before its Bots are removed (account deleted or
   * its data cleared), so the runtime lets the removal through. The next check makes a new one
   * for an account that is still there.
   */
  async forget(userId) {
    // A check in progress could make one again right after; let it finish first.
    await this.running?.catch?.(() => {});
    if (!this.store.value.users?.[userId]) return;
    await this.store.mutate(state => { delete state.users[userId]; });
  }

  start() {
    if (this.timer) return;
    void this.reconcile();
    this.timer = setInterval(() => void this.reconcile(), this.intervalMs);
    this.timer.unref?.();
  }
  stop() { clearInterval(this.timer); clearTimeout(this.retry); this.timer = null; this.retry = null; }

  /** One check at a time; a request during a check runs one more check after it. */
  reconcile() {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      try {
        do { this.again = false; await this.#reconcileOnce(); } while (this.again);
      } catch (error) {
        this.log(`check failed: ${error?.message ?? error}`);
        // Usually the runtime is still starting; try again soon rather than in ten minutes.
        if (this.timer && !this.retry) {
          this.retry = setTimeout(() => { this.retry = null; void this.reconcile(); }, 60_000);
          this.retry.unref?.();
        }
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  async #reconcileOnce() {
    if (!this.enabled()) return;
    const rows = await this.hostCall('listAgents', {});
    const list = (Array.isArray(rows) ? rows : rows?.agents ?? []).filter(agent => AGENT_ID.test(agent?.id ?? ''));
    const present = new Set(list.map(agent => agent.id));
    const everyone = (this.users() ?? []).filter(user => user && typeof user.id === 'string');
    const accounts = everyone.filter(user => !user.disabled);
    const known = new Set(everyone.map(user => user.id));
    // An account that is gone took its Bots with it (purgeUserBotData); a disabled one keeps its own.
    const gone = Object.keys(this.store.value.users ?? {}).filter(userId => !known.has(userId));
    if (gone.length) await this.store.mutate(state => { for (const userId of gone) delete state.users[userId]; });
    for (const user of accounts) {
      const agentId = this.agentFor(user.id);
      if (agentId && present.has(agentId)) {
        // Made by an older version (another description): save today's fixed profile over it. The
        // guards compare with today's profile, so this save is not a change to them.
        if (systemAssistantProfileOutdated(list.find(agent => agent.id === agentId))) {
          await this.hostCall('updateAgent', { id: agentId, profile: { ...SYSTEM_ASSISTANT_PROFILE } })
            .then(() => this.log(`updated the profile of ${agentId}`))
            .catch(error => this.log(`could not update ${agentId}: ${error?.message ?? error}`));
        }
        continue;
      }
      try {
        await this.#create(user, agentId);
      } catch (error) {
        this.log(`could not make one for ${user.id}: ${error?.message ?? error}`);
      }
    }
  }

  async #create(user, previous) {
    const recipe = systemAssistantRecipe(), agentId = randomUUID();
    let imported;
    try {
      // The owner is recorded first: a Bot without one would show up in the Host owner's list.
      await this.assign(agentId, user);
      imported = await this.hostCall('importLocalSharedBot', { agentId, recipe,
        digest: shareDigest({ schemaVersion: 1, kind: 'bot', content: recipe }) });
    } catch (error) {
      await this.hostCall('deleteAgents', { ids: [agentId] }).catch(() => {});
      await Promise.resolve(this.release(agentId)).catch(() => {});
      throw error;
    }
    const id = imported?.agent?.id ?? agentId;
    await this.store.mutate(state => { state.users[user.id] = { agentId: id, createdAt: new Date().toISOString() }; });
    // The one it replaces is gone from the core; its owner record goes too.
    if (previous && previous !== id) await Promise.resolve(this.release(previous)).catch(() => {});
    this.log(`made ${id} for ${user.id}`);
    return id;
  }
}
