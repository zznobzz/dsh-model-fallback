/**
 * Offline check of the model-fallback plugin: no profile writes, no network.
 *
 * The Host half is loaded straight from the workspace copy, schemastery through
 * its own bundled dependency. `llm` is faked: one upstream chunk sequence per
 * guarded attempt, one fallback stream, and a route resolver.
 */
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = path.join(here, '..');
const plugin = await import(pathToFileURL(path.join(bundle, 'index.js')).href);

const PRIMARY = { provider: 'main-provider', model: 'main-model' };
const FALLBACK = { provider: 'fallback-provider', model: 'fallback-model' };
const results = [];

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : ` — ${detail}`}`);
}

/* ---------- configuration schema ---------- */

const schema = plugin.Config['~standard'];
const delivered = {
  enabled: true,
  mode: 'any',
  failureThreshold: 1,
  probeIntervalMs: 60000,
  requireNoOutput: true,
  keepReasoningEffort: true,
  primary: { provider: PRIMARY.provider },
  fallback: FALLBACK,
};
const cast = schema.validate(delivered);
check('the delivered patch config validates', !cast.issues, JSON.stringify(cast.issues ?? null));
check('volatile fields arrive as live references', typeof cast.value?.mode?.get === 'function' && typeof cast.value?.fallback?.get === 'function');
check('omitted codes take the transient default', JSON.stringify(cast.value?.codes?.get?.() ?? cast.value?.codes) === JSON.stringify(plugin.DEFAULT_CODES), String(JSON.stringify(cast.value?.codes?.get?.() ?? cast.value?.codes)));
check('an unknown mode is refused', !!schema.validate({ ...delivered, mode: 'sometimes' }).issues);
check('an empty code selection is refused', !!schema.validate({ ...delivered, codes: [] }).issues);
check('a threshold below one is refused', !!schema.validate({ ...delivered, failureThreshold: 0 }).issues);
check('a fallback route without a model is refused', !!schema.validate({ ...delivered, fallback: { provider: 'x' } }).issues);
check('a custom provider code is admitted', !schema.validate({ ...delivered, codes: ['HTTP_503'] }).issues);

/* ---------- runtime harness ---------- */

/** One live Config reference, as the Loader hands volatile fields to a plugin. */
function ref(value) {
  const box = { value };
  return {
    get: () => box.value,
    set: (next) => { box.value = next; },
  };
}

function toConfig(fields) {
  const config = {};
  for (const [key, value] of Object.entries(fields)) config[key] = ref(value);
  return config;
}

function starting(overrides = {}) {
  return toConfig({
    enabled: true,
    mode: 'transient',
    codes: [...plugin.DEFAULT_CODES],
    failureThreshold: 1,
    probeIntervalMs: plugin.DEFAULT_PROBE_INTERVAL_MS,
    requireNoOutput: true,
    keepReasoningEffort: true,
    fallback: FALLBACK,
    ...overrides,
  });
}

const usage = { type: 'usage', usage: { inputTokens: 10, outputTokens: 2 } };
const errFinish = (code) => ({ type: 'finish', reason: { kind: 'error', failure: { code, message: `${code} hit` } } });
const textDelta = { type: 'text-delta', index: 0, text: 'partial' };
const okFinish = { type: 'finish', reason: { kind: 'stop' } };
const abortFinish = { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: 'stopped' } } };
const FALLBACK_CHUNKS = [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text: 'from fallback' },
  { type: 'block-end', index: 0, block: { type: 'text', text: 'from fallback' } },
  { type: 'usage', usage: { inputTokens: 11, outputTokens: 3 } },
  { type: 'finish', reason: { kind: 'stop' } },
];

/** The plugin now reads the clock, so the harness owns it. */
let clock = 1_000_000;
const now = () => clock;

function boot(config, options = {}) {
  const state = {
    primaryAttempts: 0,
    fallbackRequests: [],
    logs: [],
    upstream: [],
    modelInfo: { reasoning: { efforts: [{ id: 'low' }, { id: 'medium' }] } },
    resolveError: options.resolveError,
  };
  const ctx = {
    on(event, handler) {
      state.listeners = state.listeners ?? [];
      state.listeners.push({ event, handler });
      return () => { state.listeners = state.listeners.filter((entry) => entry.handler !== handler); };
    },
    effect(setup) {
      const cleanup = setup();
      if (typeof cleanup === 'function') (state.cleanups ??= []).push(cleanup);
    },
    logger: {
      info(message) { state.logs.push(['info', message]); },
      warn(message) { state.logs.push(['warn', message]); },
      error(message) { state.logs.push(['error', message]); },
    },
    llm: {
      resolveModelInfo(provider, model) {
        state.resolved = [provider, model];
        if (state.resolveError !== undefined) return Promise.reject(state.resolveError);
        return Promise.resolve(options.modelInfo ?? state.modelInfo);
      },
      stream(request) {
        state.fallbackRequests.push(request);
        // A fresh iterator per dispatch, exactly like a real stream entry point.
        return (async function* () {
          for (const chunk of options.fallbackChunks ?? FALLBACK_CHUNKS) yield chunk;
        })();
      },
    },
  };
  plugin.apply(ctx, config);
  state.config = config;
  return state;
}

/** Queue the guarded attempts one dispatch consumes, then drive the listener. */
async function attempt(state, options, chunkGroups, throwAt) {
  const sequences = Array.isArray(chunkGroups[0]) ? chunkGroups : [chunkGroups];
  const upstreams = sequences.map((sequence) => ({
    sequence,
    consumed: false,
    async *[Symbol.asyncIterator]() {
      this.consumed = true;
      for (const chunk of this.sequence) {
        if (throwAt !== undefined && throwAt === chunk) throw Object.assign(new Error('boom'), { failure: { code: 'SERVER', message: 'boom' } });
        yield chunk;
      }
    },
  }));
  const previous = globalThis.Date.now;
  globalThis.Date.now = now;
  let out = [];
  let thrown;
  try {
    const handler = state.listeners[0].handler;
    for (let index = 0; index < upstreams.length; index += 1) {
      const upstream = upstreams[index];
      let started = false;
      const stream = handler.call(state, options, () => {
        started = true;
        return upstream;
      });
      if (!started) upstream.consumed = false;
      out = [];
      try {
        for await (const chunk of stream) out.push(chunk.type === 'finish' ? `finish:${chunk.reason.kind}` : chunk.type);
      } catch (error) {
        thrown = error;
      }
      // Only the final request's output and attempt record are reported.
      state.lastConsumed = upstream.consumed;
      state.lastStarted = started;
    }
  } finally {
    globalThis.Date.now = previous;
  }
  return { out, thrown, upstreams, lastStarted: state.lastStarted, lastConsumed: state.lastConsumed };
}

const baseOptions = () => ({ ...PRIMARY, messages: [], reasoningEffort: 'medium', maxTokens: 4096 });

/* ---------- immediate switch-over (threshold 1) ---------- */
{
  const state = boot(starting({ mode: 'any' }));
  const { out } = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  check('a provider failure fails over on the first attempt', out.join(',') === 'block-start,text-delta,block-end,usage,finish:stop', out.join(','));
  check('the failover request names the fallback route', state.fallbackRequests[0]?.provider === FALLBACK.provider && state.fallbackRequests[0]?.model === FALLBACK.model);
  check('the failover keeps messages and the output cap', state.fallbackRequests[0]?.maxTokens === 4096 && Array.isArray(state.fallbackRequests[0]?.messages));
  check('the failed attempt usage is not forwarded', out.filter((type) => type === 'usage').length === 1, out.join(','));
  check('a supported reasoning effort is reused', state.fallbackRequests[0]?.reasoningEffort === 'medium', String(state.fallbackRequests[0]?.reasoningEffort));
  check('switch-over is logged with the failure code', state.logs.some(([, message]) => String(message).includes('switched') && String(message).includes('RATE_LIMIT')));
}

/* ---------- live configuration ---------- */
{
  const config = starting({ mode: 'any' });
  const state = boot(config);
  config.failureThreshold.set(2);
  const { out } = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  check('a raised threshold is read live', state.fallbackRequests.length === 0 && out.join(',') === 'usage,finish:error', out.join(','));
  config.failureThreshold.set(1);
  const second = await attempt(state, baseOptions(), [[errFinish('RATE_LIMIT')]]);
  check('a lowered threshold switches over again', second.out.join(',').endsWith('finish:stop') && state.fallbackRequests.length === 1);
}
{
  const config = starting({ mode: 'transient', codes: ['QUOTA'], failureThreshold: 1 });
  const state = boot(config);
  const before = await attempt(state, baseOptions(), [[errFinish('RATE_LIMIT')]]);
  config.mode.set('any');
  const after = await attempt(state, baseOptions(), [[errFinish('RATE_LIMIT')]]);
  check('mode selection applies without a reload', before.out.join(',') === 'finish:error' && after.out.join(',').endsWith('finish:stop'), `${before.out.join(',')} | ${after.out.join(',')}`);
  const codeState = boot(starting({ mode: 'transient', codes: ['QUOTA'] }));
  const excluded = await attempt(codeState, baseOptions(), [[errFinish('RATE_LIMIT')]]);
  codeState.config.codes.set(['RATE_LIMIT']);
  const included = await attempt(codeState, baseOptions(), [[errFinish('RATE_LIMIT')]]);
  check('code selection applies without a reload', excluded.out.join(',') === 'finish:error' && included.out.join(',').endsWith('finish:stop'), `${excluded.out.join(',')} | ${included.out.join(',')}`);
}

/* ---------- mode and code selection ---------- */
{
  const state = boot(starting({ mode: 'transient', codes: ['RATE_LIMIT', 'SERVER'] }));
  const quota = await attempt(state, baseOptions(), [[usage, errFinish('QUOTA')]]);
  check('an unselected code never switches over', state.fallbackRequests.length === 0 && quota.out.join(',') === 'usage,finish:error', quota.out.join(','));
  const selected = await attempt(state, baseOptions(), [[usage, errFinish('SERVER')]]);
  check('a selected code switches over', selected.out.join(',').endsWith('finish:stop'), selected.out.join(','));
}
{
  const state = boot(starting({ mode: 'any' }));
  await attempt(state, baseOptions(), [[usage, errFinish('INVALID_REQUEST')]]);
  check('any mode also covers codes outside the published list', state.fallbackRequests.length === 1);
}

/* ---------- counting to the threshold ---------- */
{
  const state = boot(starting({ mode: 'any', failureThreshold: 3 }));
  const first = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  const second = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  check('the first two failures stay on the guarded route', state.fallbackRequests.length === 0
    && first.out.join(',') === 'usage,finish:error' && second.out.join(',') === 'usage,finish:error', `${first.out.join(',')} | ${second.out.join(',')}`);
  const third = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  check('the third failure switches over', third.out.join(',').endsWith('finish:stop') && state.fallbackRequests.length === 1);
}

/* ---------- the failover window ---------- */
{
  const state = boot(starting({ mode: 'any', probeIntervalMs: 60_000 }));
  await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  clock += 1_000;
  const inside = await attempt(state, baseOptions(), [[]]);
  check('inside the window the guarded route is not attempted at all', state.fallbackRequests.length === 2 && inside.lastStarted === false, `started: ${String(inside.lastStarted)}`);
  check('inside the window the fallback serves', inside.out.join(',').endsWith('finish:stop'), inside.out.join(','));
  clock += 120_000;
  const after = await attempt(state, baseOptions(), [[textDelta, okFinish]]);
  check('after the window the guarded route is probed again', after.out.join(',') === 'text-delta,finish:stop', after.out.join(','));
  check('a healthy probe closes the window', state.fallbackRequests.length === 2);
  clock += 1_000;
  const later = await attempt(state, baseOptions(), [[textDelta, okFinish]]);
  check('later requests stay on the guarded route', later.lastStarted === true && later.out.join(',') === 'text-delta,finish:stop', `${String(later.lastStarted)} | ${later.out.join(',')}`);
}

/* ---------- partial output stays at the step boundary ---------- */
{
  const state = boot(starting({ mode: 'any' }));
  const { out } = await attempt(state, baseOptions(), [[textDelta, errFinish('SERVER')]]);
  check('a streamed attempt is never merged with the fallback', out.join(',') === 'text-delta,finish:error' && state.fallbackRequests.length === 0, out.join(','));
  check('a streamed attempt still counts toward the threshold', state.logs.some(([, message]) => String(message).includes('after streaming output')));
}
{
  const state = boot(starting({ mode: 'any', requireNoOutput: false }));
  const { out } = await attempt(state, baseOptions(), [[textDelta, errFinish('SERVER')]]);
  check('requireNoOutput off allows a mid-stream takeover', out.join(',').endsWith('finish:stop') && state.fallbackRequests.length === 1, out.join(','));
}

/* ---------- cancellation ---------- */
{
  const state = boot(starting({ mode: 'any' }));
  const controller = new AbortController();
  controller.abort();
  const { out } = await attempt(state, { ...baseOptions(), signal: controller.signal }, [errFinish('RATE_LIMIT')]);
  check('an aborted turn is not re-routed', state.fallbackRequests.length === 0 && out.join(',') === 'finish:error', out.join(','));
}
{
  const state = boot(starting({ mode: 'any' }));
  const { out } = await attempt(state, baseOptions(), [abortFinish]);
  check('an aborted finish chunk is passed through untouched', out.join(',') === 'finish:aborted' && state.fallbackRequests.length === 0, out.join(','));
}

/* ---------- disabled and unusable policy ---------- */
{
  const state = boot(starting({ enabled: false }));
  const { out } = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  check('enabled false leaves every route alone', out.join(',') === 'usage,finish:error' && state.fallbackRequests.length === 0, out.join(','));
}
{
  const state = boot(starting({ mode: 'any' }), { resolveError: new Error('NO_ADAPTER') });
  const { out } = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  check('an unavailable fallback keeps the original failure', out.join(',') === 'usage,finish:error' && state.fallbackRequests.length === 0, out.join(','));
  check('an unavailable fallback is reported', state.logs.some(([level, message]) => level === 'warn' && String(message).includes('unavailable')));
}
{
  const state = boot(starting({ mode: 'any', fallback: undefined }));
  const { out } = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  check('an unusable policy passes the request through', out.join(',') === 'usage,finish:error' && state.fallbackRequests.length === 0, out.join(','));
}

/* ---------- guarded route selection ---------- */
{
  const state = boot(starting({ mode: 'any', primary: { provider: PRIMARY.provider } }));
  const { out } = await attempt(state, { provider: 'anthropic', model: 'claude-sonnet-4-5', messages: [] }, [[errFinish('SERVER')]]);
  check('a named primary guard ignores other providers', state.fallbackRequests.length === 0 && out.join(',') === 'finish:error', out.join(','));
}
{
  const state = boot(starting({ mode: 'any', primary: undefined }));
  await attempt(state, { provider: 'openai', model: 'gpt-6-sol', messages: [] }, [errFinish('SERVER')]);
  check('without a primary guard every other route is watched', state.fallbackRequests.length === 1);
}
{
  const state = boot(starting({ mode: 'any', primary: undefined }));
  const { out } = await attempt(state, { ...FALLBACK, messages: [] }, [usage, errFinish('SERVER')]);
  check('the fallback route is never re-routed', state.fallbackRequests.length === 0 && out.join(',') === 'usage,finish:error', out.join(','));
}
{
  const state = boot(starting({ mode: 'any', primary: { provider: PRIMARY.provider, model: 'other-model' } }));
  const { out } = await attempt(state, baseOptions(), [[usage, errFinish('RATE_LIMIT')]]);
  check('a primary model pin narrows the guard', state.fallbackRequests.length === 0 && out.join(',') === 'usage,finish:error', out.join(','));
}

/* ---------- thrown adapter failures ---------- */
{
  const state = boot(starting({ mode: 'any' }));
  const { out } = await attempt(state, baseOptions(), ['throw'], 'throw');
  check('a thrown provider failure switches over', state.fallbackRequests.length === 1 && out.join(',').endsWith('finish:stop'), out.join(','));
}
{
  const state = boot(starting({ mode: 'transient', codes: ['RATE_LIMIT'] }));
  const { thrown } = await attempt(state, baseOptions(), ['throw'], 'throw');
  check('a thrown failure with an unselected code keeps throwing', thrown !== undefined && thrown.message === 'boom', String(thrown?.message));
}

/* ---------- effort and success passthrough ---------- */
{
  const state = boot(starting({ mode: 'any', keepReasoningEffort: false }));
  await attempt(state, { ...baseOptions(), reasoningEffort: 'medium' }, [errFinish('RATE_LIMIT')]);
  check('keepReasoningEffort off drops the effort', state.fallbackRequests[0]?.reasoningEffort === undefined);
}
{
  const state = boot(starting({ mode: 'any' }));
  const { out } = await attempt(state, baseOptions(), [[textDelta, usage, okFinish]]);
  check('a successful request is passed through unchanged', out.join(',') === 'text-delta,usage,finish:stop' && state.fallbackRequests.length === 0, out.join(','));
}
{
  const state = boot(starting({ mode: 'any' }));
  await attempt(state, { ...baseOptions(), reasoningEffort: 'ultra' }, [errFinish('RATE_LIMIT')]);
  check('an effort the fallback model lacks is dropped', state.fallbackRequests[0]?.reasoningEffort === undefined, String(state.fallbackRequests[0]?.reasoningEffort));
}

/* ---------- lifecycle ---------- */
{
  const state = boot(starting({ mode: 'any' }));
  check('one llm/stream listener is registered', (state.listeners ?? []).length === 1 && state.listeners[0].event === 'llm/stream');
  state.cleanups.forEach((cleanup) => cleanup());
  check('disposal removes the listener', (state.listeners ?? []).length === 0);
}

const failed = results.filter((entry) => !entry.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
