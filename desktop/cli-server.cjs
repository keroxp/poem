const { createHash } = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const maxRequestBytes = 512 * 1024;

function socketPathFor(userDataDir, platform = process.platform) {
  if (platform === "win32") {
    const hash = createHash("sha256").update(path.resolve(userDataDir)).digest("hex").slice(0, 16);
    return `\\\\.\\pipe\\poem-cli-${hash}`;
  }
  return path.join(userDataDir, "cli.sock");
}

class CliServer {
  constructor(userDataDir, handler, options = {}) {
    this.userDataDir = userDataDir;
    this.socketPath = options.socketPath || socketPathFor(userDataDir);
    this.handler = handler;
    this.server = null;
    this.sockets = new Set();
    this.queue = Promise.resolve();
  }

  start() {
    if (this.server) return Promise.resolve(this.socketPath);
    if (process.platform !== "win32") {
      fs.mkdirSync(path.dirname(this.socketPath), { recursive: true });
      try { fs.unlinkSync(this.socketPath); } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    return new Promise((resolve, reject) => {
      const server = net.createServer(socket => this.handleConnection(socket));
      server.once("error", reject);
      server.listen(this.socketPath, () => {
        server.off("error", reject);
        if (process.platform !== "win32") {
          try { fs.chmodSync(this.socketPath, 0o600); } catch { /* ignore */ }
        }
        this.server = server;
        resolve(this.socketPath);
      });
    });
  }

  handleConnection(socket) {
    this.sockets.add(socket);
    socket.on("close", () => this.sockets.delete(socket));
    socket.setTimeout(25000, () => socket.destroy());

    let buffer = "";
    let handled = false;

    const reply = payload => {
      if (socket.destroyed) return;
      socket.end(`${JSON.stringify(payload)}\n`);
    };

    socket.setEncoding("utf8");
    socket.on("data", chunk => {
      if (handled) return;
      buffer += chunk;
      if (Buffer.byteLength(buffer, "utf8") > maxRequestBytes) {
        handled = true;
        reply({ ok: false, error: "リクエストが大きすぎます（512KBまで）" });
        return;
      }
      const newline = buffer.indexOf("\n");
      if (newline < 0) return;
      handled = true;
      const line = buffer.slice(0, newline).trim();
      let request;
      try {
        request = JSON.parse(line);
      } catch {
        reply({ ok: false, error: "JSON として読み取れません" });
        return;
      }
      if (!request || typeof request !== "object" || typeof request.command !== "string") {
        reply({ ok: false, error: "command を指定してください" });
        return;
      }
      this.queue = this.queue.then(async () => {
        try {
          const result = await this.handler(request);
          reply(result);
        } catch (error) {
          reply({ ok: false, error: String(error?.message || error) });
        }
      });
    });
    socket.on("error", () => { /* client disconnected */ });
  }

  close() {
    const server = this.server;
    this.server = null;
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    if (process.platform !== "win32") {
      try { fs.unlinkSync(this.socketPath); } catch { /* ignore */ }
    }
    if (!server) return Promise.resolve();
    return new Promise(resolve => {
      server.close(() => resolve());
    });
  }
}

module.exports = { CliServer, socketPathFor };
