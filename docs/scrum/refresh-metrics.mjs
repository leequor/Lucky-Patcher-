// Offline issue-count reporting. This verifies the saved checkpoint, not live GitHub.
// Usage: node docs/scrum/refresh-metrics.mjs [--check]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('./', import.meta.url);
const snapshot = JSON.parse(readFileSync(new URL('data/2026-12-10-snapshot.json', root), 'utf8'));
const cutoff = snapshot.capturedAt.slice(0, 10);
const dayEnd = (date) => `${date}T23:59:59.999Z`;
const stateAt = (issue, date) => issue.createdAt > dayEnd(date) ? 'NOT_CREATED'
  : issue.stateEvents.reduce((state, event) => event.at <= dayEnd(date) ? event.state : state, 'OPEN');
// Reopened and not-yet-created issues must not count as completed.
const example = { createdAt: '2026-01-02T00:00:00Z', stateEvents: [
  { at: '2026-01-03T10:00:00Z', state: 'CLOSED' }, { at: '2026-01-04T10:00:00Z', state: 'OPEN' },
] };
assert.equal(stateAt(example, '2026-01-01'), 'NOT_CREATED');
assert.equal(stateAt(example, '2026-01-03'), 'CLOSED');
assert.equal(stateAt(example, '2026-01-04'), 'OPEN');
assert.equal(new Set(snapshot.issues.map(({ number }) => number)).size, snapshot.issues.length);
assert.equal(snapshot.historyCoverage.allCloseReopenPagesComplete, true);
for (const issue of snapshot.issues) {
  assert.equal(stateAt(issue, cutoff), issue.state, `Incomplete state history #${issue.number}`);
  for (let n = 1; n < issue.stateEvents.length; n++) assert(issue.stateEvents[n - 1].at <= issue.stateEvents[n].at);
}
const sprints = snapshot.sprints.map((sprint) => {
  const issues = snapshot.issues.filter((issue) => issue.sprint === sprint.number);
  assert.equal(issues.length, sprint.number === 1 ? 20 : 30);
  const count = (date, state) => issues.filter((issue) => stateAt(issue, date) === state).length;
  const closed = issues.filter((issue) => issue.state === 'CLOSED').length;
  const boundary = sprint.end && sprint.end < cutoff ? sprint.end : cutoff;
  const atBoundary = count(boundary, 'CLOSED');
  const daily = [];
  const firstDate = sprint.start ?? issues.map((issue) => issue.createdAt.slice(0, 10)).sort()[0];
  for (const date = new Date(`${firstDate}T00:00:00Z`); date.toISOString().slice(0, 10) <= cutoff; date.setUTCDate(date.getUTCDate() + 1)) {
    const day = date.toISOString().slice(0, 10);
    daily.push({ date: day, created: issues.filter((issue) => issue.createdAt <= dayEnd(day)).length,
      closed: count(day, 'CLOSED'), remaining: count(day, 'OPEN') });
  }
  const roles = [...new Set(issues.map((issue) => issue.role))].sort().map((role) => {
    const owned = issues.filter((issue) => issue.role === role);
    return { role, total: owned.length, closed: owned.filter((issue) => issue.state === 'CLOSED').length };
  });
  return { ...sprint, total: issues.length, currentClosed: closed, currentOpen: issues.length - closed,
    boundary, closedByBoundary: atBoundary, netClosedAfterBoundary: closed - atBoundary, roles, daily };
});
const results = { capturedAt: snapshot.capturedAt, repository: snapshot.repository, baseCommit: snapshot.baseCommit,
  unit: 'closed issues; not story points',
  method: 'UTC end-of-day issue states from complete close/reopen histories; final day is partial. Original sprint-start commitments are unavailable.',
  limitations: ['Closures are workflow evidence, not live acceptance or equal effort.',
    'Sprint 1 tracks 20 issues; Sprints 2-4 track 30 each. No comparable story-point estimates exist.',
    'Sprint 3 ended December 7. Sprint 4 has no confirmed calendar.',
    'No ceremony attendance, peer scores, health score or probabilistic completion forecast is inferred.'], sprints };
