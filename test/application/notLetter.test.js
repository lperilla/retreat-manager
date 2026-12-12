import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createLetter } from '../../src/domain/entities/Letter.js';
import { desiredLabels } from '../../src/domain/services/mailLabels.js';
import { ScriptedMailSource, buildTestContainer, makeMessage } from '../helpers/applicationFakes.js';

const MESSAGES = [
  makeMessage({ messageId: 'u1', subject: 'Carta para Juan', receivedAt: new Date('2026-11-18T09:00:00Z') }),
  makeMessage({ messageId: 'u4', subject: 'Ánimo', body: 'Querida María:\nMucha fuerza desde Córdoba.', receivedAt: new Date('2026-11-21T08:00:00Z') }),
  makeMessage({ messageId: 'u7', subject: 'Oferta de seguros', body: 'Compre ahora.', receivedAt: new Date('2026-11-22T08:00:00Z') }),
];

/** In-memory Gmail labels per message; every message starts in the inbox. */
class FakeLabelPort {
  constructor() {
    this.messages = new Map();
  }

  labelsOf(id) {
    return [...(this.messages.get(id) ?? new Set(['INBOX']))].sort();
  }

  async applyChanges(changes) {
    return changes.map((change) => {
      const set = this.messages.get(change.messageId) ?? new Set(['INBOX']);
      change.add.forEach((name) => set.add(name));
      change.remove.forEach((name) => set.delete(name));
      this.messages.set(change.messageId, set);
      return { messageId: change.messageId, ok: true };
    });
  }
}

async function setup(env = {}) {
  const labelPort = new FakeLabelPort();
  const mailSource = new ScriptedMailSource(() => ({ letters: MESSAGES, deletedMessageIds: [], nextCursor: 'h-1', isFullListing: true }));
  const built = await buildTestContainer({ mailSource, env: { GMAIL_LABELS_ENABLED: 'true', ...env }, overrides: { labelPort } });
  return { ...built, labelPort };
}

describe('desiredLabels: not a letter', () => {
  const base = createLetter({ messageId: 'x', receivedAt: new Date(), flags: [{ type: 'NOT_A_LETTER', confidence: 1, reason: '' }] });
  it('only the not-a-letter label, never Revisar, and always leaves the inbox', () => {
    const result = desiredLabels({ letter: base, participantsById: new Map(), printStatusById: new Map(), prefix: '', notLetterLabel: 'No son cartas' });
    assert.deepEqual(result, { labels: ['No son cartas'], printed: false, archive: true });
  });
});

describe('"No es una carta"', () => {
  it('labels, moves out of the inbox, removes Revisar and stops counting', async () => {
    const { container, labelPort } = await setup();
    await container.useCases.syncMailbox.execute();
    assert.deepEqual(labelPort.labelsOf('u7'), ['INBOX', 'Revisar']);
    const before = (await container.useCases.getDashboardOverview.execute()).kpis.totalLetters;

    await container.useCases.reviewAssignment.markNotLetter({ messageIds: ['u7'], actor: 'Ana' });

    assert.deepEqual(labelPort.labelsOf('u7'), ['No son cartas']);
    assert.equal((await container.useCases.getDashboardOverview.execute()).kpis.totalLetters, before - 1);
    const queue = await container.useCases.reviewAssignment.listQueue();
    assert.equal(queue.letters.some((l) => l.messageId === 'u7'), false);
    assert.equal(queue.unassigned.letters.some((l) => l.messageId === 'u7'), false);
    assert.deepEqual(queue.notLetters.letters.map((l) => l.messageId), ['u7']);
    // The other review letter keeps Revisar and stays in the inbox.
    assert.deepEqual(labelPort.labelsOf('u4'), ['INBOX', 'Revisar']);
  });

  it('survives incremental and full syncs and recomputing assignments', async () => {
    const { container, labelPort, clock } = await setup();
    await container.useCases.syncMailbox.execute();
    await container.useCases.reviewAssignment.markNotLetter({ messageIds: ['u7'] });

    clock.advance(600);
    await container.useCases.syncMailbox.execute({ mode: 'full', refreshStored: true });
    await container.useCases.recomputeAssignments.execute();
    await container.useCases.syncMailLabels.execute();

    const letter = await container.repositories.letterStore.findById('u7');
    assert.ok(letter.flags.some((f) => f.type === 'NOT_A_LETTER'));
    assert.deepEqual(labelPort.labelsOf('u7'), ['No son cartas']);
    assert.equal((await container.useCases.reviewAssignment.listQueue()).notLetters.total, 1);
  });

  it('is undone with "Sí es una carta": back to the inbox, label removed, counts again', async () => {
    const { container, labelPort } = await setup();
    await container.useCases.syncMailbox.execute();
    await container.useCases.reviewAssignment.markNotLetter({ messageIds: ['u7'] });
    await container.useCases.reviewAssignment.unmarkNotLetter({ messageIds: ['u7'] });

    assert.deepEqual(labelPort.labelsOf('u7'), ['INBOX', 'Revisar']);
    assert.equal(await container.repositories.overrideRepository.findByMessageId('u7'), null);
    const queue = await container.useCases.reviewAssignment.listQueue();
    assert.equal(queue.notLetters.total, 0);
    assert.ok(queue.letters.some((l) => l.messageId === 'u7'));
  });

  it('a manual assignment replaces the mark', async () => {
    const { container } = await setup();
    await container.useCases.syncMailbox.execute();
    await container.useCases.reviewAssignment.markNotLetter({ messageIds: ['u4'] });
    const view = await container.useCases.reviewAssignment.assign({ messageId: 'u4', participantIds: ['maria-lopez'] });
    assert.equal(view.flags.some((f) => f.type === 'NOT_A_LETTER'), false);
  });

  it('works without Gmail labels (only stored locally) and validates the input', async () => {
    const { container } = await buildTestContainer({ mailSource: new ScriptedMailSource(() => ({ letters: MESSAGES, deletedMessageIds: [], nextCursor: 'h', isFullListing: true })) });
    await container.useCases.syncMailbox.execute();
    await container.useCases.reviewAssignment.markNotLetter({ messageIds: ['u7'] });
    assert.equal((await container.useCases.reviewAssignment.listQueue()).notLetters.total, 1);
    await assert.rejects(container.useCases.reviewAssignment.markNotLetter({ messageIds: [] }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(container.useCases.reviewAssignment.markNotLetter({ messageIds: ['nope'] }), { code: 'LETTER_NOT_FOUND' });
  });
});
