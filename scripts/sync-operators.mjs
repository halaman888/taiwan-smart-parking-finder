#!/usr/bin/env node
/**
 * Scheduled GitHub Actions / CLI script to probe Taiwan's top 3 parking chains
 * (Dodohome, Taiwan Parking, 24TPS) and TDX real-time availability endpoints.
 */
import { runOperatorAndTdxSync } from '../functions/_lib/parking.js';

const env = {
  TDX_CLIENT_ID: process.env.TDX_CLIENT_ID || '',
  TDX_CLIENT_SECRET: process.env.TDX_CLIENT_SECRET || '',
};

const report = await runOperatorAndTdxSync(env);
console.log(JSON.stringify(report, null, 2));
