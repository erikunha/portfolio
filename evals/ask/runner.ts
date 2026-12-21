#!/usr/bin/env tsx

import { runEvaluation } from '@/evals/ask/run-evaluation';

runEvaluation({
  env: process.env,
  post: async (request) => (await import('@/app/api/ask/route')).POST(request),
}).catch((err) => {
  console.error('ask-eval: fatal error', err);
  process.exit(1);
});
