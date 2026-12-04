'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  buildYesterdayRecord,
  extractQueuesFromHtml,
  findCachedFallbackRecord,
  getKyivYesterdayDateStr,
  stampStatus
} = require('./fetch-schedule');

const todayParts = {
  year: 2026,
  month: 12,
  day: 1,
  dateStr: '2026-12-01',
  nowMinutes: 60
};
const yesterdayDate = '2026-11-30';

test('extracts schedules dated yesterday from the Hoe page', () => {
  const parsed = extractQueuesFromHtml(
    '<main><h2>Графік на 30 листопада 2026</h2>'
      + '<p>Підчерга 1.1 — 06:00–09:00</p></main>',
    todayParts,
    '2026-12-02',
    yesterdayDate
  );

  assert.deepEqual(parsed.yesterdayQueues['1.1'], [
    { fromMin: 360, toMin: 540 }
  ]);
});

test('recognizes the relative word for yesterday', () => {
  const parsed = extractQueuesFromHtml(
    '<main><h2>Графік на вчора</h2>'
      + '<p>Підчерга 2.1 — 09:00–12:00</p></main>',
    todayParts,
    '2026-12-02',
    yesterdayDate
  );

  assert.deepEqual(parsed.yesterdayQueues['2.1'], [
    { fromMin: 540, toMin: 720 }
  ]);
});

test('uses the previous status day when the yesterday post is no longer available', () => {
  const previousStatus = {
    date: yesterdayDate,
    sourceStatus: 'live',
    queues: { '1.1': { timeline: [{ from: '00:00', to: '24:00', on: true }] } }
  };

  assert.equal(
    buildYesterdayRecord({}, previousStatus, yesterdayDate, '2026-12-01T00:01:00+02:00'),
    previousStatus
  );
});

test('calculates the previous calendar date in Kyiv time', () => {
  assert.equal(getKyivYesterdayDateStr(new Date('2026-12-01T00:30:00+02:00')), yesterdayDate);
});

test('preserves updatedAt while recording the latest check', () => {
  const previous = {
    updatedAt: '2026-12-01T00:00:00+02:00',
    checkedAt: '2026-12-01T00:10:00+02:00',
    date: '2026-12-01',
    sourceStatus: 'live',
    queues: {}
  };
  const payload = {
    updatedAt: '2026-12-01T00:20:00+02:00',
    date: '2026-12-01',
    sourceStatus: 'live',
    queues: {}
  };

  stampStatus(payload, previous);

  assert.equal(payload.updatedAt, previous.updatedAt);
  assert.equal(payload.checkedAt, '2026-12-01T00:20:00+02:00');
});

test('refreshes updatedAt when the schedule date or source status changes', () => {
  const previous = {
    updatedAt: '2026-12-01T00:00:00+02:00',
    date: '2026-12-01',
    sourceStatus: 'live',
    queues: {}
  };

  for (const change of [
    { date: '2026-12-02' },
    { sourceStatus: 'no_outages' }
  ]) {
    const payload = {
      ...previous,
      ...change,
      updatedAt: '2026-12-02T00:20:00+02:00'
    };

    stampStatus(payload, previous);

    assert.equal(payload.updatedAt, '2026-12-02T00:20:00+02:00');
    assert.equal(payload.checkedAt, payload.updatedAt);
  }
});

test('keeps the actual date of a cached schedule when the current date is missing', () => {
  const cached = {
    date: yesterdayDate,
    sourceStatus: 'live',
    queues: { '1.1': { timeline: [{ from: '00:00', to: '24:00', on: true }] } }
  };

  assert.equal(
    findCachedFallbackRecord(cached, '2026-12-01', yesterdayDate),
    cached
  );
});
