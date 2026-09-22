package com.omnichat.gateway

import android.app.Application
import android.content.Context
import android.util.Log

/**
 * Omnichat Gateway Application class.
 *
 * Implements a global UncaughtExceptionHandler to catch and persist any unexpected
 * thread or coroutine exceptions, preventing system "App keeps stopping" popup dialogs
 * and giving the user clear diagnostic feedback in the Live Activity Log.
 */
class OmnichatApp : Application() {

    companion object {
        private const val TAG = "OmnichatApp"
        lateinit var instance: OmnichatApp
            private set
    }

    override fun onCreate() {
        super.onCreate()
        instance = this

        val defaultHandler = Thread.getDefaultUncaughtExceptionHandler()

        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            val errorMsg = "${throwable.javaClass.simpleName}: ${throwable.message ?: "Unknown error"}"
            Log.e(TAG, "FATAL EXCEPTION in thread [${thread.name}]: $errorMsg", throwable)

            try {
                val prefs = getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE)
                prefs.edit()
                    .putString("last_crash_error", errorMsg)
                    .putLong("last_crash_time", System.currentTimeMillis())
                    .apply()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to save crash log: ${e.message}")
            }

            // If the default handler exists and it's not a fatal exit loop, delegate
            defaultHandler?.uncaughtException(thread, throwable)
        }
    }
}
