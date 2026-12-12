import { createAuditEntry } from '../../domain/entities/AuditEntry.js';
import { createMailLabelState } from '../../domain/entities/MailLabelState.js';
import { AppError } from '../../domain/errors.js';
import { REVIEW_LABEL, desiredLabels } from '../../domain/services/mailLabels.js';
import { normalizeActor } from '../services/MailChangeRecorder.js';
import { describeError } from '../services/errorDescription.js';

const CHUNK = 100;
/** Gmail system label whose removal "moves" a message out of the inbox (Gmail has no folders). */
const INBOX = 'INBOX';

/**
 * Pushes to Gmail the labels each letter should carry (participant label or Revisar, plus the printed label).
 * Moving out of the inbox is optional (`moveEnabled`) and independent: it never changes which labels are applied.
 * The exception is mail marked "No es una carta": it gets only the not-a-letter label and always leaves the inbox;
 * if the mark is undone it comes back to the inbox (the only case where a message is moved back).
 *
 * Idempotent: the local database decides what each message should have; `MailLabelState`
 * remembers what was applied, so a second run with no changes sends nothing. A failed
 * message keeps its previous state plus the error and is retried by the next run.
 * Authentication, permission and connection errors abort the run with a clear AppError.
 */
export class SyncMailLabelsUseCase {
  #letters;
  #participants;
  #printStatuses;
  #states;
  #labels;
  #audit;
  #clock;
  #idGenerator;
  #logger;
  #prefix;
  #printedLabel;
  #notLetterLabel;
  #moveEnabled;
  /** @type {Promise<unknown> | null} */
  #running = null;

  /**
   * @param {{
   *   letterStore: import('../ports/LetterStoreRepositoryPort.js').LetterStoreRepositoryPort,
   *   participantRepository: import('../ports/ParticipantRepositoryPort.js').ParticipantRepositoryPort,
   *   printStatusRepository: import('../ports/PrintStatusRepositoryPort.js').PrintStatusRepositoryPort,
   *   labelStateRepository: import('../ports/LabelStateRepositoryPort.js').LabelStateRepositoryPort,
   *   labelPort: import('../ports/MailLabelPort.js').MailLabelPort | null,
   *   auditLog: import('../ports/AuditLogRepositoryPort.js').AuditLogRepositoryPort,
   *   clock: import('../ports/ClockPort.js').ClockPort,
   *   idGenerator: () => string,
   *   logger: import('../ports/LoggerPort.js').LoggerPort,
   *   prefix: string,
   *   printedLabel: string,
   *   notLetterLabel?: string,
   *   moveEnabled?: boolean,
   * }} deps
   */
  constructor({ letterStore, participantRepository, printStatusRepository, labelStateRepository, labelPort, auditLog, clock, idGenerator, logger, prefix, printedLabel, notLetterLabel = '', moveEnabled = false }) {
    this.#letters = letterStore;
    this.#participants = participantRepository;
    this.#printStatuses = printStatusRepository;
    this.#states = labelStateRepository;
    this.#labels = labelPort;
    this.#audit = auditLog;
    this.#clock = clock;
    this.#idGenerator = idGenerator;
    this.#logger = logger;
    this.#prefix = prefix;
    this.#printedLabel = printedLabel;
    this.#notLetterLabel = notLetterLabel;
    this.#moveEnabled = moveEnabled;
  }

  get enabled() {
    return this.#labels !== null;
  }

  /** Label settings and a summary of the stored state (for the dashboard). */
  async status() {
    const states = await this.#states.findAll();
    const synced = states.map((s) => s.syncedAt?.getTime() ?? 0);
    return {
      enabled: this.enabled,
      participantPrefix: this.#prefix,
      printedLabel: this.#printedLabel,
      notLetterLabel: this.#notLetterLabel,
      moveEnabled: this.#moveEnabled,
      labeledMessages: states.filter((s) => s.labels.length > 0 || s.printed).length,
      withErrors: states.filter((s) => s.error).length,
      lastSyncedAt: synced.length > 0 && Math.max(...synced) > 0 ? new Date(Math.max(...synced)).toISOString() : null,
    };
  }

