import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createParticipant } from '../../src/domain/entities/Participant.js';
import { markPrinted } from '../../src/domain/entities/PrintStatus.js';
import { LETTER_COUNTS_HEADER, buildLetterCountsTable } from '../../src/domain/services/letterCountsTable.js';
import { assignedTo, makeLetter, needsReview } from '../helpers/domainFixtures.js';

const ana = createParticipant({
  id: 'ana-martin-ruiz',
  displayName: 'Ana Martín Ruiz',
  nameParts: { givenNames: 'Ana', firstSurname: 'Martín', secondSurname: 'Ruiz' },
});
const juan = createParticipant({ id: 'juan-perez', displayName: 'Juan Pérez' });
const luis = createParticipant({ id: 'luis-gil', displayName: 'Luis Gil', status: 'withdrawn' });

const NOW = new Date('2026-03-01T10:00:00Z');

describe('buildLetterCountsTable', () => {
  it('has one row per active participant, alphabetical, with received and printed counts', () => {
    const letters = [
      makeLetter({ messageId: 'a1', assignment: assignedTo(['juan-perez']) }),
      makeLetter({ messageId: 'a2', assignment: assignedTo(['juan-perez']) }),
      makeLetter({ messageId: 'a3', assignment: assignedTo(['ana-martin-ruiz']) }),
    ];
    const { header, rows } = buildLetterCountsTable({
      participants: [juan, ana],
      letters,
      printStatuses: [markPrinted('juan-perez', NOW, ['a1'])],
    });
    assert.deepEqual([...header], [...LETTER_COUNTS_HEADER]);
    assert.deepEqual(rows, [
      ['Ana', 'Martín', 'Ruiz', 1, 0],
      ['Juan Pérez', '', '', 2, 1],
    ]);
  });

  it('lists participants without letters with zeros', () => {
    const { rows } = buildLetterCountsTable({ participants: [juan], letters: [], printStatuses: [] });
    assert.deepEqual(rows, [['Juan Pérez', '', '', 0, 0]]);
  });

  it('counts a letter for each of its recipients, and ignores letters waiting for review or deleted', () => {
    const letters = [
      makeLetter({ messageId: 'b1', assignment: assignedTo(['juan-perez', 'ana-martin-ruiz']) }),
      makeLetter({ messageId: 'b2', assignment: needsReview(['juan-perez']) }),
      makeLetter({ messageId: 'b3', assignment: assignedTo(['juan-perez']), deletedAt: NOW }),
    ];
    const { rows } = buildLetterCountsTable({ participants: [ana, juan], letters, printStatuses: [] });
    assert.deepEqual(
      rows.map((row) => row.slice(3)),
      [[1, 0], [1, 0]],
    );
  });

  it('leaves withdrawn participants out', () => {
    const letters = [makeLetter({ assignment: assignedTo(['luis-gil']) })];
    const { rows } = buildLetterCountsTable({ participants: [luis, juan], letters, printStatuses: [] });
    assert.deepEqual(rows.map((row) => row[0]), ['Juan Pérez']);
  });

  it('exposes only names and counts', () => {
    const letters = [makeLetter({ from: 'Abuela <abuela@example.com>', cleanBody: 'Texto privado', assignment: assignedTo(['juan-perez']) })];
    const { rows } = buildLetterCountsTable({ participants: [juan], letters, printStatuses: [] });
    assert.equal(JSON.stringify(rows).includes('abuela'), false);
    assert.equal(JSON.stringify(rows).includes('privado'), false);
    assert.equal(rows[0].length, LETTER_COUNTS_HEADER.length);
  });
});
