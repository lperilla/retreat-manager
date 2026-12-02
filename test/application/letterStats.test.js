import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ScriptedMailSource, buildTestContainer, makeMessage } from '../helpers/applicationFakes.js';

const PIXEL = 'data:image/png;base64,iVBORw0KGgo=';

async function setup(dates) {
  const letters = dates.map((receivedAt) => makeMessage({ receivedAt: new Date(receivedAt) }));
  const mailSource = new ScriptedMailSource(() => ({ letters, deletedMessageIds: [], nextCursor: 'h-1', isFullListing: true }));
  const built = await buildTestContainer({ mailSource });
  await built.container.useCases.syncMailbox.execute();
  return built.container.useCases;
}

describe('GetLetterStatsUseCase', () => {
  it('counts letters per day in the range, including days without letters', async () => {
    const { getLetterStats } = await setup(['2026-11-20T10:00:00Z', '2026-11-20T15:00:00Z', '2026-11-22T10:00:00Z', '2026-11-25T10:00:00Z']);
    const stats = await getLetterStats.execute({ from: '2026-11-20', to: '2026-11-22' });
    assert.equal(stats.total, 3);
    assert.deepEqual(stats.days, [
      { date: '2026-11-20', count: 2 },
      { date: '2026-11-21', count: 0 },
      { date: '2026-11-22', count: 1 },
    ]);
  });

  it('defaults to the last 14 days and rejects invalid ranges', async () => {
    const { getLetterStats } = await setup(['2026-11-20T10:00:00Z']);
    const stats = await getLetterStats.execute();
    assert.equal(stats.days.length, 14);
    assert.equal(stats.days.at(-1).date, stats.to);
    await assert.rejects(getLetterStats.execute({ from: '2026-11-22', to: '2026-11-20' }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(getLetterStats.execute({ from: 'ayer' }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(getLetterStats.execute({ from: '2020-01-01', to: '2026-01-01' }), { code: 'VALIDATION_ERROR' });
  });
});

describe('Retreat data (location, organizer, logo)', () => {
  it('persists the new fields, keeps them when other fields change and validates the logo', async () => {
    const { retreat } = await setup([]);
    await retreat.update({ location: ' Casa de Ejercicios, Ávila ', organizer: 'Parroquia San José', logo: PIXEL });
    await retreat.update({ name: 'Retiro de Emaús' });
    const data = await retreat.get();
    assert.equal(data.location, 'Casa de Ejercicios, Ávila');
    assert.equal(data.organizer, 'Parroquia San José');
    assert.equal(data.logo, PIXEL);
    assert.equal((await retreat.update({ logo: null })).logo, null);
    await assert.rejects(retreat.update({ logo: 'data:image/svg+xml;base64,PHN2Zz4=' }), { code: 'INVALID_RETREAT' });
  });
});
