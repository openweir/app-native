// swiftc apple/Tunnel/TunnelNetwork.swift apple/Tests/TunnelNetworkTests.swift -o /tmp/test-tunnel-network
import CFNetwork
import NetworkExtension

@main
enum TunnelNetworkTests {
  static func main() {
    let network = TunnelNetwork(
      ipv4Address: "198.18.0.1", ipv4SubnetMask: "255.255.255.252", ipv6Address: "fd00::1",
      ipv6PrefixLength: 120, dnsServer: "198.18.0.2", mtu: 1500)

    let local: [NSDictionary] = [
      ["HTTPEnable": 1, "HTTPProxy": "127.0.0.1"],
      ["HTTPEnable": 1, "HTTPProxy": "127.0.0.2"],
      ["HTTPSEnable": 1, "HTTPSProxy": "localhost", "SOCKSEnable": 1, "SOCKSProxy": "::1"],
      ["ProxyAutoConfigEnable": 1, "ProxyAutoConfigURLString": "http://127.0.0.1:1234/proxy.pac"],
      ["ProxyAutoConfigEnable": 1, "ProxyAutoConfigURLString": "http://[::1]:1234/proxy.pac"],
    ]
    for proxies in local {
      let settings = network.settings(systemProxies: proxies)
      precondition(settings.ipv4Settings?.includedRoutes?.first?.destinationSubnetMask == "0.0.0.0")
      precondition(settings.ipv6Settings?.includedRoutes?.first?.destinationNetworkPrefixLength == 0)
      precondition(settings.dnsSettings?.servers == [network.dnsServer])
      let proxy = settings.proxySettings!
      precondition(proxy.autoProxyConfigurationEnabled)
      let script = proxy.proxyAutoConfigurationJavaScript!
      let target = URL(string: "https://example.org")!
      let result = CFNetworkCopyProxiesForAutoConfigurationScript(
        script as CFString, target as CFURL, nil)!.takeRetainedValue() as NSArray
      precondition(result.count == 1)
      let entry = result[0] as! NSDictionary
      precondition(entry[kCFProxyTypeKey] as? String == kCFProxyTypeNone as String)
    }

    let untouched: [NSDictionary?] = [
      nil, [:], ["HTTPEnable": 0, "HTTPProxy": "127.0.0.1"],
      ["HTTPEnable": 1, "HTTPProxy": "localhost.example.org"],
      ["HTTPEnable": 1, "HTTPProxy": "localhost", "HTTPSEnable": 1, "HTTPSProxy": "10.1.2.3"],
      ["ProxyAutoConfigEnable": 1, "ProxyAutoConfigURLString": "https://proxy.example.org/pac"],
      ["ProxyAutoConfigEnable": 1, "ProxyAutoConfigJavaScript": "...", "SOCKSEnable": 1, "SOCKSProxy": "::1"],
      ["ProxyAutoDiscoveryEnable": 1, "HTTPEnable": 1, "HTTPProxy": "127.0.0.1"],
    ]
    for proxies in untouched {
      precondition(network.settings(systemProxies: proxies).proxySettings == nil)
    }

    let profile = NEProxySettings()
    profile.httpEnabled = true
    profile.httpServer = NEProxyServer(address: "10.0.0.2", port: 3128)
    let scoped = network.settings(profileProxy: profile, systemProxies: local[0]).proxySettings!
    precondition(scoped.httpEnabled && scoped.httpServer?.address == "10.0.0.2")
    precondition(!scoped.autoProxyConfigurationEnabled)
  }
}
