// Copyright 2026 Eugeniusz-Gienek
// SPDX-License-Identifier: GPL-3.0-or-later

// Talks to Kodi (JSON-RPC over HTTP) and, through it, to the YouTube Cast Receiver add-on, which does the saving.
// The add-on's side is described in https://github.com/Eugeniusz-Gienek/kodi-addons ("For remote apps").

const RECEIVER = "service.ytcast";
const NEEDED = "0.13.0"; // the first receiver that takes links
const VERSION = "ytcast.version", QUEUE = "ytcast.save.queue", ANSWER = "ytcast.save.answer";
const DEFAULTS = { address: "", user: "", password: "", oneClick: false };

/** Something is in the way. kind: setup, permission, unreachable, httpsonly, login, notkodi, missing, disabled, old, starting,
 *  silent, engine, cancelled, link; detail: what to put into its text */
export class Trouble extends Error {
  constructor(kind, detail = "") {
    super(kind + (detail ? ": " + detail : ""));
    this.kind = kind;
    this.detail = detail;
  }
}

export async function settings() {
  return { ...DEFAULTS, ...(await browser.storage.local.get(Object.keys(DEFAULTS))) };
}

/** Kodi's address as typed ("mediaserver", "192.168.1.5:8080", "http://…") as an URL without the last slash; "" when it
 *  can't be one. Without a port it's Kodi's usual one. */
export function normalAddress(typed) {
  const text = typed.trim();
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : "http://" + text;
  let url;
  try {
    url = new URL(full);
  } catch {
    return "";
  }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname) return "";
  const portTyped = /:\d+$/.test(full.replace(/^[a-z]+:\/\//i, "").split("/")[0]);
  if (url.protocol === "http:" && !portTyped) url.port = "8080";
  // URL leaves out a protocol's own port, but here no port means Kodi's
  const host = url.host + (url.protocol === "http:" && !url.port ? ":80" : "");
  return url.protocol + "//" + host + url.pathname.replace(/(\/jsonrpc)?\/*$/, "");
}

/** Firefox's HTTPS-Only Mode turns http://mediaserver into https, which Kodi doesn't speak, but leaves IP addresses in
 *  the home network alone. When that's why Kodi can't be reached, this is its address with the IP; else "" */
async function addressByIp(address) {
  const url = new URL(address);
  if (url.protocol !== "http:" || /^[\d.]+$|:/.test(url.hostname)) return "";
  try {
    const { addresses } = await browser.dns.resolve(url.hostname, ["disable_ipv6"]);
    url.hostname = addresses[0];
    // Without a permission for that address only whether anything answers can be told, and that's enough
    await fetch(url, { mode: "no-cors", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(4000) });
    return url.href.replace(/\/$/, "");
  } catch {
    return "";
  }
}

/** What Firefox has to allow for that address (it knows no ports there) */
export function origin(address) {
  const url = new URL(address);
  return url.protocol + "//" + url.hostname + "/*";
}

const base64 = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

export class Kodi {
  constructor({ address, user, password }) {
    this.address = address;
    this.headers = { "Content-Type": "application/json" };
    if (user || password) this.headers.Authorization = "Basic " + base64(user + ":" + password);
  }

  static async fromSettings() {
    const s = await settings();
    if (!s.address) throw new Trouble("setup");
    return new Kodi(s);
  }

  /** The result, or Trouble; an error Kodi itself reports is an Error with its code */
  async call(method, params = {}) {
    let response;
    try {
      response = await fetch(this.address + "/jsonrpc", {
        method: "POST",
        headers: this.headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      if (!(await browser.permissions.contains({ origins: [origin(this.address)] }))) {
        throw new Trouble("permission", new URL(this.address).hostname);
      }
      const byIp = await addressByIp(this.address);
      if (byIp) throw new Trouble("httpsonly", byIp);
      throw new Trouble("unreachable", this.address);
    }
    if (response.status === 401) throw new Trouble("login");
    let reply = null;
    try {
      reply = await response.json();
    } catch {
      // not JSON: said below
    }
    if (!response.ok || !reply || reply.jsonrpc !== "2.0") throw new Trouble("notkodi", this.address);
    if (reply.error) throw Object.assign(new Error(reply.error.message), { code: reply.error.code });
    return reply.result;
  }

  /** What add-ons left on Kodi's home window, by name; "" for what isn't there */
  async told(...names) {
    const label = (name) => `Window(Home).Property(${name})`;
    const labels = await this.call("XBMC.GetInfoLabels", { labels: names.map(label) });
    return names.map((name) => labels[label(name)] || "");
  }

  tell(message, data) {
    return this.call("JSONRPC.NotifyAll", { sender: "save-to-kodi", message, data });
  }

  /** The receiver's version; Trouble when it isn't there, can't take links, or isn't running */
  async receiver() {
    const [version] = await this.told(VERSION);
    if (version) return version;
    let addon;
    try {
      ({ addon } = await this.call("Addons.GetAddonDetails",
        { addonid: RECEIVER, properties: ["version", "enabled"] }));
    } catch (e) {
      if (e instanceof Trouble) throw e;
      throw new Trouble("missing");
    }
    if (!addon.enabled) throw new Trouble("disabled");
    if (older(addon.version, NEEDED)) throw new Trouble("old", addon.version);
    throw new Trouble("starting");
  }

  turnReceiverOn() {
    return this.call("Addons.SetAddonEnabled", { addonid: RECEIVER, enabled: true });
  }

  /** Asks for a save. Returns the receiver's answer: {answer: "queued", id, ahead}, {answer: "duplicate", id} or
   *  {answer: "saved", file} (saved before; ask again with again: true). onFolder() is called when the TV asks for the
   *  library folder, which comes before the answer. */
  async save({ url, title, again = false }, onFolder = () => {}) {
    await this.receiver(); // an older one would take it for the video playing on the TV
    const ask = crypto.randomUUID();
    await this.tell("ytcast.save", { url, title, again, confirmed: true, ask });
    let until = Date.now() + 25000;
    let folder = false;
    while (Date.now() < until) {
      const [text] = await this.told(ANSWER);
      const answer = parse(text, {});
      if (answer.ask === ask) {
        if (["queued", "duplicate", "saved"].includes(answer.answer)) return answer;
        if (answer.answer !== "folder") throw new Trouble(answer.answer);
        if (!folder) {
          folder = true;
          until = Date.now() + 5 * 60000; // somebody has to get to the remote control
          onFolder();
        }
      }
      await new Promise((done) => setTimeout(done, folder ? 1500 : 300));
    }
    throw new Trouble("silent");
  }

  /** {jobs: the running save first, then the waiting ones, done: the last finished, newest first} */
  async queue() {
    const [text] = await this.told(QUEUE);
    return { jobs: [], done: [], ...parse(text, {}) };
  }

  cancel(id) {
    return this.tell("ytcast.save_cancel", { id });
  }
}

function parse(text, otherwise) {
  try {
    return JSON.parse(text) || otherwise;
  } catch {
    return otherwise;
  }
}

export function older(version, than) {
  const numbers = (v) => v.split(/[^0-9]+/).map(Number);
  const [a, b] = [numbers(version), numbers(than)];
  for (let i = 0; i < b.length; i++) {
    if ((a[i] || 0) !== b[i]) return (a[i] || 0) < b[i];
  }
  return false;
}
