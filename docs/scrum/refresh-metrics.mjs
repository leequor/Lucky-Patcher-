// Rebuild the dated Scrum evidence without network requests or dependencies.
// Usage: node docs/scrum/refresh-metrics.mjs [--check]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('./', import.meta.url);
const snapshot = JSON.parse(readFileSync(new URL('data/2026-12-05-snapshot.json', root), 'utf8'));
const cutoff = snapshot.capturedAt.slice(0, 10);
const dayEnd = (date) => `${date}T23:59:59.999Z`;
const endState = (issue, date) => {
  if (issue.createdAt > dayEnd(date)) return 'not-created';
  return issue.stateEvents.reduce((state, event) => event.at <= dayEnd(date) ? event.state : state, 'OPEN');
};
const days = (start, end) => {
  const result = [];
  for (let day = new Date(`${start}T00:00:00Z`); day.toISOString().slice(0, 10) <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    result.push(day.toISOString().slice(0, 10));
  }
  return result;
};

assert.equal(new Set(snapshot.issues.map((issue) => issue.number)).size, snapshot.issues.length);
const sprints = snapshot.sprints.map((sprint) => {
  const issues = snapshot.issues.filter((issue) => issue.sprint === sprint.number);
  const countAt = (date, state) => issues.filter((issue) => endState(issue, date) === state).length;
  const currentClosed = issues.filter((issue) => issue.state === 'CLOSED').length;
  const boundary = sprint.end && sprint.end < cutoff ? sprint.end : cutoff;
  const lastDate = sprint.start || issues.map((issue) => issue.createdAt.slice(0, 10)).sort()[0];
  const daily = days(lastDate, cutoff).map((date) => ({
    date,
    created: issues.filter((issue) => issue.createdAt <= dayEnd(date)).length,
    closed: countAt(date, 'CLOSED'),
    remaining: countAt(date, 'OPEN'),
  }));
  const roles = [...new Set(issues.map((issue) => issue.role))].sort().map((role) => {
    const owned = issues.filter((issue) => issue.role === role);
    return { role, total: owned.length, closed: owned.filter((issue) => issue.state === 'CLOSED').length };
  });
  for (const issue of issues) assert.equal(endState(issue, cutoff), issue.state, `History mismatch #${issue.number}`);
  assert.equal(issues.length, sprint.number === 1 ? 20 : 30);
  return {
    number: sprint.number, start: sprint.start, end: sprint.end,
    calendarConfirmed: Boolean(sprint.start), total: issues.length,
    currentClosed, currentOpen: issues.length - currentClosed,
    boundary, closedByBoundary: countAt(boundary, 'CLOSED'),
    closedAfterBoundary: currentClosed - countAt(boundary, 'CLOSED'),
    addedAfterStart: sprint.start ? issues.filter((issue) => issue.createdAt.slice(0, 10) > sprint.start).length : null,
    roles, daily,
  };
});
assert.deepEqual(sprints.map((sprint) => sprint.currentClosed), [20, 21, 8, 1]);
assert.equal(sprints[1].closedByBoundary, 10);
assert.equal(endState(snapshot.issues.find((issue) => issue.number === 59), '2026-11-08'), 'CLOSED');

const results = {
  capturedAt: snapshot.capturedAt, repository: snapshot.repository, baseCommit: snapshot.baseCommit,
  unit: 'issue count; not story points',
  method: 'UTC end-of-day states reconstructed from createdAt and verified close/reopen events. Last date is a partial-day snapshot. Scope is retrospective because no committed sprint-start baseline survives.',
  limitations: [
    'Sprint 1 has 20 tracked issues, not a story-point velocity.',
    'Sprint 2 ended on November 23: 10 issues closed in that window; 11 more closed later.',
    'Sprint 3 is in progress. Sprint 4 has no confirmed calendar; its chart begins at issue creation.',
    'Only two completed configured windows exist. No Monte Carlo forecast, health score, attendance or peer-evaluation scores are inferred.',
    'Issue closure is a workflow signal; it does not establish live database or end-to-end acceptance.',
  ], sprints,
};

