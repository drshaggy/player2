#!/usr/bin/env node
// Usage: npm run usage:stats [-- --since=24h|--since=7d|--since=all]
//
// Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local
// (loaded via `dotenv` flow below — no extra deps), queries the llm_usage
// table via PostgREST, and prints per-route / per-game / per-turn stats
// so you can see where the tokens are going and optimise prompts.

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

function loadEnvLocal() {
  const envPath = resolve(repoRoot, '.env.local');
  if (!existsSync(envPath)) {
    console.error('No .env.local found at', envPath);
    process.exit(1);
  }
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) {
      v = v.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}
loadEnvLocal();

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

// --since : 24h | 7d | all
const sinceArg = process.argv.find((a) => a.startsWith('--since='));
const since = sinceArg?.split('=')[1] || 'all';
const sinceGte =
  since === '24h' ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  : since === '7d' ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  : undefined;

async function fetchRows() {
  const url = new URL(`${SUPABASE_URL}/rest/v1/llm_usage?select=route,model,prompt_tokens,completion_tokens,total_tokens,game_id,created_at&order=created_at.asc`);
  if (sinceGte) url.searchParams.set('created_at', `gte.${sinceGte}`);
  const res = await fetch(url, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
    },
  });
  if (!res.ok) {
    console.error(`PostgREST error ${res.status}:`, await res.text());
    process.exit(1);
  }
  return res.json();
}

function fmt(n) {
  return n.toLocaleString('en-US');
}

function summarize(title, rows) {
  if (rows.length === 0) {
    console.log(`\n${title}: no rows`);
    return;
  }
  const totalPrompt = rows.reduce((s, r) => s + r.prompt_tokens, 0);
  const totalCompletion = rows.reduce((s, r) => s + r.completion_tokens, 0);
  const totalTotal = rows.reduce((s, r) => s + r.total_tokens, 0);
  const avgPrompt = Math.round(totalPrompt / rows.length);
  const avgCompletion = Math.round(totalCompletion / rows.length);
  const avgTotal = Math.round(totalTotal / rows.length);
  console.log(`\n${title}`);
  console.log(`  calls:           ${fmt(rows.length)}`);
  console.log(`  prompt tokens:   ${fmt(totalPrompt)}  (avg ${fmt(avgPrompt)}/call)`);
  console.log(`  completion tks:  ${fmt(totalCompletion)}  (avg ${fmt(avgCompletion)}/call)`);
  console.log(`  total tokens:    ${fmt(totalTotal)}  (avg ${fmt(avgTotal)}/call)`);
}

function summarizeByRoute(rows) {
  console.log('\nBreakdown by route:');
  for (const route of ['/api/move', '/api/chat']) {
    const sub = rows.filter((r) => r.route === route);
    if (sub.length === 0) continue;
    const total = sub.reduce((s, r) => s + r.total_tokens, 0);
    const avg = Math.round(total / sub.length);
    console.log(`  ${route.padEnd(12)} calls=${fmt(sub.length).padStart(6)}  total=${fmt(total).padStart(7)}  avg=${fmt(avg).padStart(5)}`);
  }
}

function summarizeByGame(rows) {
  const gameRows = rows.filter((r) => r.game_id);
  if (gameRows.length === 0) {
    console.log('\nPer-game: no rows linked to a game_id (consultation-only calls or early data)');
    return;
  }
  const byGame = new Map();
  for (const r of gameRows) {
    const g = r.game_id;
    if (!byGame.has(g)) byGame.set(g, { total: 0, calls: 0, moveCalls: 0, chatCalls: 0 });
    const e = byGame.get(g);
    e.total += r.total_tokens;
    e.calls += 1;
    if (r.route === '/api/move') e.moveCalls += 1;
    if (r.route === '/api/chat') e.chatCalls += 1;
  }
  const games = [...byGame.entries()].map(([id, e]) => ({ id, ...e, perTurn: e.moveCalls ? Math.round(e.total / e.moveCalls) : null }));
  games.sort((a, b) => b.total - a.total);

  const totalTokens = games.reduce((s, g) => s + g.total, 0);
  const totalCalls = games.reduce((s, g) => s + g.calls, 0);
  const avgPerGame = Math.round(totalTokens / games.length);
  const avgCallsPerGame = Math.round(totalCalls / games.length);
  console.log('\nPer-game stats:');
  console.log(`  distinct games:      ${fmt(games.length)}`);
  console.log(`  avg tokens/game:     ${fmt(avgPerGame)}`);
  console.log(`  avg calls/game:      ${fmt(avgCallsPerGame)}`);

  // Per-turn (move-call) average — tokens spent per AI move decision
  const moveRows = gameRows.filter((r) => r.route === '/api/move');
  if (moveRows.length > 0) {
    const moveTokens = moveRows.reduce((s, r) => s + r.total_tokens, 0);
    const avgPerTurn = Math.round(moveTokens / moveRows.length);
    console.log(`  per-turn (move):     ${fmt(avgPerTurn)} tokens/AI-move  (${fmt(moveRows.length)} move-calls)`);
  }

  console.log('\nTop 5 games by total tokens:');
  console.log('  rank | total tokens | calls (move+chat) | gameId');
  for (const [i, g] of games.slice(0, 5).entries()) {
    console.log(`  #${i + 1}   | ${fmt(g.total).padStart(7)}     | ${fmt(g.calls).padStart(3)} (${g.moveCalls}+${g.chatCalls})    | ${g.id}`);
  }
}

function summarizeByModel(rows) {
  const byModel = new Map();
  for (const r of rows) {
    if (!byModel.has(r.model)) byModel.set(r.model, { total: 0, calls: 0 });
    const e = byModel.get(r.model);
    e.total += r.total_tokens;
    e.calls += 1;
  }
  if (byModel.size <= 1) return;
  console.log('\nBreakdown by model:');
  for (const [model, e] of byModel.entries()) {
    console.log(`  ${model.padEnd(28)} calls=${fmt(e.calls).padStart(6)}  total=${fmt(e.total).padStart(7)}`);
  }
}

const rows = await fetchRows();
console.log(`LLM usage stats (since: ${since})`);
console.log(`window rows: ${fmt(rows.length)}`);

summarize('Overall', rows);
summarizeByRoute(rows);
summarizeByModel(rows);
summarizeByGame(rows);

const first = rows[0]?.created_at;
const last = rows[rows.length - 1]?.created_at;
if (first && last) {
  console.log(`\nwindow: ${first}  →  ${last}`);
}