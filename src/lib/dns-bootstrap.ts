import dns from "node:dns";

const GLOBAL_PATCH_KEY = Symbol.for("heyo.dns_patch_applied");
const CACHE_TTL_MS = 60_000;

interface CacheEntry {
  ip: string;
  expiresAt: number;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number
) => void;

const globalState = globalThis as unknown as { [GLOBAL_PATCH_KEY]?: boolean };

if (!globalState[GLOBAL_PATCH_KEY] && typeof window === "undefined") {
  globalState[GLOBAL_PATCH_KEY] = true;

  try {
    if (typeof dns.setDefaultResultOrder === "function") {
      dns.setDefaultResultOrder("ipv4first");
    }
  } catch {
    // Ignore if unsupported in current runtime.
  }

  // Gate custom DNS resolver overrides behind an explicit opt-in so serverless
  // environments (Vercel) and corporate proxies retain platform DNS resolution.
  if (process.env.HEYO_ENABLE_CUSTOM_DNS === "true") {
    const origLookup = dns.lookup;
    const resolver = new dns.Resolver();
    resolver.setServers(["8.8.8.8", "1.1.1.1"]);
    const cache = new Map<string, CacheEntry>();

    function decodeNat64(ipv6: string): string | null {
      const match = ipv6.match(/^64:ff9b::([0-9a-fA-F]+):([0-9a-fA-F]+)$/i);
      if (!match) return null;
      const p1 = parseInt(match[1], 16);
      const p2 = parseInt(match[2], 16);
      return `${(p1 >> 8) & 0xff}.${p1 & 0xff}.${(p2 >> 8) & 0xff}.${p2 & 0xff}`;
    }

    function getCachedIp(hostname: string): string | null {
      const entry = cache.get(hostname);
      if (!entry) return null;
      if (Date.now() >= entry.expiresAt) {
        cache.delete(hostname);
        return null;
      }
      return entry.ip;
    }

    function setCachedIp(hostname: string, ip: string): void {
      cache.set(hostname, { ip, expiresAt: Date.now() + CACHE_TTL_MS });
    }

    const patchedLookup = (
      hostname: string,
      options: number | dns.LookupOptions | LookupCallback,
      callback?: LookupCallback
    ): void => {
      const cb = typeof options === "function" ? options : callback;
      const opts: dns.LookupOptions =
        typeof options === "number"
          ? { family: options }
          : typeof options === "object" && options !== null
            ? options
            : {};

      if (!cb) {
        return;
      }

      if (
        typeof hostname === "string" &&
        (hostname.includes("neonauth") || hostname.includes("neon.tech"))
      ) {
        const cachedIp = getCachedIp(hostname);
        if (cachedIp) {
          if (opts.all) {
            cb(null, [{ address: cachedIp, family: 4 }]);
          } else {
            cb(null, cachedIp, 4);
          }
          return;
        }

        resolver.resolve4(hostname, (err, addresses) => {
          if (!err && addresses && addresses.length > 0) {
            const ip = addresses[0];
            setCachedIp(hostname, ip);
            if (opts.all) {
              cb(null, [{ address: ip, family: 4 }]);
            } else {
              cb(null, ip, 4);
            }
            return;
          }

          // Evict stale entry on resolution failure before falling back.
          cache.delete(hostname);
          origLookup(hostname, opts, (err2, address, family) => {
            if (err2) {
              cache.delete(hostname);
              cb(err2, address, family);
              return;
            }
            if (typeof address === "string") {
              const decoded = decodeNat64(address);
              if (decoded) {
                setCachedIp(hostname, decoded);
                if (opts.all) {
                  cb(null, [{ address: decoded, family: 4 }]);
                } else {
                  cb(null, decoded, 4);
                }
                return;
              }
            }
            cb(null, address, family);
          });
        });
        return;
      }

      origLookup(hostname, opts, cb);
    };

    dns.lookup = patchedLookup as typeof dns.lookup;
  }
}

export {};
