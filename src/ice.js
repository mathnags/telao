// ICE servers: free public STUN always; TURN only if configured in .env (needed behind CGNAT / 4G).
function buildIceServers(env = process.env) {
  const servers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const urls = (env.TURN_URLS || '').split(',').map((u) => u.trim()).filter(Boolean);
  if (urls.length) {
    if (!env.TURN_USERNAME || !env.TURN_CREDENTIAL) throw new Error('TURN_URLS set but TURN_USERNAME/TURN_CREDENTIAL missing in .env');
    if (urls.some((u) => !/^turns?:/.test(u))) throw new Error('TURN_URLS entries must start with turn: or turns:');
    servers.push({ urls, username: env.TURN_USERNAME, credential: env.TURN_CREDENTIAL });
  }
  return servers;
}

module.exports = { buildIceServers };
