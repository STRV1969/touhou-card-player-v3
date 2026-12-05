#!/usr/bin/env node
/**
 * LAN host for the production build.
 *
 * Binds Next to all interfaces twice:
 *   - HTTP  on PORT (3000 by default), for this machine (localhost is a secure context);
 *   - HTTPS on LAN_HTTPS_PORT (3443), because AudioWorklet is only available in a secure
 *     context. A plain http://192.168.x.x origin disables AudioWorklet, so LAN clients must
 *     use the HTTPS URL.
 *
 * It also runs a local PeerJS signaling server, reverse-proxied under /peerjs on the same
 * HTTPS origin. Game data still travels directly between browsers over WebRTC; only the
 * SDP/ICE handshake goes through this machine. Keeping signaling on the page origin means the
 * certificate exception the user already accepted for the page covers WebSockets too.
 * That lets match signaling work without the public PeerJS cloud. Music still comes from the
 * selected source, so the default THBWiki source still needs internet access.
 *
 * The certificate is self-signed and generated on first run (or when the machine's LAN
 * addresses change) into .lan-certs/. Browsers will ask the user to accept it once.
 */
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { connect as netConnect } from "node:net";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import selfsigned from "selfsigned";

process.env.NODE_ENV = "production";

const root = process.cwd();
const httpPort = Number(process.env.PORT ?? 3000);
const httpsPort = Number(process.env.LAN_HTTPS_PORT ?? 3443);
const peerPort = 3444; // loopback-only; app/types/GamePeer.ts proxies /peerjs on the page origin
const bindHost = process.env.HOST ?? "0.0.0.0";
const certDirectory = join(root, ".lan-certs");
const certPath = join(certDirectory, "cert.pem");
const keyPath = join(certDirectory, "key.pem");
const metaPath = join(certDirectory, "meta.json");
const certMaxAgeMs = 700 * 24 * 60 * 60 * 1000;

function lanAddresses() {
  const addresses = new Set();
  for (const interfaces of Object.values(networkInterfaces())) {
    for (const entry of interfaces ?? []) {
      if (entry.family !== "IPv4" || entry.internal) { continue; }
      if (entry.address.startsWith("169.254.")) { continue; }
      addresses.add(entry.address);
    }
  }
  return [...addresses].sort();
}

function readMeta() {
  try {
    return JSON.parse(readFileSync(metaPath, "utf8"));
  } catch {
    return null;
  }
}

function ensureCertificate(addresses) {
  const fingerprint = addresses.join(",");
  const meta = readMeta();
  const fresh = meta
    && meta.addresses === fingerprint
    && Date.now() - Number(meta.createdAt) < certMaxAgeMs
    && existsSync(certPath)
    && existsSync(keyPath);
  if (fresh) {
    return {
      key: readFileSync(keyPath, "utf8"),
      cert: readFileSync(certPath, "utf8"),
      generated: false,
    };
  }

  mkdirSync(certDirectory, { recursive: true });
  const altNames = [
    { type: 2, value: "localhost" },
    { type: 7, ip: "127.0.0.1" },
    ...addresses.map((ip) => ({ type: 7, ip })),
  ];
  const pems = selfsigned.generate(
    [{ name: "commonName", value: "touhou-card-player.local" }],
    {
      days: 825,
      keySize: 2048,
      algorithm: "sha256",
      extensions: [
        { name: "basicConstraints", cA: false },
        { name: "subjectAltName", altNames },
      ],
    },
  );
  writeFileSync(keyPath, pems.private, { mode: 0o600 });
  writeFileSync(certPath, pems.cert);
  writeFileSync(metaPath, JSON.stringify({
    addresses: fingerprint,
    createdAt: Date.now(),
  }, null, 2));
  return { key: pems.private, cert: pems.cert, generated: true };
}

function hostWithoutPort(hostHeader) {
  const host = hostHeader ?? "localhost";
  if (host.startsWith("[")) {
    return host.slice(1, host.indexOf("]"));
  }
  return host.split(":")[0];
}

