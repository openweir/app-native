import CFNetwork
import Network
import NetworkExtension

struct TunnelNetwork: Decodable {
  let ipv4Address: String
  let ipv4SubnetMask: String
  let ipv6Address: String
  let ipv6PrefixLength: Int
  let dnsServer: String
  let mtu: Int

  func settings(
    profileProxy: NEProxySettings? = nil,
    systemProxies: NSDictionary? = CFNetworkCopySystemProxySettings()?.takeRetainedValue() as NSDictionary?
  ) -> NEPacketTunnelNetworkSettings {
    let settings = NEPacketTunnelNetworkSettings(tunnelRemoteAddress: "127.0.0.1")
    let ipv4Settings = NEIPv4Settings(addresses: [ipv4Address], subnetMasks: [ipv4SubnetMask])
    ipv4Settings.includedRoutes = [NEIPv4Route.default()]
    settings.ipv4Settings = ipv4Settings
    let ipv6Settings = NEIPv6Settings(
      addresses: [ipv6Address], networkPrefixLengths: [NSNumber(value: ipv6PrefixLength)])
    ipv6Settings.includedRoutes = [NEIPv6Route.default()]
    settings.ipv6Settings = ipv6Settings
    let dnsSettings = NEDNSSettings(servers: [dnsServer])
    dnsSettings.matchDomains = [""]
    settings.dnsSettings = dnsSettings
    // A loopback proxy from another client otherwise receives HTTP before the
    // default routes do. DIRECT here means a socket routed by our TUN. The OS
    // removes this override with the tunnel, leaving the network service intact.
    if let profileProxy {
      settings.proxySettings = profileProxy
    } else if let systemProxies, Self.localProxyOnly(systemProxies) {
      let proxy = NEProxySettings()
      proxy.autoProxyConfigurationEnabled = true
      proxy.proxyAutoConfigurationJavaScript = "function FindProxyForURL(url, host) { return 'DIRECT'; }"
      settings.proxySettings = proxy
    }
    settings.mtu = NSNumber(value: mtu)
    return settings
  }

  private static func localProxyOnly(_ proxies: NSDictionary) -> Bool {
    func enabled(_ key: CFString) -> Bool { (proxies[key] as? NSNumber)?.boolValue == true }
    func loopback(_ host: String?) -> Bool {
      guard let host else { return false }
      return host.lowercased() == "localhost" || IPv4Address(host)?.rawValue.first == 127
        || IPv6Address(host)?.isLoopback == true
    }

    // Do not supersede discovery, an opaque PAC or a mix of local and remote proxies.
    if enabled(kCFNetworkProxiesProxyAutoDiscoveryEnable) { return false }
    var found = false
    if enabled(kCFNetworkProxiesProxyAutoConfigEnable) {
      guard proxies[kCFNetworkProxiesProxyAutoConfigJavaScript] == nil,
        let url = proxies[kCFNetworkProxiesProxyAutoConfigURLString] as? String,
        let pac = URL(string: url), ["https", "http"].contains(pac.scheme?.lowercased()),
        loopback(pac.host(percentEncoded: false))
      else { return false }
      found = true
    }
    for (flag, server) in [
      (kCFNetworkProxiesHTTPEnable, kCFNetworkProxiesHTTPProxy),
      (kCFNetworkProxiesHTTPSEnable, kCFNetworkProxiesHTTPSProxy),
      (kCFNetworkProxiesSOCKSEnable, kCFNetworkProxiesSOCKSProxy),
    ] where enabled(flag) {
      guard loopback(proxies[server] as? String) else { return false }
      found = true
    }
    return found
  }
}
