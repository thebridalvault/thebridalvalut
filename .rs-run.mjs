import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { execFileSync } from 'node:child_process';
const rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
const env = { ...process.env, MONGODB_URI: rs.getUri('tbv_seed'), NODE_ENV: 'development' };
try {
  for (const args of [['run', 'db:seed'], ['run', 'db:seed'], ['run', 'db:seed', '--', '--reset'], ['run', 'db:indexes', '--', '--dry-run']]) {
    try { console.log(execFileSync('npm', args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\n').filter((l) => !l.startsWith('>')).join('\n').trim().slice(0, 1500)); }
    catch (e) { console.log('EXIT', e.status, (e.stderr || '').toString().trim().split('\n').slice(-3).join('\n')); }
  }
} finally { await rs.stop(); }