  /**
   * Serialized: concurrent calls wait for the running one (no duplicated Gmail calls).
   * @param {{ actor?: unknown, messageIds?: string[] | null, force?: boolean, reset?: boolean }} [input]
   */
  async execute(input = {}) {
    while (this.#running) await this.#running.catch(() => {});
    const run = this.#run(input);
    this.#running = run;
    try {
      return await run;
    } finally {
      this.#running = null;
    }
  }

  /**
   * Initializes the labels: deletes in Gmail every label managed by the app (the parent
   * label and its children, the printed label and any label recorded in the local state),
   * forgets the local state and applies everything again from the local database.
   * Use it when Gmail and the app disagree (e.g. a fresh install over an old mailbox).
   * @param {{ actor?: unknown }} [input]
   */
  async reset(input = {}) {
    return this.execute({ ...input, reset: true, force: true });
  }

  /** Names of the labels this app manages in Gmail (for the reset). */
  async #managedNames(labelPort, states) {
    const names = new Set([this.#printedLabel]);
    if (this.#notLetterLabel) names.add(this.#notLetterLabel);
    if (this.#prefix) names.add(this.#prefix);
    for (const state of states) {
      state.labels.forEach((name) => names.add(name));
      if (state.printedLabel) names.add(state.printedLabel);
    }
    if (typeof labelPort.listLabelNames === 'function') {
      const prefix = this.#prefix.toLowerCase();
      for (const name of await labelPort.listLabelNames()) {
        const lower = name.toLowerCase();
        if (prefix && (lower === prefix || lower.startsWith(`${prefix}/`))) names.add(name);
      }
    }
    // Children before parents.
    return [...names].sort((a, b) => b.length - a.length);
  }

  /**
   * @param {{ actor?: unknown, messageIds?: string[] | null, force?: boolean, reset?: boolean }} input
   */
  async #run({ actor, messageIds = null, force = false, reset = false }) {
    if (!this.#labels) throw new AppError('LABELS_DISABLED', 409);
    const labelPort = this.#labels;
    const who = normalizeActor(actor, 'sync');

    if (reset) {
      const names = await this.#managedNames(labelPort, await this.#states.findAll());
      if (typeof labelPort.deleteLabels === 'function') {
        const deleted = await labelPort.deleteLabels(names);
        this.#logger.info({ deleted: deleted.length }, 'Gmail labels removed before re-applying them');
      }
      await this.#states.deleteAll();
    }
    const only = messageIds ? new Set(messageIds) : null;

    const [allLetters, participants, printStatuses, states] = await Promise.all([
      this.#letters.findAll(),
      this.#participants.findAll(),
      this.#printStatuses.findAll(),
      this.#states.findAll(),
    ]);
    const participantsById = new Map(participants.map((p) => [p.id, p]));
    const printStatusById = new Map(printStatuses.map((s) => [s.participantId, s]));
    const stateById = new Map(states.map((s) => [s.messageId, s]));

    const summary = { checked: 0, applied: 0, unchanged: 0, failed: 0, deletedLabels: /** @type {string[]} */ ([]), errors: /** @type {Array<{ messageId: string, error: string }>} */ ([]) };
    /** @type {Array<{ letter: any, desired: { labels: string[], printed: boolean, archive: boolean }, archive: boolean, restore: boolean, change: import('../ports/MailLabelPort.js').LabelChange, added: string[], removed: string[] }>} */
    const pending = [];
    const allDesired = new Set([this.#printedLabel, REVIEW_LABEL, ...(this.#notLetterLabel ? [this.#notLetterLabel] : [])]);
    /** Label names removed from messages in this run (candidates to delete when nobody uses them). */
    const removedNames = new Set();
    /** @type {import('../../domain/entities/MailLabelState.js').MailLabelState[]} */
    const cleared = [];

    for (const letter of allLetters) {
      if (letter.deletedAt || (only && !only.has(letter.messageId))) continue;
      summary.checked += 1;
      const desired = desiredLabels({ letter, participantsById, printStatusById, prefix: this.#prefix, notLetterLabel: this.#notLetterLabel, moveEnabled: this.#moveEnabled });
      const state = stateById.get(letter.messageId) ?? null;
      const applied = new Set(state?.labels ?? []);
      for (const name of desired.labels) allDesired.add(name);
      const want = new Set(desired.labels);
      const add = [...want].filter((name) => force || !applied.has(name));
      const remove = [...applied].filter((name) => !want.has(name));
      // The printed label may have been renamed since it was applied: the old name is removed too.
      const printedApplied = state?.printed ? (state.printedLabel ?? this.#printedLabel) : null;
      if (desired.printed && (force || printedApplied !== this.#printedLabel)) add.push(this.#printedLabel);
      if (printedApplied && (!desired.printed || printedApplied !== this.#printedLabel)) remove.push(printedApplied);

      // Move out of the inbox once per message (a no-op in Gmail if it is already out). Never moved back.
      const archive = desired.archive && (force || !state?.archived);
      // The only exception: a letter whose "No es una carta" mark was undone comes back to the inbox.
      const restore = !desired.archive && Boolean(state?.archived) && applied.has(this.#notLetterLabel) && !want.has(this.#notLetterLabel);

      if (add.length === 0 && remove.length === 0 && !archive && !restore) {
        summary.unchanged += 1;
        // Nothing to send, but a stale error (or a first record) is brought up to date.
        if (state?.error) cleared.push(createMailLabelState({ ...state, error: null, updatedBy: who }));
        continue;
      }
      pending.push({ letter, desired, archive, restore, change: { messageId: letter.messageId, add: restore ? [...add, INBOX] : add, remove: archive ? [...remove, INBOX] : remove }, added: add, removed: remove });
    }

    if (cleared.length > 0) await this.#states.saveMany(cleared);

    for (let start = 0; start < pending.length; start += CHUNK) {
      const chunk = pending.slice(start, start + CHUNK);
      const results = await labelPort.applyChanges(chunk.map((item) => item.change));
      const resultById = new Map(results.map((r) => [r.messageId, r]));
      const now = this.#clock.now();
      const toSave = [];
      const entries = [];
      for (const item of chunk) {
        const id = item.letter.messageId;
        const previous = stateById.get(id) ?? null;
        const result = resultById.get(id);
        if (result?.ok) {
          summary.applied += 1;
          const saved = createMailLabelState({ messageId: id, labels: item.desired.labels, printed: item.desired.printed, archived: item.desired.archive || (item.restore ? false : (previous?.archived ?? false)), printedLabel: item.desired.printed ? this.#printedLabel : null, syncedAt: now, updatedBy: who, error: null });
          toSave.push(saved);
          stateById.set(id, saved);
          item.removed.forEach((name) => removedNames.add(name));
          entries.push(
            createAuditEntry({
              id: this.#idGenerator(),
              at: now,
              actor: who,
              action: 'labels.applied',
              messageId: id,
              participantIds: item.letter.assignment.participantIds,
              details: { added: item.added, removed: item.removed, ...(item.archive ? { archived: true } : {}), ...(item.restore ? { restoredToInbox: true } : {}) },
            }),
          );
        } else {
          summary.failed += 1;
          const error = result?.error ?? 'Gmail did not confirm the change';
          summary.errors.push({ messageId: id, error });
          toSave.push(
            createMailLabelState({
              messageId: id,
              labels: previous?.labels ?? [],
              printed: previous?.printed ?? false,
              archived: previous?.archived ?? false,
              printedLabel: previous?.printedLabel ?? null,
              syncedAt: previous?.syncedAt ?? null,
              updatedBy: who,
              error,
            }),
          );
        }
      }
      await this.#states.saveMany(toSave);
      if (entries.length > 0) await this.#audit.appendMany(entries);
    }

    // Labels the app applied before (old prefix / old printed name) that no message carries any more
    // are deleted from Gmail so they do not pile up as empty labels.
    const stillUsed = new Set([...stateById.values()].flatMap((s) => [...s.labels, ...(s.printed ? [s.printedLabel ?? this.#printedLabel] : [])]));
    const retired = [...removedNames].filter((name) => !stillUsed.has(name) && !allDesired.has(name));
    if (retired.length > 0 && typeof labelPort.deleteLabels === 'function') {
      try {
        const deleted = await labelPort.deleteLabels(retired);
        summary.deletedLabels = deleted;
      } catch (error) {
        this.#logger.warn({ err: describeError(error) }, 'Old Gmail labels could not be deleted');
      }
    }

    this.#logger.info({ checked: summary.checked, applied: summary.applied, unchanged: summary.unchanged, failed: summary.failed }, 'Gmail labels synchronized');
    return summary;
  }
}