const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const palette = ['#334155', '#0f766e', '#0369a1', '#7c3aed'];
const progress = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="440" viewBox="0 0 1000 440" role="img" aria-labelledby="title desc">
<title id="title">Hope ERP issue completion as of ${cutoff}</title><desc id="desc">Sprint 1: 20 of 20 closed. Sprint 2: 21 of 30 closed, including 11 after its end. Sprint 3: 8 of 30 closed. Sprint 4: 1 of 30 closed; calendar unconfirmed. Issue counts are not story points.</desc>
<rect width="1000" height="440" fill="#f8fafc"/><g font-family="Arial, sans-serif" fill="#0f172a"><text x="36" y="45" font-size="24" font-weight="bold">Hope ERP — evidence at ${cutoff}</text><text x="36" y="73" font-size="15">Closed issues / tracked scope · current snapshot, not story-point velocity</text>
${sprints.map((sprint, index) => `<text x="36" y="${123 + index * 66}" font-size="18">Sprint ${sprint.number}</text><rect x="145" y="${103 + index * 66}" width="600" height="30" rx="3" fill="#e2e8f0"/><rect x="145" y="${103 + index * 66}" width="${600 * sprint.currentClosed / sprint.total}" height="30" rx="3" fill="${palette[index]}"/><text x="765" y="${125 + index * 66}" font-size="18">${sprint.currentClosed} / ${sprint.total}</text>`).join('')}
<text x="36" y="390" font-size="15">Sprint 2 at its November 23 boundary: 10 / 30 closed; 11 additional closures arrived later.</text><text x="36" y="416" font-size="15">Sprint 3 remains active through December 7. Sprint 4 calendar awaits confirmation.</text></g></svg>\n`;

const sprint2 = sprints[1];
const chartRows = sprint2.daily;
const x = (index) => 90 + index * 800 / (chartRows.length - 1);
const y = (remaining) => 330 - remaining * 8;
const boundaryIndex = chartRows.findIndex((row) => row.date === sprint2.end);
const points = chartRows.map((row, index) => `${x(index)},${y(row.remaining)}`).join(' ');
const burndown = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="450" viewBox="0 0 1000 450" role="img" aria-labelledby="title desc">
<title id="title">Sprint 2 observed remaining issues</title><desc id="desc">The configured sprint ran November 10 through 23. Thirty issues were created on November 12. Remaining issues were 20 at the sprint boundary and 9 at the December 5 snapshot. Later closures are shown after the boundary.</desc><rect width="1000" height="450" fill="#f8fafc"/><g font-family="Arial, sans-serif" fill="#0f172a"><text x="36" y="40" font-size="23" font-weight="bold">Sprint 2 — observed remaining issues</text><text x="36" y="68" font-size="14">UTC daily states · scope first recorded November 12 · final day is partial</text>
${[0, 10, 20, 30].map((value) => `<line x1="90" x2="910" y1="${y(value)}" y2="${y(value)}" stroke="#cbd5e1"/><text x="55" y="${y(value) + 5}" font-size="14">${value}</text>`).join('')}
<rect x="${x(boundaryIndex)}" y="80" width="${910 - x(boundaryIndex)}" height="250" fill="#e0f2fe" opacity="0.55"/><polyline points="${points}" fill="none" stroke="#0f766e" stroke-width="3"/><line x1="${x(boundaryIndex)}" x2="${x(boundaryIndex)}" y1="80" y2="340" stroke="#b45309" stroke-width="2" stroke-dasharray="6 4"/>
${[0, 2, boundaryIndex, chartRows.length - 1].map((index) => `<text x="${x(index) - 30}" y="365" font-size="13">${escape(chartRows[index].date.slice(5))}</text>`).join('')}
<text x="36" y="402" font-size="15">November 23 boundary: 20 open · December 5 snapshot: 9 open · shaded area is after the sprint.</text><text x="36" y="428" font-size="14">A zero before November 12 means no issues had been created; it is not evidence of completed work.</text></g></svg>\n`;
const outputs = {
  'data/2026-12-05-throughput.json': `${JSON.stringify(results, null, 2)}\n`,
  'data/2026-12-05-sprint-2-burndown.csv': `date,created,closed,remaining\n${chartRows.map((row) => `${row.date},${row.created},${row.closed},${row.remaining}`).join('\n')}\n`,
  'visuals/2026-12-05-sprint-progress.svg': progress,
  'visuals/2026-12-05-sprint-2-burndown.svg': burndown,
};
for (const [name, contents] of Object.entries(outputs)) {
  const url = new URL(name, root);
  if (process.argv.includes('--check')) assert.equal(readFileSync(url, 'utf8').replaceAll('\r\n', '\n'), contents, `Stale artifact: ${name}`);
  else {
    mkdirSync(fileURLToPath(new URL('./', url)), { recursive: true });
    writeFileSync(url, contents);
  }
}
console.log(`Verified ${snapshot.issues.length} issues; current closed counts: ${sprints.map((sprint) => `S${sprint.number}=${sprint.currentClosed}/${sprint.total}`).join(', ')}. S2 boundary=10/30.`);
