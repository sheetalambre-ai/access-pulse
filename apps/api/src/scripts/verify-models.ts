import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';

const strict = process.argv.includes('--strict');

async function main(): Promise<void> {
  console.log('\nAccessPulse — Gemini Model Availability Smoke Test');
  console.log('--------------------------------------------------');
  console.log('Configured candidate IDs (from env / blueprint defaults):');
  console.log(`  video      : ${MODEL_CONFIG.video}`);
  console.log(`  live       : ${MODEL_CONFIG.live}`);
  console.log(`  tts        : ${MODEL_CONFIG.tts}`);
  console.log(`  transcribe : ${MODEL_CONFIG.transcribe}`);
  console.log(`  report     : ${MODEL_CONFIG.report}`);
  console.log(`  apiVersion : ${MODEL_CONFIG.apiVersion}\n`);

  if (!hasGeminiApiKey()) {
    console.log('SKIPPED: GEMINI_API_KEY is not set.');
    console.log('Next step: copy .env.example to .env, add your Google AI Studio GEMINI_API_KEY,');
    console.log('and re-run: npm run verify:models\n');
    if (strict) process.exit(1);
    return;
  }

  try {
    const ai = getGenAIClient({ beta: MODEL_CONFIG.apiVersion === 'v1beta' });
    const available = new Set<string>();
    const pager = await ai.models.list();

    for await (const model of pager) {
      if (model.name) {
        const clean = model.name.replace(/^models\//, '');
        available.add(clean);
      }
    }

    console.log(`Found ${available.size} models enabled on your API key.\n`);

    const entries: Array<[string, string]> = [
      ['video', MODEL_CONFIG.video],
      ['live', MODEL_CONFIG.live],
      ['tts', MODEL_CONFIG.tts],
      ['transcribe', MODEL_CONFIG.transcribe],
      ['report', MODEL_CONFIG.report],
    ];

    let missingCount = 0;
    for (const [role, id] of entries) {
      const found = available.has(id);
      if (!found) missingCount += 1;
      console.log(`  [${found ? 'FOUND    ' : 'NOT FOUND'}] ${role.padEnd(11)} -> ${id}`);
    }

    if (missingCount > 0) {
      console.log('\nSuggested matching models available on your key:');
      const relevant = [...available]
        .filter((m) => /gemini-(3|4|helium|live|transcribe)|tts/i.test(m))
        .sort()
        .slice(0, 30);
      for (const m of relevant) {
        console.log(`  - ${m}`);
      }
      console.log('\nUpdate the corresponding GEMINI_*_MODEL values in .env and re-run.\n');
      if (strict) process.exit(1);
    } else {
      console.log('\nAll candidate model IDs are available on your API key.\n');
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`ERROR querying Gemini models API: ${message}`);
    process.exit(1);
  }
}

main();
