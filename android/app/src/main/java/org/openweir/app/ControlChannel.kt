package org.openweir.app

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.*
import openweir.control.v1.Control.*
import java.util.concurrent.atomic.AtomicLong

internal const val CONTROL = "org.openweir.app.CONTROL"
internal const val SETTINGS = 2
internal const val STATUS = 3
internal const val VERSION = 1
private val ids = AtomicLong()
internal fun command(): Request.Builder = Request.newBuilder().setProtocolVersion(VERSION).setId(ids.incrementAndGet())

internal class ControlChannel(
    private val context: Context,
    private val status: (Boolean, Mode, String) -> Unit,
    private val failure: (String) -> Unit
) : ServiceConnection {
    private val main = Handler(Looper.getMainLooper())
    private var service: Messenger? = null
    private val pending = ArrayDeque<Message>()
    private var latest = 0L
    private var bound = false
    private val poll = Runnable { query() }
    private val replies = Messenger(Handler(Looper.getMainLooper()) { message ->
        val response = Response.parseFrom(message.data.getByteArray(CONTROL))
        if (bound && response.id == latest) {
            when {
                response.protocolVersion != VERSION -> failure("Incompatible VPN protocol")
                response.hasError() -> {
                    failure(response.error.message)
                    main.postDelayed(poll, 1500)
                }
                response.hasGetStatus() -> {
                    val info = response.getStatus
                    status(info.state == RunState.RUN_STATE_RUNNING, info.mode, message.data.getString("subscription", ""))
                    main.postDelayed(poll, 1500)
                }
                else -> query()
            }
        }
        true
    })

    fun bind() {
        if (bound) return
        val intent = Intent(context, TunnelService::class.java).setAction(CONTROL)
        bound = context.bindService(intent, this, Context.BIND_AUTO_CREATE)
        if (!bound) failure("Cannot bind VPN service")
    }

    fun close() {
        main.removeCallbacks(poll)
        if (bound) context.unbindService(this)
        service = null
        bound = false
        pending.clear()
    }

    override fun onServiceConnected(name: ComponentName, binder: IBinder) {
        service = Messenger(binder)
        val queued = pending.toList()
        pending.clear()
        queued.forEach(::send)
        if (queued.none { it.replyTo != null }) query()
    }

    override fun onServiceDisconnected(name: ComponentName) {
        service = null
        main.removeCallbacks(poll)
        failure("VPN service disconnected")
    }

    private fun send(message: Message) {
        val remote = service
        if (remote == null) pending.addLast(message) else try {
            remote.send(message)
        } catch (_: RemoteException) { onServiceDisconnected(ComponentName(context, TunnelService::class.java)) }
    }

    fun settings(values: Bundle) = send(Message.obtain().apply { what = SETTINGS; data = values })
    fun report(values: Bundle) = send(Message.obtain().apply { what = STATUS; data = values })

    private fun request(builder: Request.Builder, extras: Bundle = Bundle()) {
        main.removeCallbacks(poll)
        latest = builder.id
        extras.putByteArray(CONTROL, builder.build().toByteArray())
        send(Message.obtain().apply { data = extras; replyTo = replies })
    }

    fun query() = request(command().setGetStatus(GetStatusRequest.getDefaultInstance()))
    fun stop() = request(command().setStop(StopRequest.getDefaultInstance()))
    fun start(extras: Bundle = Bundle()) = request(command().setStart(StartRequest.getDefaultInstance()), extras)
    fun mode(mode: Mode) = request(command().setSetMode(SetModeRequest.newBuilder().setMode(mode)))
}
