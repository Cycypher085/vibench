/** key: the setting the value is of (agy_proxy has the same format). */
export function validateClaudeProxy(value: string, key = 'claude_proxy'): string {
  if (value === 'none') return value;
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname)
    throw new Error(`${key} must be an HTTP or HTTPS proxy URL; SOCKS is not supported`);
  return value;
}

/**
 * Applied both to the process environment and the CLI flag-settings env layer. NO_PROXY holds exactly
 * `direct`, the hosts of the session's own MCP servers (v23), and is empty without them: an inherited
 * value would let anything past the proxy.
 */
export function claudeEnvironment(proxy: string, inherited: Record<string, string | undefined>, direct: readonly string[] = []): Record<string, string | undefined> {
  validateClaudeProxy(proxy);
  proxy = proxy === 'none' ? '' : proxy;
  const noProxy = direct.join(',');
  return { ...inherited, HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy,
    NO_PROXY: noProxy, no_proxy: noProxy, ALL_PROXY: '', all_proxy: '' };
}
