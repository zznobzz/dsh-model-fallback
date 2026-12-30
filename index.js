/**
 * Model failover for DeepSeek Harness.
 *
 * DeepSeek Harness ships no fallback-model knob: `dsh-agent-default-model` owns
 * exactly one route, and `dsh-llm-retry` only re-runs the same request. This
 * plugin adds the missing piece at the `llm/stream` seam, whose contract says a
 * listener "may short-circuit the call or route a mutable one-shot request
 * before lookup".
 *
 * Every field below is volatile, so Settings > Models changes it live and the
 * next request already runs under the new policy.
 *
 *   enabled           take over at all
 *   mode              'any'       — any provider failure may switch over
 *                     'transient' — only the selected failure codes may
 *   codes             selectable codes in 'transient' mode
 *   failureThreshold  qualifying failures on the guarded route before the
 *                     plugin switches to the fallback route
 *   probeIntervalMs   failover window; after it one request is again attempted
 *                     on the guarded route
 *   requireNoOutput   never merge two attempts into one step: while the failed
 *                     attempt already streamed content the failure is left to
 *                     the agent loop's own recovery
 *   keepReasoningEffort  reuse the primary effort when the fallback model offers it
 *   fallback          required route that takes over
 *   primary           guarded route; omit to guard every route except `fallback`
 *
 * @module @zznobzz/dsh-model-fallback
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

/**
 * Resolve the harness schema library.
 *
 * A bundle installed from a directory outside the profile is linked rather than
 * copied, so a bare specifier may not see the profile's own copy. Try the
 * normal resolution first, then the profile, DSH installation and executable
 * anchors; at each anchor prefer `require` (works in every host and against the
 * asar-packaged install) and fall back to a file-URL dynamic import.
 * Total failure is tolerated: without a schema the Loader hands the row's raw
 * config to `apply`, the defaults below still read correctly, and only the
 * Settings form is unavailable instead of the whole plugin.
 */
