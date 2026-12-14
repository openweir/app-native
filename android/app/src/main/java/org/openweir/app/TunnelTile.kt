package org.openweir.app

import android.app.PendingIntent
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast

class TunnelTile : TileService() {
    private val channel = ControlChannel(this, { active, _, _ ->
        update(if (active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE)
    }, { reason ->
        update(Tile.STATE_INACTIVE)
        Toast.makeText(this, reason, Toast.LENGTH_LONG).show()
    })

    private fun update(value: Int) {
        qsTile?.apply { state = value; updateTile() }
    }

    override fun onStartListening() {
        super.onStartListening()
        update(Tile.STATE_UNAVAILABLE)
        channel.bind()
    }

    override fun onClick() {
        super.onClick()
        when (qsTile?.state) {
            Tile.STATE_ACTIVE -> channel.stop()
            Tile.STATE_INACTIVE -> if (VpnService.prepare(this) == null) channel.start() else {
                val intent = Intent(this, TileConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(
                    PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE)
                ) else startActivityAndCollapse(intent)
            }
        }
    }

    override fun onStopListening() { channel.close(); super.onStopListening() }
}
