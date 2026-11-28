import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertSeedAllowed, seedRefusal, targetDbName } from './guard';

/* The seed must never empty production (D-370). */

const local = (db: string) => `mongodb://127.0.0.1:27017/${db}?replicaSet=rs0`;

describe('seed guard', () => {
  it('reads the database name from MONGODB_DB, else the URI path, else the driver default', () => {
    assert.equal(targetDbName(local('bridal_vault_dev')), 'bridal_vault_dev');
    assert.equal(targetDbName('mongodb+srv://u:p@c.mongodb.net/tbv_staging?retryWrites=true'), 'tbv_staging');
    assert.equal(targetDbName(local('bridal_vault_dev'), 'bridal_vault'), 'bridal_vault');
    assert.equal(targetDbName('mongodb://127.0.0.1:27017/?replicaSet=rs0'), 'test');
    assert.equal(targetDbName('mongodb://127.0.0.1:27017'), 'test');
  });

  it('allows development, staging, test, e2e and drill databases', () => {
    for (const db of ['bridal_vault_dev', 'tbv_staging', 'tbv_test', 'tbv_e2e', 'tbv_drill', 'local_bridal', 'bridal-stage']) {
      assert.equal(seedRefusal({ nodeEnv: 'development', uri: local(db) }), null, db);
    }
  });

  it('refuses production by NODE_ENV or VERCEL_ENV, whatever the database', () => {
    assert.match(seedRefusal({ nodeEnv: 'production', uri: local('tbv_e2e') })!, /NODE_ENV/);
    assert.match(seedRefusal({ nodeEnv: 'development', vercelEnv: 'production', uri: local('tbv_e2e') })!, /VERCEL_ENV/);
  });

  it('refuses the production database name and names that look like production, even when confirmed', () => {
    assert.match(seedRefusal({ uri: local('bridal_vault') })!, /production database name/);
    assert.match(seedRefusal({ uri: local('tbv_dev'), dbName: 'Bridal_Vault' })!, /production database name/);
    for (const db of ['tbv_prod', 'bridal_production', 'live_store', 'main']) {
      assert.match(seedRefusal({ uri: local(db), allowDb: db })!, /looks like production/, db);
    }
  });

  it('refuses the production database users', () => {
    for (const u of ['bv_app', 'bv_migrate', 'bv_reports']) {
      assert.match(seedRefusal({ uri: `mongodb+srv://${u}:pw@cluster0.abcde.mongodb.net/tbv_staging?authMechanism=SCRAM-SHA-256` })!, new RegExp(u));
    }
  });

  it('fails closed on an unknown name unless that exact name is confirmed', () => {
    assert.match(seedRefusal({ uri: local('thebridalvault') })!, /--allow-db=thebridalvault/);
    assert.match(seedRefusal({ uri: local('thebridalvault'), allowDb: 'other' })!, /doesn't look like/);
    assert.equal(seedRefusal({ uri: local('thebridalvault'), allowDb: 'thebridalvault' }), null);
    assert.throws(() => assertSeedAllowed({ uri: local('bridal_vault') }), /Refusing to seed/);
  });
});