function isLoopback(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

if (!existsSync(join(root, ".next", "BUILD_ID"))) {
  console.error("No production build found. Run `npm run build` first (or `npm run lan`).");
  process.exit(1);
}

const addresses = lanAddresses();
if (addresses.length === 0) {
  console.error("No LAN IPv4 address found. Connect to Wi-Fi/Ethernet and try again.");
  process.exit(1);
}

const { key, cert, generated } = ensureCertificate(addresses);
const { default: next } = await import("next");
const app = next({ dev: false, hostname: bindHost, port: httpPort });
await app.prepare();
const handle = app.getRequestHandler();

function isPeerPath(url) {
  if (!url) { return false; }
  return url === "/peerjs" || url.startsWith("/peerjs/") || url.startsWith("/peerjs?");
}

function proxyPeerHttp(request, response) {
  const upstream = httpRequest({
    host: "127.0.0.1",
    port: peerPort,
    path: request.url,
    method: request.method,
    headers: { ...request.headers, host: `127.0.0.1:${peerPort}` },
  }, (upstreamResponse) => {
    response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
    upstreamResponse.pipe(response);
  });
  upstream.on("error", (error) => {
    if (!response.headersSent) {
      response.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    }
    response.end(`Peer signaling unavailable: ${error.message}`);
  });
  request.pipe(upstream);
}

function proxyPeerUpgrade(request, socket, head) {
  if (!isPeerPath(request.url)) {
    socket.destroy();
    return;
  }
  const upstream = netConnect(peerPort, "127.0.0.1", () => {
    const lines = [`${request.method ?? "GET"} ${request.url} HTTP/${request.httpVersion}`];
    for (let i = 0; i < request.rawHeaders.length; i += 2) {
      const name = request.rawHeaders[i];
      const value = request.rawHeaders[i + 1];
      lines.push(name.toLowerCase() === "host"
        ? `Host: 127.0.0.1:${peerPort}`
        : `${name}: ${value}`);
    }
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head.length > 0) { upstream.write(head); }
    socket.pipe(upstream);
    upstream.pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
}

const httpServer = createHttpServer((request, response) => {
  const host = hostWithoutPort(request.headers.host);
  // localhost is already a secure context; every other host is redirected to HTTPS so
  // AudioWorklet works on phones/tablets.
  if (!isLoopback(host)) {
    const location = `https://${host}:${httpsPort}${request.url ?? "/"}`;
    response.writeHead(307, { Location: location, "Cache-Control": "no-store" });
    response.end();
    return;
  }
  if (isPeerPath(request.url)) {
    proxyPeerHttp(request, response);
    return;
  }
  void handle(request, response);
});

const httpsServer = createHttpsServer({ key, cert }, (request, response) => {
  if (isPeerPath(request.url)) {
    proxyPeerHttp(request, response);
    return;
  }
  void handle(request, response);
});

httpServer.on("upgrade", proxyPeerUpgrade);
httpsServer.on("upgrade", proxyPeerUpgrade);

let peerHttpServer = null;
try {
  const { PeerServer } = await import("peer");
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`PeerServer did not start on port ${peerPort}`));
    }, 5000);
    PeerServer({
      host: "127.0.0.1",
      port: peerPort,
      path: "/peerjs",
      key: "peerjs",
      allow_discovery: false,
      corsOptions: { origin: true },
    }, (server) => {
      clearTimeout(timer);
      peerHttpServer = server;
      server.once("error", reject);
      resolve();
    });
  });
} catch (error) {
  console.error("Failed to start the LAN signaling server:", error);
  process.exit(1);
}

function listen(server, port, label) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, bindHost, () => {
      server.off("error", reject);
      console.log(`${label}: ${bindHost}:${port}`);
      resolve();
    });
  });
}

try {
  await listen(httpServer, httpPort, "HTTP ");
  await listen(httpsServer, httpsPort, "HTTPS");
  console.log(`PEER : 127.0.0.1:${peerPort} (proxied at /peerjs on the HTTPS origin)`);
} catch (error) {
  console.error("Failed to start the LAN server:", error);
  process.exit(1);
}

console.log("");
console.log("Touhou Cards is available on the LAN:");
console.log(`  Local (HTTP, AudioWorklet OK):  http://localhost:${httpPort}`);
for (const address of addresses) {
  console.log(`  LAN   (HTTPS, recommended):     https://${address}:${httpsPort}`);
}
console.log("");
console.log("A self-signed certificate is used. Accept the browser warning once per device.");
console.log(`Certificate: ${certPath}${generated ? " (newly generated)" : ""}`);
console.log("If another device cannot connect, allow TCP ports 3000 and 3443 through the firewall.");
console.log("Press Ctrl+C to stop.");

let closing = false;
function shutdown(signal) {
  if (closing) { return; }
  closing = true;
  console.log(`\n${signal}: shutting down...`);
  httpServer.close();
  httpsServer.close();
  peerHttpServer?.close();
  setTimeout(() => process.exit(0), 250).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
