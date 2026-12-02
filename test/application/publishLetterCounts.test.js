import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AppError } from '../../src/domain/errors.js';
import { assignedTo, makeLetter } from '../helpers/domainFixtures.js';
import { FakeClock, ScriptedMailSource, buildTestContainer, makeMessage } from '../helpers/applicationFakes.js';

/** In-memory spreadsheet: keeps the last table and counts the writes. */
class FakeSheetPublisher {
  constructor() {
    this.writes = [];
    /** @type {Error | null} */
    this.failWith = null;
  }

  get last() {
    return this.writes.at(-1) ?? null;
  }

  async publish(table) {
    if (this.failWith) throw this.failWith;
    this.writes.push(table);
    return { url: 'https://sheet.example/1' };
  }

  async currentUrl() {
    return this.writes.length > 0 ? 'https://sheet.example/1' : null;
  }
}

const ENABLED = { LETTER_SHEET_ENABLED: 'true' };

async function build({ publisher = new FakeSheetPublisher(), env = ENABLED, ...rest } = {}) {
  const built = await buildTestContainer({ env, overrides: { sheetPublisher: publisher }, ...rest });
  return { ...built, publisher, useCase: built.container.useCases.publishLetterCounts };
}

/** Received count by full name (the stored participants have their name split in columns). */
const countsOf = (table) => Object.fromEntries(table.rows.map((row) => [row.slice(0, 3).filter(Boolean).join(' '), row[3]]));

describe('PublishLetterCountsUseCase', () => {
  it('is disabled by default and refuses to run', async () => {
    const { useCase, publisher } = await build({ env: {} });
    assert.equal(useCase.enabled, false);
    await assert.rejects(useCase.execute(), { code: 'LETTER_SHEET_DISABLED' });
    assert.equal(publisher.writes.length, 0);
  });

  it('publishes one row per participant and skips the write when nothing changed', async () => {
    const { useCase, publisher, container } = await build();
    const first = await useCase.execute();
    assert.deepEqual(first, { published: true, rows: publisher.last.rows.length });
    assert.equal(countsOf(publisher.last)['Juan Pérez'], 0);

    assert.deepEqual(await useCase.execute(), { published: false, rows: first.rows });
    assert.equal(publisher.writes.length, 1);

    await container.repositories.letterStore.upsertMany([makeLetter({ assignment: assignedTo(['juan-perez']) })]);
    assert.equal((await useCase.execute()).published, true);
    assert.equal(countsOf(publisher.last)['Juan Pérez'], 1);
  });

  it('is updated after every sync, with the letters it found', async () => {
    const source = new ScriptedMailSource(() => ({
      letters: [makeMessage({ messageId: 'm1', subject: 'Carta para Juan Pérez' })],
      deletedMessageIds: [],
      nextCursor: 'c1',
    }));
    const { container, publisher } = await build({ mailSource: source });
    await (await container.useCases.syncMailbox.start({ mode: 'incremental' })).completion;
    assert.equal(countsOf(publisher.last)['Juan Pérez'], 1);
  });

  it('a failing spreadsheet does not fail the sync and is reported in the status', async () => {
    const publisher = new FakeSheetPublisher();
    publisher.failWith = new AppError('LETTER_SHEET_UNAVAILABLE', 503);
    const { container, useCase } = await build({ publisher });
    const started = await container.useCases.syncMailbox.start({ mode: 'incremental' });
    await assert.doesNotReject(started.completion);
    assert.match((await useCase.status()).lastError ?? '', /Google Sheets/);

    publisher.failWith = null;
    await useCase.execute();
    const status = await useCase.status();
    assert.equal(status.lastError, null);
    assert.equal(status.url, 'https://sheet.example/1');
    assert.ok(status.lastPublishedAt);
  });

  it('clear() leaves only the headers and the next run writes the table again', async () => {
    const { useCase, publisher } = await build();
    await useCase.execute();
    await useCase.clear();
    assert.deepEqual(publisher.last.rows, []);
    assert.ok(publisher.last.header.length > 0);
    assert.equal((await useCase.execute()).published, true);
    assert.ok(publisher.last.rows.length > 0);
  });

  it('is emptied when the retreat data is deleted, and that never blocks the deletion', async () => {
    const { container, publisher } = await build();
    await container.useCases.publishLetterCounts.execute();
    assert.ok(publisher.last.rows.length > 0);
    await container.useCases.retreat.update({ name: 'Retiro' });
    await container.useCases.retreat.close({ confirmName: 'Retiro' });
    assert.deepEqual(publisher.last.rows, []);

    publisher.failWith = new AppError('LETTER_SHEET_UNAVAILABLE', 503);
    await container.useCases.retreat.update({ name: 'Otro retiro' });
    await assert.doesNotReject(container.useCases.retreat.close({ confirmName: 'Otro retiro' }));
    assert.equal((await container.repositories.participantRecords.findByRetreat((await container.useCases.retreat.get()).id)).length, 0);
  });

  it('serializes concurrent runs', async () => {
    const { useCase, publisher } = await build();
    await Promise.all([useCase.execute(), useCase.execute(), useCase.execute()]);
    assert.equal(publisher.writes.length, 1);
  });

  it('keeps the clock-based timestamp of the last publication', async () => {
    const clock = new FakeClock();
    const { useCase } = await build({ clock });
    await useCase.execute();
    assert.equal((await useCase.status()).lastPublishedAt, clock.now().toISOString());
  });
});