async function loadSchema() {
  const attempts = [() => import('@deepseek-ai/schemastery')];
  const exeDir = path.dirname(process.execPath);
  const anchors = [
    process.env.DSH_PROFILE_DIR,
    process.env.DSH_INSTALL_DIR,
    path.join(exeDir, 'resources', 'app.asar'),
    path.join(exeDir, 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'),
  ];
  for (const anchor of anchors) {
    if (!anchor) continue;
    attempts.push(async () => {
      const require = createRequire(path.join(anchor, 'package.json'));
      try {
        const required = require('@deepseek-ai/schemastery');
        if (required !== undefined) return { default: required };
      } catch {}
      return import(pathToFileURL(require.resolve('@deepseek-ai/schemastery')).href);
    });
  }
  let lastFailure;
  for (const attempt of attempts) {
    try {
      const loaded = await attempt();
      if (loaded?.default !== undefined) return loaded.default;
    } catch (error) {
      lastFailure = error;
    }
  }
  void lastFailure;
  return undefined;
}

const z = await loadSchema();

export const name = '@zznobzz/dsh-model-fallback';
export const inject = ['llm'];

/** Codes the harness publishes as retry-policy choices; any other code string is also accepted. */
export const KNOWN_CODES = [
  'EMPTY_RESPONSE',
  'MALFORMED_RESPONSE',
  'QUOTA',
  'RATE_LIMIT',
  'SERVER',
  'STREAM_CLOSED',
  'TIMEOUT',
  'TRANSPORT',
];

/** Transient default, matching the bounded retry mode of `dsh-llm-retry`. */
export const DEFAULT_CODES = ['EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT'];

export const DEFAULT_PROBE_INTERVAL_MS = 60_000;

/** One `{ provider, model }` route pair. */
const routeSchema = (modelRequired) => z.object({
  provider: z.string().min(1).required(),
  model: modelRequired ? z.string().min(1).required() : z.string().min(1),
});

export const Config = z?.object({
  /** Take over at all. Off leaves every request on its selected route. */
  enabled: z.boolean().default(true).volatile(),
  /** 'any': any provider failure. 'transient': only the selected codes below. */
  mode: z.union([z.const('any'), z.const('transient')]).default('transient').volatile(),
  /** Failure codes allowed to switch over in 'transient' mode. */
  codes: z
    .array(z.union([...KNOWN_CODES.map((code) => z.const(code)), z.string().min(1)]))
    .min(1)
    .default([...DEFAULT_CODES])
    .volatile(),
  /** Qualifying failures on the guarded route before switching to the fallback route. */
  failureThreshold: z.number().step(1).min(1).max(1000).default(1).volatile(),
  /** Failover window before the guarded route gets one new attempt, in milliseconds. */
  probeIntervalMs: z.number().step(1).min(1000).max(86_400_000).default(DEFAULT_PROBE_INTERVAL_MS).volatile(),
  /** Switch over only while the failed attempt streamed no content. */
  requireNoOutput: z.boolean().default(true).volatile(),
  /** Reuse the primary request's reasoning effort when the fallback model offers it. */
  keepReasoningEffort: z.boolean().default(true).volatile(),
  /** Route that takes over. */
  fallback: routeSchema(true).required().volatile(),
  /** Guarded route. Omit to guard every route except `fallback`. */
  primary: routeSchema(false).volatile(),
});

/** Chunk types that prove the provider already produced model-visible output. */
const CONTENT_CHUNK_TYPES = new Set(['block-start', 'block-end', 'text-delta', 'reasoning-delta', 'tool-call-delta']);

/** Read one Config value through its volatile reference. */
function peek(value) {
  return value && typeof value.get === 'function' ? value.get() : value;
}

/**
 * Snapshot the live policy.
 * @returns the policy, or `undefined` when the fallback route is unusable.
 */
function policy(config) {
  const fallback = peek(config.fallback);
  if (fallback === undefined || typeof fallback.provider !== 'string' || !fallback.provider
    || typeof fallback.model !== 'string' || !fallback.model) return undefined;
  const primary = peek(config.primary);
  const codes = peek(config.codes);
  const threshold = Number(peek(config.failureThreshold));
  const probe = Number(peek(config.probeIntervalMs));
  return {
    enabled: peek(config.enabled) !== false,
    mode: peek(config.mode) === 'any' ? 'any' : 'transient',
    codes: Array.isArray(codes) && codes.length > 0 ? new Set(codes.filter((code) => typeof code === 'string' && code)) : new Set(DEFAULT_CODES),
    failureThreshold: Number.isFinite(threshold) && threshold >= 1 ? Math.trunc(threshold) : 1,
    probeIntervalMs: Number.isFinite(probe) && probe >= 1000 ? Math.trunc(probe) : DEFAULT_PROBE_INTERVAL_MS,
    requireNoOutput: peek(config.requireNoOutput) !== false,
    keepReasoningEffort: peek(config.keepReasoningEffort) !== false,
    fallback: { provider: fallback.provider, model: fallback.model },
    primary: primary !== undefined && typeof primary.provider === 'string' && primary.provider
      ? { provider: primary.provider, ...(typeof primary.model === 'string' && primary.model ? { model: primary.model } : {}) }
      : undefined,
  };
}

/**
 * @param ctx - plugin context owning the `llm/stream` listener.
 * @param config - this row's live configuration.
 */
export function apply(ctx, config) {
  /** Per guarded route: qualifying failures so far and the end of the failover window. */
  const circuits = new Map();

  function circuitOf(key) {
    let circuit = circuits.get(key);
    if (circuit === undefined) circuits.set(key, (circuit = { failures: 0, openUntil: 0 }));
    return circuit;
  }

  /** Resolve one request against the live policy and its circuit. */
  function inspect(options, now) {
    const route = policy(config);
    if (route === undefined || !route.enabled) return undefined;
    if (options.provider === route.fallback.provider && options.model === route.fallback.model) return undefined;
    const { primary } = route;
    if (primary !== undefined && options.provider !== primary.provider) return undefined;
    if (primary?.model !== undefined && options.model !== primary.model) return undefined;
    return { route, circuit: circuitOf(`${options.provider}/${options.model}`) };
  }

  /** Whether one failure may switch over under the live mode and code selection. */
  function qualifies(route, failure) {
    return failure !== undefined && typeof failure.code === 'string'
      && (route.mode === 'any' || route.codes.has(failure.code));
  }

  /**
   * Copy the request onto the fallback route.
   * @returns the fallback request, or `undefined` when that route cannot serve it.
   */
  async function fallbackRequest(options) {
    const route = policy(config);
    if (route === undefined) return undefined;
    let info;
    try {
      info = await ctx.llm.resolveModelInfo(route.fallback.provider, route.fallback.model, options.signal);
    } catch (error) {
      ctx.logger.warn(
        `model-fallback: route ${route.fallback.provider}/${route.fallback.model} is unavailable (%s); leaving the request on its own route`,
        error?.message ?? error,
      );
      return undefined;
    }
    const request = { ...options, provider: route.fallback.provider, model: route.fallback.model };
    delete request.reasoningEffort;
    const effort = options.reasoningEffort;
    if (effort !== undefined && route.keepReasoningEffort) {
      const efforts = info?.reasoning?.efforts ?? [];
      if (efforts.some((entry) => entry.id === effort)) request.reasoningEffort = effort;
    }
    return request;
  }

  /** While the failover window is open, the fallback route serves without trying the guarded one. */
  async function* switchedOver(options, next) {
    const request = await fallbackRequest(options);
    // An unusable fallback must not invent a failure: the guarded route still serves.
    if (request === undefined) {
      yield* next();
      return;
    }
    ctx.logger.info(
      `model-fallback: ${options.provider}/${options.model} is in its failover window; serving this request on ${request.provider}/${request.model}`,
    );
    for await (const chunk of ctx.llm.stream(request)) yield chunk;
  }

  /** Flush a buffered `usage` chunk and then one terminal chunk. */
  function* flush(pendingUsage, terminal) {
    if (pendingUsage) yield pendingUsage;
    if (terminal) yield terminal;
  }

  /** Stream the guarded attempt, count qualifying failures, and switch over when the count reaches the threshold. */
  async function* guarded(options, next, route, circuit) {
    let sawContent = false;
    let pendingUsage;
    let failure;
    let terminalChunk;
    let thrown;
    try {
      for await (const chunk of next()) {
        if (chunk.type === 'usage') {
          pendingUsage = chunk;
          continue;
        }
        if (chunk.type === 'finish') {
          if (chunk.reason?.kind === 'error' && qualifies(route, chunk.reason.failure)) {
            failure = chunk.reason.failure;
            terminalChunk = chunk;
            break;
          }
          if (chunk.reason?.kind !== 'aborted') {
            // A healthy guarded attempt retires the failover window and the count.
            circuit.failures = 0;
            circuit.openUntil = 0;
          }
          if (pendingUsage) yield pendingUsage;
          yield chunk;
          return;
        }
        if (CONTENT_CHUNK_TYPES.has(chunk.type)) sawContent = true;
        if (pendingUsage) {
          yield pendingUsage;
          pendingUsage = undefined;
        }
        yield chunk;
      }
    } catch (error) {
      // Only a provider failure fact may switch over; a middleware, cleanup, or
      // consumer error keeps its documented throw-through path.
      const observed = error?.failure?.code ? error.failure : undefined;
      if (observed === undefined || !qualifies(route, observed)) throw error;
      thrown = error;
      failure = observed;
    }
    if (failure === undefined) {
      yield* flush(pendingUsage, terminalChunk);
      return;
    }
    circuit.failures += 1;
    if (sawContent && route.requireNoOutput) {
      ctx.logger.warn(
        `model-fallback: ${options.provider}/${options.model} failed (${failure.code}) after streaming output, failure ${String(circuit.failures)} of ${String(route.failureThreshold)}; the step boundary owns this attempt`,
      );
      yield* flush(pendingUsage, terminalChunk);
      return;
    }
    if (circuit.failures < route.failureThreshold || options.signal?.aborted) {
      ctx.logger.info(
        `model-fallback: ${options.provider}/${options.model} failed (${failure.code}); ${String(circuit.failures)} of ${String(route.failureThreshold)} failures before switch-over`,
      );
      yield* flush(pendingUsage, terminalChunk);
      return;
    }
    const request = await fallbackRequest(options);
    if (request === undefined) {
      if (thrown !== undefined) throw thrown;
      yield* flush(pendingUsage, terminalChunk);
      return;
    }
    circuit.openUntil = Date.now() + route.probeIntervalMs;
    ctx.logger.info(
      `model-fallback: switched ${options.provider}/${options.model} over to ${request.provider}/${request.model} after ${String(circuit.failures)} ${failure.code} failure(s); probing the guarded route again in ${String(route.probeIntervalMs)} ms`,
    );
    for await (const chunk of ctx.llm.stream(request)) yield chunk;
  }

  const dispose = ctx.on('llm/stream', function (options, next) {
    const seen = inspect(options);
    if (seen === undefined) return next();
    if (seen.circuit.openUntil > Date.now()) return switchedOver(options, next);
    return guarded(options, next, seen.route, seen.circuit);
  });

  ctx.effect(() => dispose, 'model-fallback: remove the llm/stream listener');
}
