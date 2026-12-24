// Prints how many zones fall in each risk level: the OLD fixed bands next to the NEW
// percentile bands, for day, evening and night. Run:  node scripts/levelCounts.js
// scripts/importZones.js also calls it after every import.
const fs = require('fs');
const path = require('path');
const R = require('../src/services/riskScoring');

function printLevelCounts(baseScores) {
  const cutoffs = R.periodCutoffs(baseScores);
  const row = c => ['Low', 'Medium', 'High', 'Critical'].map(l => String(c[l]).padStart(8)).join('');
  console.log(`\nZones per level (${baseScores.length} zones)`);
  console.log(`  ${'time'.padEnd(9)}${'bands'.padEnd(12)}     Low  Medium    High Critical   cut-off scores`);
  for (const [period, factor] of Object.entries(R.TIME_FACTORS)) {
    const scores = baseScores.map(b => Math.round(Math.min(100, b * factor)));
    const c = cutoffs[period];
    const before = R.countLevels(scores.map(s => ({ riskLevel: R.riskLevel(s) })));
    const after = R.countLevels(scores.map(s => ({ riskLevel: R.levelFromCutoffs(s, c) })));
    console.log(`  ${period.padEnd(9)}${'before'.padEnd(12)}${row(before)}   Medium 35, High 60, Critical 75`);
    console.log(`  ${period.padEnd(9)}${'after'.padEnd(12)}${row(after)}   Medium ${c.Medium}, High ${c.High}, Critical ${c.Critical}`);
  }
}

if (require.main === module) {
  const file = path.join(__dirname, '..', '..', 'data', 'crime', 'zones_scored.json');
  printLevelCounts(JSON.parse(fs.readFileSync(file, 'utf8')).map(z => z.baseRiskScore));
}

module.exports = { printLevelCounts };
