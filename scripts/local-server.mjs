export function localPort(value, fallback) {
  if (value === undefined) return fallback;
  if (!/^[0-9]{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535)
    throw new Error('PORT must be a whole number between 1 and 65535.');
  return Number(value);
}

// CLI only: factories remain safe to import without listening or installing handlers.
export function launchLocalServer(server, {defaultPort, label, notice, shutdownMs = 5000}) {
  let port;
  try {port = localPort(process.env.PORT, defaultPort);}
  catch (error) {console.error(error.message); process.exitCode = 1; return;}
  const sockets = new Set();
  let stopping = false;
  const cleanup = () => {
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
  };
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    const timer = setTimeout(() => {
      for (const socket of sockets) socket.destroy();
      cleanup();
      process.exit(0);
    }, shutdownMs);
    server.close(() => {
      clearTimeout(timer);
      cleanup();
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.on('request', (_request, response) => response.once('finish', () => {
    if (stopping) setImmediate(() => server.closeIdleConnections());
  }));
  server.once('error', error => {
    cleanup();
    console.error(`Local server could not start (${error.code || 'unknown error'}).`);
    process.exitCode = 1;
  });
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  server.listen(port, '127.0.0.1', () => console.log(`${label}: http://127.0.0.1:${port} (${notice})`));
}
