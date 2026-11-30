import { describe, expect, it } from "vitest";
import { checkOutboundUrl } from "../src/outbound-url";

describe("checkOutboundUrl (012 research R7)", () => {
  it.each([
    "https://hooks.example.com/ppm",
    "https://ci.example.com:8443/hooks?token=abc",
    "https://8.8.8.8/x",
    "https://[2606:4700::1111]/x",
    "https://example.com./x",
  ])("allows the public address %s", (url) => {
    expect(checkOutboundUrl(url)).toBeNull();
  });

  it.each([["not a url"], [""], ["https://"]])("refuses %j as invalid", (url) => {
    expect(checkOutboundUrl(url)).toBe("invalid");
  });

  it.each(["http://hooks.example.com/", "ftp://example.com/", "javascript:alert(1)"])(
    "refuses the scheme of %s",
    (url) => {
      expect(checkOutboundUrl(url)).toBe("scheme");
    },
  );

  it.each(["https://user:pass@example.com/", "https://user@example.com/"])(
    "refuses credentials in %s",
    (url) => {
      expect(checkOutboundUrl(url)).toBe("credentials");
    },
  );

  it.each([
    // names
    "https://localhost/",
    "https://LOCALHOST./",
    "https://api.localhost/",
    "https://metadata/",
    "https://instance-data/",
    "https://metadata.google.internal/computeMetadata/v1/",
    "https://printer.local/",
    "https://nas.home.arpa/",
    "https://router.lan/",
    // IPv4 ranges
    "https://0.0.0.0/",
    "https://10.1.2.3/",
    "https://100.64.0.1/",
    "https://127.0.0.1/",
    "https://127.255.255.254/",
    "https://169.254.169.254/latest/meta-data/",
    "https://172.16.0.1/",
    "https://172.31.255.255/",
    "https://192.0.2.10/",
    "https://192.168.1.1/",
    "https://198.18.0.1/",
    "https://198.51.100.1/",
    "https://203.0.113.9/",
    "https://224.0.0.1/",
    "https://255.255.255.255/",
    // IPv4 in other notations, normalized by URL parsing
    "https://2130706433/",
    "https://0x7f000001/",
    "https://0177.0.0.1/",
    "https://127.1/",
    "https://0x7f.1/",
    "https://2852039166/", // 169.254.169.254
    // IPv6
    "https://[::]/",
    "https://[::1]/",
    "https://[0:0:0:0:0:0:0:1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://[::ffff:8.8.8.8]/",
    "https://[::127.0.0.1]/",
    "https://[64:ff9b::a9fe:a9fe]/",
    "https://[2002:a9fe:a9fe::]/",
    "https://[2001:0:4136:e378::1]/",
    "https://[2001:db8::1]/",
    "https://[fc00::1]/",
    "https://[fd12:3456::1]/",
    "https://[fe80::1]/",
    "https://[fec0::1]/",
    "https://[ff02::1]/",
    "https://[100::1]/",
    "https://[2001:10::1]/",
    // more than one trailing dot, or an empty label
    "https://localhost../",
    "https://127.0.0.1../",
    "https://metadata.google.internal../",
    "https://foo..example.com/",
  ])("refuses the host of %s", (url) => {
    expect(checkOutboundUrl(url)).toBe("host");
  });

  it("allows public addresses that sit next to private ranges", () => {
    expect(checkOutboundUrl("https://172.32.0.1/")).toBeNull();
    expect(checkOutboundUrl("https://100.128.0.1/")).toBeNull();
    expect(checkOutboundUrl("https://11.0.0.1/")).toBeNull();
    expect(checkOutboundUrl("https://[64:ff9b::808:808]/")).toBeNull();
  });
});
