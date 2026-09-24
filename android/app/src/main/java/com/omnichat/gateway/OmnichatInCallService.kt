package com.omnichat.gateway

import android.os.Build
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.InCallService
import android.telecom.VideoProfile
import android.util.Log

/**
 * Omnichat Universal Android InCallService.
 *
 * Provides native telecom call lifecycle control across all Android versions (Android 8 through 15+).
 *
 * Capabilities:
 * 1. Outbound Exact Answer Detection: Detects Call.STATE_ACTIVE the microsecond the remote party answers.
 * 2. Inbound Instant Auto-Answer: Answers incoming calls via call.answer(VideoProfile.STATE_AUDIO_ONLY).
 * 3. Native Audio Routing: Engages speakerphone via setAudioRoute(CallAudioState.ROUTE_SPEAKER).
 * 4. Clean Hangup: Terminates calls via call.disconnect().
 */
class OmnichatInCallService : InCallService() {

    companion object {
        private const val TAG = "OmnichatInCallService"

        @Volatile
        var instance: OmnichatInCallService? = null
            private set

        @Volatile
        var currentCall: Call? = null
            private set

        @Volatile
        var isServiceBound: Boolean = false
            private set

        // Callbacks for OmnichatService
        var onCallActiveListener: ((Call) -> Unit)? = null
        var onCallDisconnectedListener: (() -> Unit)? = null
        var onIncomingRingingListener: ((Call, String) -> Unit)? = null

        /**
         * Answer the active ringing call natively.
         */
        fun answerActiveCall(): Boolean {
            val call = currentCall ?: return false
            return try {
                if (call.state == Call.STATE_RINGING) {
                    call.answer(VideoProfile.STATE_AUDIO_ONLY)
                    Log.i(TAG, "Successfully answered call via InCallService.answer()")
                    true
                } else {
                    Log.w(TAG, "Call is not in ringing state (state: ${call.state})")
                    false
                }
            } catch (e: Throwable) {
                Log.e(TAG, "Failed to answer call: ${e.message}", e)
                false
            }
        }

        /**
         * Hangup the active call.
         */
        fun hangupActiveCall(): Boolean {
            val call = currentCall ?: return false
            return try {
                call.disconnect()
                Log.i(TAG, "Successfully disconnected call via InCallService.disconnect()")
                true
            } catch (e: Throwable) {
                Log.e(TAG, "Failed to disconnect call: ${e.message}", e)
                false
            }
        }

        /**
         * Route audio to speakerphone.
         */
        fun routeToSpeakerphone(service: InCallService? = null): Boolean {
            val target = service ?: instance
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    target?.setAudioRoute(CallAudioState.ROUTE_SPEAKER)
                    Log.i(TAG, "Audio routed to ROUTE_SPEAKER via InCallService (target=$target)")
                    true
                } else {
                    false
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Audio routing to speaker failed: ${e.message}")
                false
            }
        }
    }

    private val callCallback = object : Call.Callback() {
        override fun onStateChanged(call: Call, state: Int) {
            val handleStr = call.details?.handle?.schemeSpecificPart ?: "unknown"
            Log.i(TAG, "Call state changed: ${callStateToString(state)} (handle: $handleStr)")
            when (state) {
                Call.STATE_ACTIVE -> {
                    Log.i(TAG, "🎉 Call transitioned to STATE_ACTIVE (Remote party picked up!)")
                    try {
                        setAudioRoute(CallAudioState.ROUTE_SPEAKER)
                    } catch (ignored: Throwable) {}
                    onCallActiveListener?.invoke(call)
                }
                Call.STATE_DISCONNECTED -> {
                    Log.i(TAG, "📴 Call transitioned to STATE_DISCONNECTED")
                    currentCall = null
                    onCallDisconnectedListener?.invoke()
                }
            }
        }
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        Log.i(TAG, "onCallAdded: state=${callStateToString(call.state)}")
        currentCall = call
        call.registerCallback(callCallback)

        val callerNumber = call.details?.handle?.schemeSpecificPart ?: ""
        Log.i(TAG, "Call Details: callerNumber=$callerNumber, state=${call.state}")

        when (call.state) {
            Call.STATE_RINGING -> {
                Log.i(TAG, "Incoming ringing call detected: $callerNumber")
                onIncomingRingingListener?.invoke(call, callerNumber)
            }
            Call.STATE_ACTIVE -> {
                Log.i(TAG, "Outbound call already ACTIVE upon addition")
                try {
                    setAudioRoute(CallAudioState.ROUTE_SPEAKER)
                } catch (ignored: Throwable) {}
                onCallActiveListener?.invoke(call)
            }
            Call.STATE_DIALING, Call.STATE_CONNECTING -> {
                Log.i(TAG, "Outbound call DIALING/CONNECTING... Waiting for remote party to answer.")
            }
        }
    }

    override fun onCallRemoved(call: Call) {
        super.onCallRemoved(call)
        Log.i(TAG, "onCallRemoved: state=${callStateToString(call.state)}")
        try {
            call.unregisterCallback(callCallback)
        } catch (ignored: Throwable) {}
        if (currentCall == call) {
            currentCall = null
            onCallDisconnectedListener?.invoke()
        }
    }

    override fun onCallAudioStateChanged(audioState: CallAudioState?) {
        super.onCallAudioStateChanged(audioState)
        Log.i(TAG, "onCallAudioStateChanged: route=${audioState?.route}, isMuted=${audioState?.isMuted}")
        val prefs = getSharedPreferences("omnichat_prefs", android.content.Context.MODE_PRIVATE)
        val useSpeaker = prefs.getBoolean("use_speakerphone", true)

        if (useSpeaker && audioState != null && audioState.route != CallAudioState.ROUTE_SPEAKER) {
            val state = currentCall?.state
            if (state == Call.STATE_ACTIVE || state == Call.STATE_DIALING || state == Call.STATE_RINGING) {
                Log.i(TAG, "Audio route is ${audioState.route} (not ROUTE_SPEAKER). Auto-enforcing ROUTE_SPEAKER...")
                try {
                    setAudioRoute(CallAudioState.ROUTE_SPEAKER)
                } catch (e: Throwable) {
                    Log.w(TAG, "Failed to auto-enforce ROUTE_SPEAKER: ${e.message}")
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        isServiceBound = true
        Log.i(TAG, "OmnichatInCallService created and bound by Telecom system.")
    }

    override fun onDestroy() {
        instance = null
        isServiceBound = false
        currentCall = null
        Log.i(TAG, "OmnichatInCallService destroyed.")
        super.onDestroy()
    }

    private fun callStateToString(state: Int): String = when (state) {
        Call.STATE_NEW -> "NEW"
        Call.STATE_DIALING -> "DIALING"
        Call.STATE_RINGING -> "RINGING"
        Call.STATE_HOLDING -> "HOLDING"
        Call.STATE_ACTIVE -> "ACTIVE"
        Call.STATE_DISCONNECTED -> "DISCONNECTED"
        Call.STATE_CONNECTING -> "CONNECTING"
        Call.STATE_DISCONNECTING -> "DISCONNECTING"
        Call.STATE_SELECT_PHONE_ACCOUNT -> "SELECT_PHONE_ACCOUNT"
        else -> "UNKNOWN($state)"
    }
}
