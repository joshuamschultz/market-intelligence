import assert from 'node:assert/strict';
import { createDecipheriv } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const [filename, expectedFile, outputFile, sourceProofFile, destinationChecksumFile] = process.argv.slice(2);
if (!filename || !expectedFile || !outputFile) {
  throw new Error('Usage: node deploy/verify-warehouse.mjs DATABASE EXPECTED_JSON OUTPUT_JSON [SOURCE_INTEGRITY_JSON DESTINATION_SHA256_FILE]');
}
const db = new DatabaseSync(filename, { readOnly: true });
try {
  const report = {
    dataVersion: db.prepare('SELECT value FROM meta WHERE key=?').get('data_version')?.value,
    tables: {},
    workspace: db.prepare('SELECT kind,count(*) AS count FROM workspace GROUP BY kind').all(),
  };
  for (const table of ['daily_prices', 'price_revisions', 'securities', 'workspace', 'journal_entries',
    'journal_notes', 'journal_prompts', 'snapshots', 'prepared_snapshot_contexts']) {
    report.tables[table] = db.prepare(`SELECT count(*) AS count FROM ${table}`).get().count;
  }
  report.dateSpan = db.prepare('SELECT min(date) AS first,max(date) AS last FROM daily_prices').get();
  assert.deepEqual(JSON.parse(JSON.stringify(report)), JSON.parse(readFileSync(expectedFile, 'utf8')));
  if (sourceProofFile) {
    const proof = JSON.parse(readFileSync(sourceProofFile, 'utf8'));
    assert.equal(proof.quickCheck, 'ok', 'Source snapshot must have passed full quick_check');
    assert.match(proof.warehouseSha256 ?? '', /^[a-f0-9]{64}$/);
    const destinationHash = readFileSync(destinationChecksumFile, 'utf8').trim().split(/\s+/)[0];
    assert.equal(destinationHash, proof.warehouseSha256, 'Destination must match the integrity-checked source snapshot');
    assert.deepEqual(JSON.parse(JSON.stringify(report.tables)), proof.tables);
    assert.equal(report.dataVersion, proof.dataVersion);
    report.warehouseSha256 = destinationHash;
    report.integrityBasis = 'Full quick_check passed on frozen source snapshot; full destination SHA-256 matches that snapshot';
  } else {
    const check = db.prepare('PRAGMA quick_check').all().map((row) => row.quick_check);
    assert.deepEqual(check, ['ok'], 'SQLite quick_check failed');
  }
  report.quickCheck = 'ok';
  const settings = db.prepare('SELECT encrypted_key FROM journal_settings WHERE id=1').get();
  if (settings?.encrypted_key) {
    const secret = JSON.parse(settings.encrypted_key);
    const key = readFileSync(join(dirname(filename), '.journal-key'));
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(secret.iv, 'base64'));
    decipher.setAAD(Buffer.from('market-intelligence:journal:anthropic:1'));
    decipher.setAuthTag(Buffer.from(secret.tag, 'base64'));
    const plaintext = Buffer.concat([decipher.update(Buffer.from(secret.data, 'base64')), decipher.final()]);
    assert.ok(plaintext.length >= 16, 'Journal credential is incomplete');
    plaintext.fill(0);
    report.journalVault = 'decryption verified';
  } else report.journalVault = 'no stored credential';
  writeFileSync(outputFile, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify(report, null, 2));
} finally {
  db.close();
}
