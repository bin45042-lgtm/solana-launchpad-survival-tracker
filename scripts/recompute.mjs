#!/usr/bin/env node
// Recompute stats + insight for an existing snapshot (no API calls).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeAll } from '../web/js/analysis.js';
const f = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'data', 'snapshot.json');
const snap = JSON.parse(fs.readFileSync(f, 'utf8'));
snap.stats = computeAll(snap);
fs.writeFileSync(f, JSON.stringify(snap));
console.log(snap.stats.insight.headline);
