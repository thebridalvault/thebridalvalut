#!/usr/bin/env node
// Structural analysis for architecture layer detection.
const fs = require('fs');
const path = require('path');

function main() {
  const [inPath, outPath] = process.argv.slice(2);
  if (!inPath || !outPath) throw new Error('usage: ua-arch-analyze.js <input.json> <output.json>');
  const input = JSON.parse(fs.readFileSync(inPath, 'utf8'));
  const nodes = input.fileNodes || [];
  const ids = new Set(nodes.map(n => n.id));
  const byId = new Map(nodes.map(n => [n.id, n]));
  const importEdges = (input.importEdges || []).filter(e => ids.has(e.source) && ids.has(e.target));
  const allEdges = (input.allEdges || []).filter(e => ids.has(e.source) && ids.has(e.target));

  const fp = n => (n.filePath || n.id.replace(/^[a-z]+:/, '').split(':')[0]).replace(/\\/g, '/');

  // A. Directory grouping
  const dirParts = nodes.map(n => fp(n).split('/').slice(0, -1));
  let prefix = dirParts.length ? dirParts[0].slice() : [];
  for (const p of dirParts) {
    let i = 0;
    while (i < prefix.length && i < p.length && prefix[i] === p[i]) i++;
    prefix = prefix.slice(0, i);
  }
  const groupOf = new Map();
  const directoryGroups = {};
  const allFlat = dirParts.every(p => p.length === prefix.length);
  for (const n of nodes) {
    const parts = fp(n).split('/');
    const rest = parts.slice(prefix.length);
    let g;
    if (allFlat) {
      const name = parts[parts.length - 1];
      if (/\.(test|spec)\./.test(name)) g = 'test';
      else if (/\.config\./.test(name)) g = 'config';
      else g = path.extname(name).slice(1) || 'root';
    } else if (rest.length <= 1) g = 'root';
    else if (rest[0] === 'src' && rest.length > 2) g = 'src/' + rest[1];
    else g = rest[0];
    groupOf.set(n.id, g);
    (directoryGroups[g] = directoryGroups[g] || []).push(n.id);
  }

  // B. Node type grouping
  const nodeTypeGroups = {};
  for (const n of nodes) (nodeTypeGroups[n.type] = nodeTypeGroups[n.type] || []).push(n.id);

  // C. Fan-in / fan-out
  const fanIn = {}, fanOut = {};
  const seen = new Set();
  for (const e of importEdges) {
    const k = e.source + '→' + e.target;
    if (seen.has(k)) continue;
    seen.add(k);
    fanOut[e.source] = (fanOut[e.source] || 0) + 1;
    fanIn[e.target] = (fanIn[e.target] || 0) + 1;
  }

  // D. Cross-category edges (non-import, non-contains between file-level nodes)
  const cc = {};
  for (const e of allEdges) {
    const a = byId.get(e.source).type, b = byId.get(e.target).type;
    if (a === b && e.type === 'imports') continue;
    const k = `${a}|${b}|${e.type}`;
    cc[k] = (cc[k] || 0) + 1;
  }
  const crossCategoryEdges = Object.entries(cc)
    .map(([k, count]) => { const [fromType, toType, edgeType] = k.split('|'); return { fromType, toType, edgeType, count }; })
    .sort((x, y) => y.count - x.count);

  // E/F. Inter-group and intra-group
  const inter = {}, intra = {}, total = {};
  for (const k of seen) {
    const [s, t] = k.split('→');
    const gs = groupOf.get(s), gt = groupOf.get(t);
    total[gs] = (total[gs] || 0) + 1;
    if (gs === gt) intra[gs] = (intra[gs] || 0) + 1;
    else {
      total[gt] = (total[gt] || 0) + 1;
      const key = gs + '→' + gt;
      inter[key] = (inter[key] || 0) + 1;
    }
  }
  const interGroupImports = Object.entries(inter)
    .map(([k, count]) => { const [from, to] = k.split('→'); return { from, to, count }; })
    .sort((a, b) => b.count - a.count);
  const intraGroupDensity = {};
  for (const g of Object.keys(directoryGroups)) {
    const t = total[g] || 0, i = intra[g] || 0;
    intraGroupDensity[g] = { internalEdges: i, totalEdges: t, density: t ? +(i / t).toFixed(3) : 0 };
  }

  // G. Pattern matching
  const dirPatterns = [
    [['routes', 'api', 'controllers', 'endpoints', 'handlers', 'serializers', 'controller', 'routers', 'blueprints'], 'api'],
    [['services', 'core', 'lib', 'domain', 'logic', 'signals', 'internal', 'composables', 'mailers', 'jobs', 'channels'], 'service'],
    [['models', 'db', 'data', 'persistence', 'repository', 'entities', 'migrations', 'entity', 'sql', 'database', 'schema'], 'data'],
    [['components', 'views', 'pages', 'ui', 'layouts', 'screens', 'app', 'styles'], 'ui'],
    [['middleware', 'plugins', 'interceptors', 'guards'], 'middleware'],
    [['utils', 'helpers', 'common', 'shared', 'tools', 'templatetags', 'pkg'], 'utility'],
    [['config', 'constants', 'env', 'settings', 'management', 'commands'], 'config'],
    [['__tests__', 'test', 'tests', 'spec', 'specs', 'e2e'], 'test'],
    [['types', 'interfaces', 'schemas', 'contracts', 'dtos', 'dto', 'request', 'response', 'validators'], 'types'],
    [['hooks'], 'hooks'],
    [['store', 'stores', 'state', 'reducers', 'actions', 'slices'], 'state'],
    [['assets', 'static', 'public'], 'assets'],
    [['cmd', 'bin'], 'entry'],
    [['docs', 'documentation', 'wiki'], 'documentation'],
    [['deploy', 'deployment', 'infra', 'infrastructure', 'k8s', 'kubernetes', 'helm', 'charts', 'terraform', 'tf', 'docker'], 'infrastructure'],
    [['.github', '.gitlab', '.circleci'], 'ci-cd'],
    [['scripts'], 'tooling'],
  ];
  const matchDir = name => {
    const last = name.split('/').pop();
    for (const [list, label] of dirPatterns) if (list.includes(last)) return label;
    return null;
  };
  const patternMatches = {};
  for (const g of Object.keys(directoryGroups)) {
    const m = matchDir(g);
    if (m) patternMatches[g] = m;
  }
  const filePattern = p => {
    const name = p.split('/').pop();
    if (/\.(test|spec)\./.test(name) || /^test_.*\.py$/.test(name) || /_test\.go$/.test(name)) return 'test';
    if (/\.d\.ts$/.test(name)) return 'types';
    if (/^(index\.(ts|js)|__init__\.py)$/.test(name)) return 'entry';
    if (/^Dockerfile|^docker-compose\./.test(name) || /\.tfvars?$/.test(name) || name === 'Makefile') return 'infrastructure';
    if (p.startsWith('.github/workflows/') || name === '.gitlab-ci.yml' || name === 'Jenkinsfile') return 'ci-cd';
    if (/\.sql$/.test(name)) return 'data';
    if (/\.(graphql|gql|proto)$/.test(name)) return 'types';
    if (/\.(md|rst)$/.test(name)) return 'documentation';
    if (/^(package\.json|tsconfig\.json)$/.test(name) || /\.config\./.test(name)) return 'config';
    return null;
  };
  const filePatternMatches = {};
  for (const n of nodes) { const m = filePattern(fp(n)); if (m) filePatternMatches[n.id] = m; }

  // H. Deployment topology
  const paths = nodes.map(fp);
  const infraFiles = [...new Set(paths.filter(p => ['infrastructure', 'ci-cd'].includes(filePattern(p)) || /(^|\/)(k8s|helm|terraform)\//.test(p)))];
  const deploymentTopology = {
    hasDockerfile: paths.some(p => /(^|\/)Dockerfile/.test(p)),
    hasCompose: paths.some(p => /docker-compose\./.test(p)),
    hasK8s: paths.some(p => /(^|\/)(k8s|kubernetes|helm)\//.test(p)),
    hasTerraform: paths.some(p => /\.tf$/.test(p)),
    hasCI: paths.some(p => p.startsWith('.github/workflows/')),
    infraFiles,
  };

  // I. Data pipeline
  const dataPipeline = {
    schemaFiles: [...new Set(paths.filter(p => /\.(sql|graphql|gql|proto|prisma)$/.test(p) || /\/validators\//.test(p)))],
    migrationFiles: [...new Set(paths.filter(p => /migrations\//.test(p)))],
    dataModelFiles: [...new Set(paths.filter(p => /\/(models|services\/mock)\//.test(p)))],
    apiHandlerFiles: [...new Set(paths.filter(p => /\/api\/.*route\.ts$/.test(p)))],
  };

  // J. Doc coverage
  const docEdges = allEdges.filter(e => e.type === 'documents');
  const groupsWithDocs = new Set();
  for (const e of docEdges) groupsWithDocs.add(groupOf.get(e.target));
  for (const n of nodes) if (/README\.md$/i.test(fp(n))) groupsWithDocs.add(groupOf.get(n.id));
  const groups = Object.keys(directoryGroups);
  const docCoverage = {
    groupsWithDocs: groups.filter(g => groupsWithDocs.has(g)).length,
    totalGroups: groups.length,
    coverageRatio: +(groups.filter(g => groupsWithDocs.has(g)).length / (groups.length || 1)).toFixed(2),
    undocumentedGroups: groups.filter(g => !groupsWithDocs.has(g)),
  };

  // K. Dependency direction
  const dependencyDirection = [];
  const done = new Set();
  for (const { from, to } of interGroupImports) {
    const key = [from, to].sort().join('|');
    if (done.has(key)) continue;
    done.add(key);
    const ab = inter[from + '→' + to] || 0, ba = inter[to + '→' + from] || 0;
    if (ab >= ba) dependencyDirection.push({ dependent: from, dependsOn: to, forward: ab, backward: ba });
    else dependencyDirection.push({ dependent: to, dependsOn: from, forward: ba, backward: ab });
  }

  const filesPerGroup = {};
  for (const g of groups) filesPerGroup[g] = directoryGroups[g].length;
  const nodeTypeCounts = {};
  for (const t of Object.keys(nodeTypeGroups)) nodeTypeCounts[t] = nodeTypeGroups[t].length;

  const sortObj = o => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
  const out = {
    scriptCompleted: true,
    commonPrefix: prefix.join('/'),
    directoryGroups, nodeTypeGroups, crossCategoryEdges, interGroupImports, intraGroupDensity,
    patternMatches, filePatternMatches, deploymentTopology, dataPipeline, docCoverage, dependencyDirection,
    fileStats: { totalFileNodes: nodes.length, filesPerGroup, nodeTypeCounts },
    fileFanIn: sortObj(fanIn), fileFanOut: sortObj(fanOut),
  };
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
}

try { main(); process.exit(0); } catch (err) { console.error(err.stack || String(err)); process.exit(1); }
