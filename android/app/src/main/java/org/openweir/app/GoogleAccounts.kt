package org.openweir.app

import android.accounts.Account
import android.accounts.AccountManager
import android.accounts.AuthenticatorException
import android.accounts.OperationCanceledException
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

internal const val ACCOUNT_CHOICE = 40
private const val GOOGLE = "com.google"
private const val SIGN_IN = 600_000L
private const val SILENT = 60_000L

/** Answers `ok <value>`, or a word for what went wrong that the Rust host reads. */
internal class GoogleAccounts(context: Context) {
    private val manager = AccountManager.get(context)
    private val main = Handler(Looper.getMainLooper())
    private var choice: CompletableFuture<String>? = null

    fun request(operation: String, account: String, value: String): String {
        if (manager.authenticatorTypes.none { it.type == GOOGLE }) return "unavailable"
        return when (operation) {
            "choose" -> choose()
            "consent" -> token(account, value, true)
            "token" -> token(account, value, false)
            "invalidate" -> {
                manager.invalidateAuthToken(GOOGLE, value)
                "ok $GOOGLE"
            }
            else -> error("Unknown account operation")
        }
    }

    fun chosen(result: Int, data: Intent?) {
        val name = data?.getStringExtra(AccountManager.KEY_ACCOUNT_NAME)
        choice?.complete(if (result == Activity.RESULT_OK && name != null) "ok $name" else "declined")
        choice = null
    }

    private fun <T> onMain(block: () -> T): T = FutureTask(block).also(main::post).get()

    private fun choose(): String {
        val result = CompletableFuture<String>()
        onMain {
            choice?.complete("cancelled")
            choice = result
            val picker = AccountManager.newChooseAccountIntent(null, null, arrayOf(GOOGLE), null, null, null, null)
            try {
                Business.activity?.startActivityForResult(picker, ACCOUNT_CHOICE) ?: result.complete("cancelled")
            } catch (_: ActivityNotFoundException) { result.complete("unavailable") }
        }
        return try { result.get(SIGN_IN, TimeUnit.MILLISECONDS) } catch (_: TimeoutException) { "timed_out" }
    }

    private fun token(name: String, scope: String, ask: Boolean): String {
        val account = Account(name, GOOGLE)
        val type = "oauth2:$scope"
        val timeout = if (ask) SIGN_IN else SILENT
        val deadline = SystemClock.elapsedRealtime() + timeout
        val request = if (!ask) manager.getAuthToken(account, type, null, false, null, null)
            else onMain { Business.activity?.let { manager.getAuthToken(account, type, null, it, null, null) } }
                ?: return "cancelled"
        return try {
            val token = request.getResult(timeout, TimeUnit.MILLISECONDS).getString(AccountManager.KEY_AUTHTOKEN)
            if (token != null) "ok $token" else if (ask) "declined" else "signed_out"
        } catch (_: OperationCanceledException) {
            // getResult also cancels a request that ran out of time.
            if (!ask) "unreachable" else if (SystemClock.elapsedRealtime() < deadline) "declined" else "timed_out"
        } catch (_: IOException) {
            "unreachable"
        } catch (_: AuthenticatorException) {
            if (manager.getAccountsByType(GOOGLE).any { it.name == name }) "unavailable" else "signed_out"
        }
    }
}
