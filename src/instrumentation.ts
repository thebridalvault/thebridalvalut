/*
 * Runs once when a server instance starts. Validates the server environment early so a bad
 * deploy shows up in the logs at boot, naming the variables and the problems, never values.
 * Requests still fail closed with 503 SERVICE_UNAVAILABLE (D-247).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { env, EnvError } = await import('@/server/env');
  try {
    env();
  } catch (e) {
    if (e instanceof EnvError) console.error(JSON.stringify({ level: 'error', msg: 'server environment is invalid', problems: e.problems }));
    else throw e;
  }
}