const outputs = { 'data/2026-12-10-throughput.json': `${JSON.stringify(results, null, 2)}\n` };
const summary = sprints.map((s) => `Sprint ${s.number}: ${s.currentClosed}/${s.total} closed`).join('; ');
outputs['visuals/2026-12-10-sprint-progress.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="420" viewBox="0 0 1000 420" role="img" aria-labelledby="title desc">
<title id="title">Hope ERP issue completion at ${cutoff}</title><desc id="desc">${summary}. S2 boundary: ${sprints[1].closedByBoundary}/30; S3 boundary: ${sprints[2].closedByBoundary}/30. These are issue counts.</desc>
<rect width="1000" height="420" fill="#f8fafc"/><g font-family="Arial, sans-serif" fill="#0f172a"><text x="36" y="44" font-size="24" font-weight="bold">Hope ERP — ${cutoff} evidence</text><text x="36" y="72" font-size="15">Closed issues / tracked scope · not story-point velocity or release approval</text>
${sprints.map((s, i) => `<text x="36" y="${122 + i * 62}" font-size="18">Sprint ${s.number}</text><rect x="145" y="${100 + i * 62}" width="600" height="30" fill="#e2e8f0"/><rect x="145" y="${100 + i * 62}" width="${600 * s.currentClosed / s.total}" height="30" fill="#0f766e"/><text x="770" y="${122 + i * 62}" font-size="18">${s.currentClosed}/${s.total}</text>`).join('')}
<text x="36" y="366" font-size="15">Sprint 2 at Nov 23: ${sprints[1].closedByBoundary}/30 · Sprint 3 at Dec 7: ${sprints[2].closedByBoundary}/30</text><text x="36" y="394" font-size="15">Later closures remain separate. Sprint 4 dates await team confirmation.</text></g></svg>\n`;
for (const sprint of sprints.filter((s) => s.number === 2 || s.number === 3)) {
  const rows = sprint.daily;
  const x = (i) => 90 + i * 800 / Math.max(1, rows.length - 1);
  const y = (remaining) => 320 - remaining * 7;
  const boundary = rows.findIndex((row) => row.date === sprint.end);
  assert(boundary >= 0);
  outputs[`data/2026-12-10-sprint-${sprint.number}-burndown.csv`] = `date,created,closed,remaining\n${rows.map((r) => `${r.date},${r.created},${r.closed},${r.remaining}`).join('\n')}\n`;
  outputs[`visuals/2026-12-10-sprint-${sprint.number}-burndown.svg`] = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="440" viewBox="0 0 1000 440" role="img" aria-labelledby="title desc">
<title id="title">Sprint ${sprint.number} observed remaining issues</title><desc id="desc">${sprint.start} through ${sprint.end}. ${sprint.total - sprint.closedByBoundary} open at sprint end; ${sprint.currentOpen} open at the partial ${cutoff} checkpoint. Zero before issue creation means no recorded scope, not completed work.</desc>
<rect width="1000" height="440" fill="#f8fafc"/><g font-family="Arial, sans-serif" fill="#0f172a"><text x="36" y="42" font-size="23" font-weight="bold">Sprint ${sprint.number} — observed issue burndown</text><text x="36" y="70" font-size="14">UTC daily states · final day is partial · shaded region is after the configured sprint</text>
<rect x="${x(boundary)}" y="90" width="${910 - x(boundary)}" height="230" fill="#e0f2fe"/>
${[0, 10, 20, 30].map((n) => `<line x1="90" x2="910" y1="${y(n)}" y2="${y(n)}" stroke="#cbd5e1"/><text x="55" y="${y(n) + 5}" font-size="14">${n}</text>`).join('')}
<polyline points="${rows.map((r, i) => `${x(i)},${y(r.remaining)}`).join(' ')}" fill="none" stroke="#0f766e" stroke-width="3"/><line x1="${x(boundary)}" x2="${x(boundary)}" y1="90" y2="330" stroke="#b45309" stroke-width="2" stroke-dasharray="6 4"/>
${[0, boundary, rows.length - 1].map((i) => `<text x="${x(i) - 24}" y="352" font-size="13">${rows[i].date.slice(5)}</text>`).join('')}
<text x="36" y="390" font-size="15">Sprint-end remaining: ${sprint.total - sprint.closedByBoundary} · Current remaining: ${sprint.currentOpen}</text><text x="36" y="418" font-size="14">No original committed-effort baseline survives; counts are not estimates or team productivity scores.</text></g></svg>\n`;
}
for (const [name, contents] of Object.entries(outputs)) {
  const path = new URL(name, root);
  if (process.argv.includes('--check')) assert.equal(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'), contents, `Stale output: ${name}`);
  else { mkdirSync(new URL('./', path), { recursive: true }); writeFileSync(path, contents); }
}
console.log(`Verified ${snapshot.issues.length} issue histories. ${summary}. S2 boundary=${sprints[1].closedByBoundary}/30; S3 boundary=${sprints[2].closedByBoundary}/30.`);
