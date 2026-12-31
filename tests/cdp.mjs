// Minimal Chrome DevTools Protocol (CDP) client built on Node's global WebSocket.
// No third-party dependencies: the project stays offline and dependency-free.

export class CDPConnection {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
  }

  static async connect(url) {
    const connection = new CDPConnection(url);
    await connection.open();
    return connection;
  }

  async open() {
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.addEventListener('message', (event) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data);
      this.#handleMessage(raw);
    });

    ws.addEventListener('close', () => {
      this.closed = true;
      for (const { reject, method } of this.pending.values()) {
        reject(new Error(`CDP 连接已关闭（等待 ${method}）`));
      }
      this.pending.clear();
    });

    await new Promise((resolve, reject) => {
      const onOpen = () => {
        ws.removeEventListener('error', onError);
        resolve();
      };
      const onError = () => {
        ws.removeEventListener('open', onOpen);
        reject(new Error(`无法连接 CDP WebSocket：${this.url}`));
      };
      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onError, { once: true });
    });

    return this;
  }

  #handleMessage(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }

    if (message.id) {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) {
        entry.reject(new Error(`${entry.method} 失败：${message.error.message || JSON.stringify(message.error)}`));
      } else {
        entry.resolve(message.result || {});
      }
      return;
    }

    if (!message.method) return;
    const handlers = this.listeners.get(message.method);
    if (!handlers) return;
    for (const handler of [...handlers]) {
      try {
        handler(message);
      } catch {
        // A failing event listener must not break the protocol pump.
      }
    }
  }

  send(method, params = {}, sessionId) {
    if (this.closed) return Promise.reject(new Error(`CDP 连接已关闭，无法发送 ${method}`));
    const id = this.nextId;
    this.nextId += 1;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, handler) {
    let handlers = this.listeners.get(method);
    if (!handlers) {
      handlers = new Set();
      this.listeners.set(method, handlers);
    }
    handlers.add(handler);
    return () => handlers.delete(handler);
  }

  waitForEvent(method, { predicate = () => true, timeoutMs = 15000 } = {}) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const off = this.on(method, (message) => {
        let matched = false;
        try {
          matched = Boolean(predicate(message));
        } catch {
          matched = false;
        }
        if (!matched) return;
        cleanup();
        resolve(message);
      });
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        off();
      };
      timer = setTimeout(() => {
        cleanup();
        reject(new Error(`等待事件超时：${method}`));
      }, timeoutMs);
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}
