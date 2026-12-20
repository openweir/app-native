package org.openweir.app

import org.junit.Assert.assertEquals
import org.junit.Test

class VpnHandoffTest {
    @Test fun queuedReconnectReplacesRevokedTunnelBeforeLateCleanup() {
        val pending = ArrayDeque<() -> Unit>()
        var tunnel: String? = "old"
        val released = mutableListOf<String?>()
        val handoff = VpnHandoff { released += tunnel; tunnel = null }
        pending.addLast {
            handoff.drain()
            if (tunnel == null) tunnel = "new"
        }
        handoff.revoke(pending::addLast)
        while (pending.isNotEmpty()) pending.removeFirst()()
        assertEquals(listOf("old"), released)
        assertEquals("new", tunnel)
    }

    @Test fun callbackClosesIdleTunnelOnceAndCanBeReused() {
        var releases = 0
        val handoff = VpnHandoff { releases++ }
        handoff.drain()
        assertEquals(0, releases)
        repeat(2) {
            handoff.revoke { cleanup -> cleanup() }
            handoff.drain()
            assertEquals(it + 1, releases)
        }
    }
}
