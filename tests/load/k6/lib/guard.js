export function assertSafeLoadTarget(baseUrl, allowRemoteFlag) {
  const match = String(baseUrl ?? '').match(
    /^(https?):\/\/(\[[0-9a-f:]+\]|[^/:?#\s]+)(?::(\d+))?(?:[/?#].*)?$/i,
  );
  if (!match) {
    throw new Error(`Invalid BASE_URL for load testing: ${baseUrl}`);
  }

  const protocol = match[1].toLowerCase();
  const host = match[2].toLowerCase();
  const forbiddenHosts = ['accounts.google.com', 'oauth2.googleapis.com', 'openrouter.ai'];
  if (forbiddenHosts.some((blocked) => host === blocked || host.endsWith('.' + blocked))) {
    throw new Error(`Load testing against external provider host is strictly forbidden: ${host}`);
  }

  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  if (!isLoopback && allowRemoteFlag !== '1') {
    throw new Error(
      `Non-loopback BASE_URL (${host}) requires explicit staging approval IS488_ALLOW_LOAD_TARGET=1`,
    );
  }

  if (!isLoopback && protocol !== 'https') {
    throw new Error(`Remote staging target must use HTTPS: ${baseUrl}`);
  }
}
