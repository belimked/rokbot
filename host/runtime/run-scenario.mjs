import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Which kind of background run a model session belongs to.
 *
 * The shipped Harness builds the createSession options itself and drops run options it does not
 * know (`isProactiveCheckIn`); `inAutomationRun` there is a property of the runner, not of the run.
 * So a proactive check-in or a routine arrived as a plain chat session: it ignored the configured
 * scenario route and ran on the Bot's main model. The Harness does pass the run's requestSource
 * ('proactive', 'automation'), which covers both except a webhook routine ('event', shared with the
 * Host's own summarize run). The runner wrapper in local-harness-bridge.mjs therefore also records
 * the run here, and the session factory reads it in the same async context.
 */
const storage = new AsyncLocalStorage();

/** 'proactive', 'automation' or null for the options a run was started with. */
export function runScenarioFromOptions(options) {
  if (options?.isProactiveCheckIn === true || options?.requestSource === 'proactive') return 'proactive';
  if (options?.inAutomationRun === true || options?.requestSource === 'automation') return 'automation';
  return null;
}

/** Run fn with the kind of run `options` describe visible to sessions it creates (a plain run clears it). */
export function withRunScenario(options, fn) {
  const scenario = runScenarioFromOptions(options);
  return storage.run(scenario ? Object.freeze({ scenario, requestSource: options?.requestSource }) : undefined, fn);
}

/**
 * The recorded run kind for a session with these options. Only taken when the session carries the
 * same requestSource as the recorded run, so a context the Harness carried into another run's work
 * (a queue started inside a check-in) cannot put a user's turn on the check-in route.
 */
export function currentRunScenario(sessionOptions) {
  const run = storage.getStore();
  if (!run) return null;
  return (sessionOptions?.requestSource ?? undefined) === (run.requestSource ?? undefined) ? run.scenario : null;
}
