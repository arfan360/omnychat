package com.omnichat.gateway

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.telephony.TelephonyManager
import android.telephony.TelephonyCallback
import android.telephony.PhoneStateListener
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import android.telecom.Call
import android.telecom.CallAudioState
import android.view.KeyEvent
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

/**
 * Omnichat Enterprise 24/7 Cellular Calling Gateway Service.
 *
 * ✅ Android 14+ (API 34) Safe — avoids ForegroundServiceStartNotAllowedException & SecurityException.
 * ✅ SpeechRecognizer Main Thread Guarantees — no unhandled background thread exceptions.
 * ✅ Cloned Voice Playback — plays server-synthesized owner voice (ElevenLabs) with local TTS fallback.
 * ✅ Doze Mode Bypass — PARTIAL_WAKE_LOCK keeps the CPU active 24/7 even with screen off.
 */
class OmnichatService : Service() {

    companion object {
        private const val TAG = "OmnichatService"
        const val CHANNEL_ID = "omnichat_gateway_channel"
        const val NOTIFICATION_ID = 1001

        const val ACTION_START = "com.omnichat.gateway.START"
        const val ACTION_STOP = "com.omnichat.gateway.STOP"

        @Volatile var isRunning = false
            private set

        @Volatile var lastLogMessage: String = "Service initialized"
            private set

        data class LogEntry(
            val id: Long = System.currentTimeMillis(),
            val time: String,
            val text: String
        )

        val logList = java.util.Collections.synchronizedList(mutableListOf<LogEntry>())

        fun log(msg: String) {
            lastLogMessage = msg
            Log.i(TAG, msg)
            try {
                val timeStr = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.getDefault()).format(java.util.Date())
                logList.add(0, LogEntry(time = timeStr, text = msg))
                while (logList.size > 50) {
                    logList.removeAt(logList.size - 1)
                }
            } catch (ignored: Throwable) {}
        }
    }

    private val serviceScope = CoroutineScope(Dispatchers.IO + Job())
    private val mainHandler = Handler(Looper.getMainLooper())
    private var wakeLock: PowerManager.WakeLock? = null
    private var heartbeatJob: Job? = null
    private var pollingJob: Job? = null

    private lateinit var httpClient: OkHttpClient
    private var serverUrl = ""
    private var deviceToken = ""
    private var currentStatus = "idle"

    // TTS
    private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false

    // Inbound Calling
    private var inboundTelephonyCallback: Any? = null
    private var inboundPhoneStateListener: PhoneStateListener? = null
    @Volatile private var isHandlingInboundCall = false

    override fun onCreate() {
        super.onCreate()
        httpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(35, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()

        createNotificationChannel()
        acquireWakeLock()
        initTTS()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            log("🛑 সার্ভিস বন্ধের অনুরোধ এসেছে...")
            stopSelf()
            return START_NOT_STICKY
        }

        // 1. Universal Android (8 to 15+) startForeground
        val notification = buildNotification("Omnichat Gateway সচল রয়েছে...")
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                var fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    fgsType = if (BuildConfig.IS_LITE) {
                        fgsType or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    } else {
                        fgsType or ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    }
                }
                ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID,
                    notification,
                    fgsType
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Throwable) {
            Log.w(TAG, "startForeground with multi-types failed, attempting fallback: ${e.message}")
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ServiceCompat.startForeground(
                        this,
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
            } catch (e2: Throwable) {
                Log.e(TAG, "startForeground completely failed: ${e2.message}")
                stopSelf()
                return START_NOT_STICKY
            }
        }

        // 2. Load credentials from Intent or SharedPreferences
        val prefs = getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE)
        val passedUrl = intent?.getStringExtra("server_url") ?: prefs.getString("server_url", "") ?: ""
        val passedToken = intent?.getStringExtra("device_token") ?: prefs.getString("device_token", "") ?: ""

        val passedSlot = intent?.getIntExtra(SimHelper.PREF_SIM_SLOT, -2) ?: -2
        val passedSubId = intent?.getIntExtra(SimHelper.PREF_SIM_SUB_ID, -2) ?: -2
        if (passedSlot != -2 && passedSubId != -2) {
            SimHelper.saveSelectedSim(this, passedSlot, passedSubId, "")
        }

        serverUrl = passedUrl.sanitizeUrl()
        deviceToken = passedToken.trim()

        if (serverUrl.isBlank() || deviceToken.isBlank()) {
            log("⚠️ Server URL বা Device Token খালি। অনুগ্রহ করে অ্যাপে গিয়ে তথ্য দিন।")
            updateNotification("কনফিগারেশন প্রয়োজন — Server URL ও Token দিন")
            isRunning = false
            return START_STICKY
        }

        val simDesc = SimHelper.getSelectedSimDisplayLabel(this)
        isRunning = true
        log("✅ Gateway চালু হয়েছে। সার্ভার: $serverUrl | সিম: $simDesc")
        updateNotification("Online — কলিংয়ের জন্য প্রস্তুত ($simDesc)")

        startHeartbeatLoop()
        startJobPollingLoop()
        startInboundCallMonitoring()

        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        heartbeatJob?.cancel()
        pollingJob?.cancel()
        stopInboundCallMonitoring()

        mainHandler.post {
            try {
                tts?.stop()
                tts?.shutdown()
            } catch (ignored: Throwable) {}
            tts = null
            ttsReady = false
        }

        releaseWakeLock()
        log("🛑 সার্ভিস বন্ধ হয়েছে।")
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    // ----------------------------------------------------------------------------------
    // WakeLock
    // ----------------------------------------------------------------------------------

    @SuppressLint("WakelockTimeout")
    private fun acquireWakeLock() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "omnichat:gateway_wakelock"
            ).also {
                it.setReferenceCounted(false)
                it.acquire()
            }
            Log.i(TAG, "CPU WakeLock acquired successfully.")
        } catch (e: Throwable) {
            Log.e(TAG, "WakeLock acquire error: ${e.message}")
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
            Log.i(TAG, "CPU WakeLock released.")
        } catch (e: Throwable) {
            Log.e(TAG, "WakeLock release error: ${e.message}")
        }
    }

    // ----------------------------------------------------------------------------------
    // Notification Channel & Building
    // ----------------------------------------------------------------------------------

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Omnichat Calling Gateway",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Keep cellular AI voice bridge connected 24/7"
                    setShowBadge(false)
                }
                (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                    .createNotificationChannel(channel)
            } catch (e: Throwable) {
                Log.e(TAG, "NotificationChannel error: ${e.message}")
            }
        }
    }

    private fun buildNotification(statusText: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Omnichat Voice Gateway 📱")
            .setContentText(statusText)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    private fun updateNotification(text: String) {
        try {
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            mgr.notify(NOTIFICATION_ID, buildNotification(text))
        } catch (ignored: Throwable) {}
    }

    // ----------------------------------------------------------------------------------
    // Device Info Helpers
    // ----------------------------------------------------------------------------------

    private fun getBatteryLevel(): Int = try {
        val bm = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    } catch (e: Throwable) { -1 }

    private fun getNetworkType(): String = try {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val net = cm.activeNetwork ?: return "offline"
        val caps = cm.getNetworkCapabilities(net) ?: return "unknown"
        when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "mobile"
        }
    } catch (e: Throwable) { "unknown" }

    private fun getCarrierName(): String = try {
        SimHelper.getSelectedSimDisplayLabel(this)
    } catch (e: Throwable) { "SIM Network" }

    // ----------------------------------------------------------------------------------
    // TextToSpeech Setup
    // ----------------------------------------------------------------------------------

    private fun initTTS() {
        mainHandler.post {
            try {
                tts = TextToSpeech(applicationContext) { status ->
                    if (status == TextToSpeech.SUCCESS) {
                        try {
                            val bnLocale = Locale("bn", "BD")
                            val result = tts?.setLanguage(bnLocale)
                            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                                tts?.setLanguage(Locale.ENGLISH)
                                Log.w(TAG, "Bengali TTS not installed on device; fallback to English.")
                            }
                            tts?.setSpeechRate(0.95f)
                            tts?.setPitch(1.0f)
                            ttsReady = true
                            Log.i(TAG, "TextToSpeech initialized successfully.")
                        } catch (e: Throwable) {
                            Log.w(TAG, "TTS configuration error: ${e.message}")
                        }
                    } else {
                        Log.w(TAG, "TextToSpeech init status: $status")
                    }
                }
            } catch (e: Throwable) {
                Log.e(TAG, "Failed to instantiate TextToSpeech: ${e.message}")
            }
        }
    }

    // ----------------------------------------------------------------------------------
    // Heartbeat Loop — every 25 seconds
    // ----------------------------------------------------------------------------------

    private fun startHeartbeatLoop() {
        heartbeatJob?.cancel()
        heartbeatJob = serviceScope.launch {
            while (isActive) {
                if (deviceToken.isNotBlank() && serverUrl.isNotBlank()) {
                    sendHeartbeat()
                }
                delay(25_000)
            }
        }
    }

    private fun sendHeartbeat() {
        try {
            val battery = getBatteryLevel()
            val network = getNetworkType()
            val carrier = getCarrierName()

            val serverStatus = when (currentStatus) {
                "busy" -> "busy"
                else -> "online"
            }

            val bodyJson = JSONObject().apply {
                put("batteryLevel", if (battery >= 0) battery else 100)
                put("networkType", network)
                put("simInfo", carrier)
                put("carrier", carrier)
                put("status", serverStatus)
            }

            val request = Request.Builder()
                .url("${serverUrl}/api/voice/devices/heartbeat")
                .header("x-device-token", deviceToken)
                .post(bodyJson.toString().toRequestBody("application/json".toMediaType()))
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (response.isSuccessful) {
                    val batteryStr = if (battery > 0) "$battery%" else "N/A"
                    log("🟢 Online — ব্যাটারি: $batteryStr | নেটওয়ার্ক: $network | সিম: $carrier")
                } else {
                    val errBody = response.body?.string() ?: ""
                    log("⚠️ Heartbeat সতর্কতা (HTTP ${response.code}): $errBody")
                }
            }
        } catch (e: Throwable) {
            log("❌ সংযোগ ত্রুটি: ${e.message ?: "সার্ভার রেসপন্স করছে না"}")
        }
    }

    // ----------------------------------------------------------------------------------
    // Job Polling Loop — every 6 seconds
    // ----------------------------------------------------------------------------------

    private fun startJobPollingLoop() {
        pollingJob?.cancel()
        pollingJob = serviceScope.launch {
            while (isActive) {
                if (deviceToken.isNotBlank() && serverUrl.isNotBlank() && currentStatus == "idle") {
                    checkForPendingJob()
                }
                delay(6_000)
            }
        }
    }

    private fun checkForPendingJob() {
        try {
            val request = Request.Builder()
                .url("${serverUrl}/api/voice/devices/jobs")
                .header("x-device-token", deviceToken)
                .get()
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (response.isSuccessful) {
                    val bodyStr = response.body?.string() ?: "{}"
                    val json = JSONObject(bodyStr)
                    val jobObj = json.optJSONObject("job") ?: return

                    val jobId = jobObj.optString("id", "")
                    val callId = jobObj.optString("callId", "")
                    val phoneNumber = jobObj.optString("phoneNumber", "")
                        .ifBlank { jobObj.optString("customerPhoneNumber", "") }
                    val agentGreeting = jobObj.optJSONObject("agent")
                        ?.optString("greeting", "আসসালামু আলাইকুম! আমি Omnichat থেকে বলছি।")
                        ?: "আসসালামু আলাইকুম! আমি Omnichat থেকে বলছি।"

                    if (phoneNumber.isNotBlank() && jobId.isNotBlank()) {
                        log("📞 নতুন কল অ্যাসাইন হয়েছে: $phoneNumber")
                        // Claim the slot BEFORE launching: executeOutboundCall sets
                        // currentStatus="busy" only after the coroutine starts, so without
                        // this the next 6s poll could claim a second job and double-dial.
                        currentStatus = "busy"
                        serviceScope.launch {
                            try {
                                executeOutboundCall(jobId, callId, phoneNumber, agentGreeting)
                            } catch (t: Throwable) {
                                // executeOutboundCall resets currentStatus in its own finally, but
                                // it can throw BEFORE that try block (SIM routing, notification…).
                                // Without this, one bad job would leave the gateway "busy" forever.
                                currentStatus = "idle"
                                log("❌ কল শুরু করা যায়নি: ${t.message}")
                                reportJobStatus(jobId, callId, "failed", 0, t.message)
                            }
                        }
                    }
                }
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Job polling warning: ${e.message}")
        }
    }

    // ----------------------------------------------------------------------------------
    // Hardware Audio & Speakerphone Routing (Universal Android 8 through 15+)
    // ----------------------------------------------------------------------------------

    private fun enableSpeakerphone(audioManager: AudioManager) {
        try {
            audioManager.mode = AudioManager.MODE_IN_CALL

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val speakerDevice = audioManager.availableCommunicationDevices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                }
                if (speakerDevice != null) {
                    val res = audioManager.setCommunicationDevice(speakerDevice)
                    Log.i(TAG, "Speakerphone setCommunicationDevice(BUILTIN_SPEAKER): $res")
                }
            }
            @Suppress("DEPRECATION")
            audioManager.isSpeakerphoneOn = true
            OmnichatInCallService.routeToSpeakerphone()

            // Ensure voice call volume is at maximum level so AI and caller are crystal clear
            val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL)
            audioManager.setStreamVolume(AudioManager.STREAM_VOICE_CALL, maxVol, 0)
            val maxMusicVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, maxMusicVol, 0)
        } catch (e: Throwable) {
            Log.w(TAG, "enableSpeakerphone warning: ${e.message}")
        }
    }

    private fun disableSpeakerphone(audioManager: AudioManager) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice()
            }
            @Suppress("DEPRECATION")
            audioManager.isSpeakerphoneOn = false
        } catch (ignored: Throwable) {}
    }

    // ----------------------------------------------------------------------------------
    // Outbound Cellular Call Execution — Cloned Voice & Live AI Loop
    // ----------------------------------------------------------------------------------

    @SuppressLint("MissingPermission")
    private suspend fun executeOutboundCall(
        jobId: String,
        callId: String,
        phoneNumber: String,
        agentGreeting: String
    ) {
        currentStatus = "busy"
        val routing = SimHelper.prepareCallRouting(this, phoneNumber)
        updateNotification("📞 কলে যুক্ত হচ্ছে: $phoneNumber...")
        log("📞 $phoneNumber নম্বরে [${routing.simDescription}] দিয়ে কল লাগানো হচ্ছে...")

        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val telephonyManager = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        var callEnded = false
        var callAnswered = false
        var speakerWatchdog: Job? = null

        // Register telephony listener to track call disconnection / hang-up
        val telephonyCallback = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                override fun onCallStateChanged(state: Int) {
                    if (state == TelephonyManager.CALL_STATE_IDLE) {
                        Log.i(TAG, "Telephony reported CALL_STATE_IDLE (call ended/disconnected)")
                        callEnded = true
                    }
                }
            }
        } else null

        val phoneStateListener = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            object : PhoneStateListener() {
                @Deprecated("Deprecated in Java")
                override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                    if (state == TelephonyManager.CALL_STATE_IDLE) {
                        Log.i(TAG, "Telephony reported CALL_STATE_IDLE (call ended/disconnected)")
                        callEnded = true
                    }
                }
            }
        } else null

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && telephonyCallback != null) {
                val executor = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) mainExecutor else java.util.concurrent.Executor { mainHandler.post(it) }
                telephonyManager?.registerTelephonyCallback(executor, telephonyCallback)
            } else if (phoneStateListener != null) {
                telephonyManager?.listen(phoneStateListener, PhoneStateListener.LISTEN_CALL_STATE)
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Failed to register telephony listener: ${e.message}")
        }

        val focusRequest = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .build()
            } catch (e: Throwable) { null }
        } else null

        try {
            reportJobStatus(jobId, callId, "initiating", 0)

            // 1. Dial via Android Cellular Telecom using selected SIM
            var placedViaTelecom = false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && routing.phoneAccountHandle != null) {
                try {
                    val telecomManager = getSystemService(Context.TELECOM_SERVICE) as? android.telecom.TelecomManager
                    telecomManager?.placeCall(Uri.parse("tel:$phoneNumber"), routing.extrasBundle)
                    placedViaTelecom = true
                    Log.i(TAG, "Placed call via TelecomManager using handle: ${routing.phoneAccountHandle}")
                } catch (e: Throwable) {
                    Log.w(TAG, "TelecomManager.placeCall failed, falling back to startActivity: ${e.message}")
                }
            }

            if (!placedViaTelecom) {
                startActivity(routing.dialIntent)
            }

            // 2. Audio routing & In-call communication mode with Speakerphone ON
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                    audioManager.requestAudioFocus(focusRequest)
                }
                audioManager.mode = AudioManager.MODE_IN_CALL
                enableSpeakerphone(audioManager)
            } catch (e: Throwable) {
                Log.w(TAG, "Audio focus warning: ${e.message}")
            }

            // 3. Ringing phase - STRICTLY WAIT FOR ANSWER! DO NOT speak prematurely!
            reportJobStatus(jobId, callId, "ringing", 0)
            log("📞 $phoneNumber নম্বরে রিং হচ্ছে... গ্রাহক ফোন রিসিভ করার অপেক্ষা করছি...")
            updateNotification("📞 রিং হচ্ছে: $phoneNumber (অপেক্ষা করছি)")

            val inCallActive = java.util.concurrent.atomic.AtomicBoolean(false)
            OmnichatInCallService.onCallActiveListener = {
                Log.i(TAG, "InCallService reported Call.STATE_ACTIVE (Remote party answered!)")
                inCallActive.set(true)
            }
            OmnichatInCallService.onCallDisconnectedListener = {
                Log.i(TAG, "InCallService reported Call.STATE_DISCONNECTED")
                callEnded = true
            }

            val dialStartMs = System.currentTimeMillis()
            val maxRingWaitMs = 50_000L // Wait up to 50 seconds for answer
            var firstUtterance: String? = null
            // Once Telecom has reported a live call state, a later IDLE means the call
            // actually dropped — stop waiting instead of burning the full 50s window.
            var sawNonIdleState = false

            // Listen strictly for the answer event. We do NOT run speech recognizer on the ringtone!
            while (System.currentTimeMillis() - dialStartMs < maxRingWaitMs && !callEnded && currentStatus == "busy") {
                // If InCallService reported active call
                if (inCallActive.get() || OmnichatInCallService.currentCall?.state == Call.STATE_ACTIVE) {
                    callAnswered = true
                    log("✅ গ্রাহক ফোন রিসিভ করেছেন! (Telecom Call.STATE_ACTIVE)")
                    break
                }

                // Fallback for companion mode without default dialer:
                // We listen for genuine speech only (e.g. "হ্যালো", "কে বলছেন?")
                val callState = try {
                    telephonyManager?.callState ?: TelephonyManager.CALL_STATE_IDLE
                } catch (t: Throwable) {
                    TelephonyManager.CALL_STATE_IDLE
                }
                if (callState != TelephonyManager.CALL_STATE_IDLE) sawNonIdleState = true
                if (callState == TelephonyManager.CALL_STATE_IDLE && sawNonIdleState) {
                    log("Call dropped: telephony state returned to IDLE before answer")
                    break
                }

                if (!OmnichatInCallService.isServiceBound) {
                    val elapsed = System.currentTimeMillis() - dialStartMs
                    // Give at least 5 seconds for cellular modem call setup and dialer tones before listening
                    if (elapsed < 5000L) {
                        delay(500)
                        continue
                    }
                    val speech = listenForSpeech(timeoutMs = 4_000)
                    if (!speech.isNullOrBlank()) {
                        val clean = speech.trim()
                        // Filter out common ringback tone acoustic artifacts (e.g. "তু", "beep")
                        if (clean.length > 2 && !clean.contains("তু") && !clean.contains("beep")) {
                            firstUtterance = clean
                            callAnswered = true
                            log("✅ গ্রাহকের কণ্ঠস্বর শনাক্ত হয়েছে: \"$clean\"")
                            break
                        }
                    }
                } else {
                    delay(400)
                }

                if (callEnded) {
                    log("📴 কলটি রিসিভ করার আগেই কেটে দেওয়া হয়েছে বা শেষ হয়েছে।")
                    break
                }
            }

            if (!callEnded && callAnswered && currentStatus == "busy") {
                reportJobStatus(jobId, callId, "connected", 0)
                reportJobStatus(jobId, callId, "ai_active", 0)
                log("✅ কল সফলভাবে যুক্ত হয়েছে! এআই সরাসরি লাইভ কথা বলছে...")
                updateNotification("🎙️ এআই কথা বলছে: $phoneNumber")

                val useSpeaker = getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE)
                    .getBoolean("use_speakerphone", true)

                if (useSpeaker) {
                    // Lock loudspeaker ON when call connects
                    enableSpeakerphone(audioManager)

                    speakerWatchdog = serviceScope.launch {
                        while (!callEnded && currentStatus == "busy") {
                            try {
                                enableSpeakerphone(audioManager)
                            } catch (ignored: Throwable) {}
                            delay(1500)
                        }
                    }
                } else {
                    log("🎧 নিরিবিলি মোড সক্রিয় (লাউডস্পিকার বন্ধ রাখা হয়েছে)")
                    audioManager.mode = AudioManager.MODE_IN_CALL
                    disableSpeakerphone(audioManager)
                }

                val callStartMs = System.currentTimeMillis()

                // If customer said something like "হ্যালো" or "কে বলছেন":
                // Send it to AI or speak greeting after a brief natural pause
                if (!firstUtterance.isNullOrBlank()) {
                    log("👤 গ্রাহক: \"$firstUtterance\"")
                    val initialReply = getAiTurnResponse(callId, firstUtterance) ?: agentGreeting
                    log("🤖 এআই: \"$initialReply\"")
                    playVoiceSpeech(initialReply, callId)
                } else {
                    // Customer answered silently, wait 1 second for them to say hello, then greet
                    delay(1000)
                    log("🤖 এআই শুভেচ্ছা বার্তা: \"$agentGreeting\"")
                    playVoiceSpeech(agentGreeting, callId)
                }

                // 5. Live AI Two-Way Conversation Loop
                val maxDurationMs = 5 * 60 * 1000L
                var turnCount = 0
                var consecutiveSilence = 0

                while (System.currentTimeMillis() - callStartMs < maxDurationMs && !callEnded && currentStatus == "busy") {
                    turnCount++
                    log("🎙️ Turn $turnCount: গ্রাহকের কথা শুনছি... (এখন কথা বলুন)")

                    val customerSpeech = listenForSpeech(timeoutMs = 9_000)

                    if (callEnded) {
                        log("📴 গ্রাহক ফোন রেখে দিয়েছেন।")
                        break
                    }

                    if (customerSpeech.isNullOrBlank()) {
                        consecutiveSilence++
                        if (consecutiveSilence == 1) {
                            // Prompt politely if silence
                            val prompt = "হ্যালো, আপনি কি আমাকে শুনতে পাচ্ছেন?"
                            log("🤖 এআই: \"$prompt\"")
                            playVoiceSpeech(prompt, callId)
                            continue
                        } else if (consecutiveSilence >= 3) {
                            log("🔇 কোনো কথা শোনা যায়নি। কল সমাপ্ত হচ্ছে।")
                            break
                        }
                        continue
                    }

                    consecutiveSilence = 0
                    log("👤 গ্রাহক: \"$customerSpeech\"")

                    val aiReply = getAiTurnResponse(callId, customerSpeech)
                    if (aiReply.isNullOrBlank()) {
                        log("⚠️ এআই রেসপন্সে সাময়িক বিলম্ব, মার্জিতভাবে গ্রাহকের কথা পুনরায় জানতে চাওয়া হচ্ছে।")
                        val retryPrompt = "জি ভাইয়া, কথাটি একটু পরিষ্কার শুনতে পারিনি। দয়া করে আর একবার বলবেন কি?"
                        log("🤖 এআই: \"$retryPrompt\"")
                        playVoiceSpeech(retryPrompt, callId)
                        continue
                    }

                    log("🤖 এআই: \"$aiReply\"")
                    playVoiceSpeech(aiReply, callId)
                    delay(200)
                }

                val durationSec = ((System.currentTimeMillis() - callStartMs) / 1000).toInt()
                log("✅ $phoneNumber-এর সাথে কথা সফলভাবে শেষ হয়েছে। সময়: ${durationSec}s")
                reportJobStatus(jobId, callId, "completed", durationSec)
            } else {
                // Call was rejected or timed out without answer
                log("⚠️ কল কানেক্ট হয়নি বা মিসড হয়েছে।")
                val noAnswerReason = if (callEnded) {
                    "Call not answered or declined"
                } else if (!OmnichatInCallService.isServiceBound) {
                    "Answer state could not be observed: make Omnichat the default dialer so the app can read real telecom call state"
                } else {
                    "Call not answered"
                }
                reportJobStatus(jobId, callId, if (callEnded) "missed" else "failed", 0, noAnswerReason)
            }

        } catch (e: Throwable) {
            Log.e(TAG, "কল চলাকালীন ত্রুটি: ${e.message}", e)
            log("❌ কল ত্রুটি: ${e.message}")
            reportJobStatus(jobId, callId, "failed", 0, e.message)
        } finally {
            OmnichatInCallService.onCallActiveListener = null
            OmnichatInCallService.onCallDisconnectedListener = null

            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && telephonyCallback != null) {
                    telephonyManager?.unregisterTelephonyCallback(telephonyCallback)
                } else if (phoneStateListener != null) {
                    telephonyManager?.listen(phoneStateListener, PhoneStateListener.LISTEN_NONE)
                }
            } catch (ignored: Throwable) {}

            try {
                speakerWatchdog?.cancel()
                disableSpeakerphone(audioManager)
                audioManager.mode = AudioManager.MODE_NORMAL
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                    audioManager.abandonAudioFocusRequest(focusRequest)
                }
            } catch (ignored: Throwable) {}

            currentStatus = "idle"
            updateNotification("Online — কলিংয়ের জন্য প্রস্তুত")
            log("📴 কল সেশন শেষ। পরবর্তী কলের জন্য অপেক্ষা করছি...")
        }
    }

    // ----------------------------------------------------------------------------------
    // Inbound Cellular Calling — Auto-Answer & Live AI Response Engine
    // ----------------------------------------------------------------------------------

    private fun startInboundCallMonitoring() {
        // 1. Direct Telecom InCallService hook (instant and highest priority)
        OmnichatInCallService.onIncomingRingingListener = { _, incomingNum ->
            val number = if (incomingNum.isNotBlank()) incomingNum else "গ্রাহক"
            if (currentStatus != "busy" && !isHandlingInboundCall) {
                // Claim the "busy" slot synchronously: the InCallService hook and this
                // TelephonyManager hook can both fire for the same ring, so claim it
                // before the async launch or the second hook starts a duplicate handler.
                currentStatus = "busy"
                log("📞 ইনকামিং কল আসছে: $number (InCallService)। এআই রিসিভ করছে...")
                updateNotification("📞 ইনকামিং কল আসছে: $number")
                serviceScope.launch {
                    try {
                        executeInboundCall(number)
                    } catch (t: Throwable) {
                        // Without this the coroutine dies silently and the gateway stays
                        // "busy" forever, permanently refusing every later call.
                        Log.e(TAG, "Inbound call failed: ${t.message}", t)
                        currentStatus = "idle"
                        isHandlingInboundCall = false
                        updateNotification("Online - ready for calls")
                        log("Inbound call failed: ${t.message}")
                    }
                }
            }
        }

        // 2. TelephonyManager fallback hook for all Android versions (8 through 15+)
        val telephonyManager = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val callback = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                    override fun onCallStateChanged(state: Int) {
                        handleGlobalCallState(state, null)
                    }
                }
                inboundTelephonyCallback = callback
                val executor = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) mainExecutor else java.util.concurrent.Executor { mainHandler.post(it) }
                telephonyManager.registerTelephonyCallback(executor, callback)
            } else {
                val listener = object : PhoneStateListener() {
                    @Deprecated("Deprecated in Java")
                    override fun onCallStateChanged(state: Int, incomingNumber: String?) {
                        handleGlobalCallState(state, incomingNumber)
                    }
                }
                inboundPhoneStateListener = listener
                telephonyManager.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
            }
            Log.i(TAG, "Inbound call monitoring registered.")
        } catch (e: Throwable) {
            Log.w(TAG, "Failed to register inbound call monitoring: ${e.message}")
        }
    }

    private fun stopInboundCallMonitoring() {
        OmnichatInCallService.onIncomingRingingListener = null
        val telephonyManager = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && inboundTelephonyCallback != null) {
                telephonyManager.unregisterTelephonyCallback(inboundTelephonyCallback as TelephonyCallback)
            } else if (inboundPhoneStateListener != null) {
                telephonyManager.listen(inboundPhoneStateListener, PhoneStateListener.LISTEN_NONE)
            }
        } catch (ignored: Throwable) {}
        inboundTelephonyCallback = null
        inboundPhoneStateListener = null
    }

    private fun handleGlobalCallState(state: Int, incomingNumber: String?) {
        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                if (currentStatus != "busy" && !isHandlingInboundCall) {
                    // Claim the "busy" slot synchronously: the InCallService hook and this
                    // TelephonyManager hook can both fire for the same ring, and
                    // serviceScope.launch is async, so without this the second hook would
                    // start a duplicate inbound handler.
                    currentStatus = "busy"
                    val number = incomingNumber ?: "গ্রাহক"
                    log("📞 ইনকামিং কল আসছে: $number। এআই স্বয়ংক্রিয়ভাবে রিসিভ করার প্রস্তুতি নিচ্ছে...")
                    updateNotification("📞 ইনকামিং কল আসছে: $number")
                    serviceScope.launch {
                        try {
                            executeInboundCall(number)
                        } catch (t: Throwable) {
                            // See the InCallService hook above: always release "busy".
                            Log.e(TAG, "Inbound call failed: ${t.message}", t)
                            currentStatus = "idle"
                            isHandlingInboundCall = false
                            updateNotification("Online - ready for calls")
                            log("Inbound call failed: ${t.message}")
                        }
                    }
                }
            }
            TelephonyManager.CALL_STATE_IDLE -> {
                if (isHandlingInboundCall) {
                    log("📴 ইনকামিং কল শেষ হয়েছে।")
                }
            }
        }
    }

    @SuppressLint("MissingPermission")
    private suspend fun executeInboundCall(callerNumber: String) {
        isHandlingInboundCall = true
        currentStatus = "busy"
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val telephonyManager = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        var speakerWatchdog: Job? = null

        // Wait 1.0 second so phone completes initial ring alert
        delay(1000)

        // 1. Multi-tier Auto-Answer incoming call
        var answered = false

        // Tier 1: Native InCallService (100% reliable)
        try {
            answered = OmnichatInCallService.answerActiveCall()
            if (answered) {
                log("✅ ইনকামিং কল স্বয়ংক্রিয়ভাবে রিসিভ করা হয়েছে (InCallService)!")
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Tier 1 InCallService answer warning: ${e.message}")
        }

        // Tier 2: TelecomManager.acceptRingingCall (Android 8.0+)
        if (!answered && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val telecomManager = getSystemService(Context.TELECOM_SERVICE) as? android.telecom.TelecomManager
                telecomManager?.acceptRingingCall()
                answered = true
                log("✅ ইনকামিং কল স্বয়ংক্রিয়ভাবে রিসিভ করা হয়েছে (TelecomManager)!")
            } catch (e: Throwable) {
                Log.w(TAG, "Tier 2 TelecomManager.acceptRingingCall warning: ${e.message}")
            }
        }

        // Tier 3: Media button event injection (Headset Hook simulation - universal Android fallback)
        if (!answered) {
            try {
                val downEvent = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_HEADSETHOOK)
                val upEvent = KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_HEADSETHOOK)
                audioManager.dispatchMediaKeyEvent(downEvent)
                audioManager.dispatchMediaKeyEvent(upEvent)
                answered = true
                log("✅ ইনকামিং কল স্বয়ংক্রিয়ভাবে রিসিভ করা হয়েছে (Headset Hook Event)!")
            } catch (e: Throwable) {
                Log.w(TAG, "Tier 3 HeadsetHook warning: ${e.message}")
            }
        }

        // 1b. VERIFY the answer actually happened before the AI says a single word.
        // Tier 2/3 only *request* an answer (they cannot confirm it), so trusting
        // them blindly would play the greeting while the phone is still ringing.
        // For an INBOUND call Telecom really does transition RINGING -> OFFHOOK
        // (or InCallService -> STATE_ACTIVE) when the remote side picks up, so this
        // is genuine telephony state, not a timer.
        var answerVerified = false
        if (answered) {
            val verifyDeadline = System.currentTimeMillis() + 5_000L
            while (System.currentTimeMillis() < verifyDeadline) {
                val inCallActive = OmnichatInCallService.currentCall?.state == Call.STATE_ACTIVE
                val offHook = telephonyManager?.callState == TelephonyManager.CALL_STATE_OFFHOOK
                if (inCallActive || offHook) {
                    answerVerified = true
                    log("✅ ইনকামিং কল রিসিভ হয়েছে (টেলিকম স্টেট ভেরিফাইড)!")
                    break
                }
                val stillRinging = telephonyManager?.callState == TelephonyManager.CALL_STATE_RINGING
                if (!stillRinging && !inCallActive && OmnichatInCallService.currentCall == null &&
                    telephonyManager?.callState == TelephonyManager.CALL_STATE_IDLE
                ) {
                    break
                }
                delay(200)
            }
        }

        if (!answerVerified) {
            log("⚠️ ইনকামিং কল রিসিভ হয়নি বা ভেরিফাই করা যায়নি — এআই কোনো বার্তা বলবে না।")
            updateNotification("Online — কলিংয়ের জন্য প্রস্তুত")
            isHandlingInboundCall = false
            currentStatus = "idle"
            return
        }

        // 2. Audio routing to in-call and speakerphone
        val focusRequest = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .build()
            } catch (e: Throwable) { null }
        } else null

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                audioManager.requestAudioFocus(focusRequest)
            }
            audioManager.mode = AudioManager.MODE_IN_CALL
            enableSpeakerphone(audioManager)
        } catch (e: Throwable) {
            Log.w(TAG, "Inbound audio setup warning: ${e.message}")
        }

        val useSpeaker = getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE)
            .getBoolean("use_speakerphone", true)

        if (useSpeaker) {
            audioManager.mode = AudioManager.MODE_IN_CALL
            enableSpeakerphone(audioManager)

            speakerWatchdog = serviceScope.launch {
                while (currentStatus == "busy" && isHandlingInboundCall) {
                    try {
                        enableSpeakerphone(audioManager)
                    } catch (ignored: Throwable) {}
                    delay(1500)
                }
            }
        } else {
            log("🎧 নিরিবিলি মোড সক্রিয় (লাউডস্পিকার বন্ধ রাখা হয়েছে)")
            audioManager.mode = AudioManager.MODE_IN_CALL
            disableSpeakerphone(audioManager)
        }

        // 3. Register Inbound Call with Server
        var callId = ""
        var greeting = "আসসালামু আলাইকুম, আমি আপনাকে কীভাবে সাহায্য করতে পারি?"

        try {
            val inboundData = registerInboundCallOnServer(callerNumber)
            if (inboundData != null) {
                callId = inboundData.optString("callId", "")
                greeting = inboundData.optString("greeting", greeting)
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Register inbound call warning: ${e.message}")
        }

        log("🤖 এআই সালাম ও শুভেচ্ছা জানাচ্ছে...")
        updateNotification("🎙️ এআই কথা বলছে: $callerNumber")

        // 4. Speak Greeting
        delay(800)
        playVoiceSpeech(greeting, callId)

        // 5. Live AI Conversation Turn Loop
        val callStartMs = System.currentTimeMillis()
        val maxDurationMs = 5 * 60 * 1000L
        var turnCount = 0
        var consecutiveSilence = 0

        while (System.currentTimeMillis() - callStartMs < maxDurationMs && currentStatus == "busy") {
            turnCount++
            log("🎙️ Turn $turnCount: কাস্টমারের কথা শুনছি... (এখন কথা বলুন)")

            val customerSpeech = listenForSpeech(timeoutMs = 9_000)

            if (telephonyManager?.callState == TelephonyManager.CALL_STATE_IDLE) {
                log("📴 কাস্টমার ফোন রেখে দিয়েছেন।")
                break
            }

            if (customerSpeech.isNullOrBlank()) {
                consecutiveSilence++
                if (consecutiveSilence == 1) {
                    val prompt = "হ্যালো, আপনি কি আমাকে শুনতে পাচ্ছেন?"
                    log("🤖 এআই: \"$prompt\"")
                    playVoiceSpeech(prompt, callId)
                    continue
                } else if (consecutiveSilence >= 3) {
                    log("🔇 কোনো কথা শোনা যায়নি। কল সমাপ্ত হচ্ছে।")
                    break
                }
                continue
            }

            consecutiveSilence = 0
            log("👤 কাস্টমার: \"$customerSpeech\"")

            val aiReply = getAiTurnResponse(callId, customerSpeech)
            if (aiReply.isNullOrBlank()) {
                log("⚠️ এআই রেসপন্সে সাময়িক বিলম্ব, মার্জিতভাবে কাস্টমারের কথা পুনরায় জানতে চাওয়া হচ্ছে।")
                val retryPrompt = "জি ভাইয়া, কথাটি একটু পরিষ্কার শুনতে পারিনি। দয়া করে আর একবার বলবেন কি?"
                log("🤖 এআই: \"$retryPrompt\"")
                playVoiceSpeech(retryPrompt, callId)
                continue
            }

            log("🤖 এআই: \"$aiReply\"")
            playVoiceSpeech(aiReply, callId)
            delay(200)
        }

        val durationSec = ((System.currentTimeMillis() - callStartMs) / 1000).toInt()
        log("✅ ইনকামিং কল সমাপ্ত। সময়: ${durationSec}s")
        completeInboundCallOnServer(callId, durationSec)

        // Cleanup
        try {
            speakerWatchdog?.cancel()
            disableSpeakerphone(audioManager)
            audioManager.mode = AudioManager.MODE_NORMAL
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                audioManager.abandonAudioFocusRequest(focusRequest)
            }
        } catch (ignored: Throwable) {}

        isHandlingInboundCall = false
        currentStatus = "idle"
        updateNotification("Online — কলিংয়ের জন্য প্রস্তুত")
    }

    private fun registerInboundCallOnServer(callerNumber: String): JSONObject? {
        return try {
            val body = JSONObject().apply {
                put("callerNumber", callerNumber)
            }
            val request = Request.Builder()
                .url("${serverUrl}/api/voice/devices/inbound")
                .header("x-device-token", deviceToken)
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (response.isSuccessful) {
                    JSONObject(response.body?.string() ?: "{}")
                } else null
            }
        } catch (e: Throwable) {
            Log.w(TAG, "registerInboundCallOnServer error: ${e.message}")
            null
        }
    }

    private fun completeInboundCallOnServer(callId: String, durationSec: Int) {
        if (callId.isBlank()) return
        try {
            val body = JSONObject().apply {
                put("callId", callId)
                put("durationSeconds", durationSec)
                put("status", "completed")
            }
            val request = Request.Builder()
                .url("${serverUrl}/api/voice/devices/inbound")
                .header("x-device-token", deviceToken)
                .patch(body.toString().toRequestBody("application/json".toMediaType()))
                .build()

            httpClient.newCall(request).execute().close()
        } catch (e: Throwable) {
            Log.w(TAG, "completeInboundCallOnServer error: ${e.message}")
        }
    }

    // ----------------------------------------------------------------------------------
    // Voice Playback — Cloned Neural Voice with local TTS fallback
    // ----------------------------------------------------------------------------------

    private suspend fun playVoiceSpeech(text: String, callId: String) {
        val cleanText = text.replace("*", "").replace("#", "").replace("`", "").trim()
        if (cleanText.isBlank()) return

        // 1. Try server-side cloned voice synthesis (ElevenLabs owner voice clone)
        val synthesizedPlayed = tryPlayServerClonedAudio(cleanText)
        if (synthesizedPlayed) {
            return
        }

        // 2. Fallback to local high-quality Android Text-To-Speech
        speakWithLocalTTS(cleanText)
    }

    private suspend fun tryPlayServerClonedAudio(text: String): Boolean = withContext(Dispatchers.IO) {
        val tempFile = File(cacheDir, "speech_${System.currentTimeMillis()}.mp3")
        var downloaded = false
        try {
            // 1. Download synthesized MP3 with generous network timeout (10 seconds)
            downloaded = withTimeoutOrNull(10_000L) {
                try {
                    val bodyJson = JSONObject().apply {
                        put("text", text)
                    }

                    val request = Request.Builder()
                        .url("${serverUrl}/api/voice/synthesize")
                        .header("x-device-token", deviceToken)
                        .post(bodyJson.toString().toRequestBody("application/json".toMediaType()))
                        .build()

                    val response = httpClient.newCall(request).execute()
                    val contentType = response.header("Content-Type", "")

                    if (response.isSuccessful && (contentType?.contains("audio") == true || contentType?.contains("mpeg") == true)) {
                        val bytes = response.body?.bytes() ?: return@withTimeoutOrNull false
                        if (bytes.isNotEmpty()) {
                            FileOutputStream(tempFile).use { it.write(bytes) }
                            return@withTimeoutOrNull true
                        }
                    } else {
                        Log.w(TAG, "Speech synthesis HTTP ${response.code} (contentType=$contentType)")
                    }
                    false
                } catch (e: Throwable) {
                    Log.e(TAG, "Speech synthesis download error: ${e.message}")
                    false
                }
            } ?: false

            // 2. Play audio completely without premature cancellation (up to 35s)
            if (downloaded && tempFile.exists() && tempFile.length() > 0) {
                val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val useSpeaker = getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE)
                    .getBoolean("use_speakerphone", true)
                if (useSpeaker) {
                    enableSpeakerphone(audioManager)
                }
                withTimeoutOrNull(35_000L) {
                    playAudioFile(tempFile)
                }
                return@withContext true
            }
        } catch (e: Throwable) {
            Log.e(TAG, "Audio playback error: ${e.message}", e)
        } finally {
            try {
                if (tempFile.exists()) tempFile.delete()
            } catch (ignored: Throwable) {}
        }
        false
    }

    private suspend fun playAudioFile(file: File) = suspendCancellableCoroutine<Unit> { cont ->
        mainHandler.post {
            val mediaPlayer = MediaPlayer()
            try {
                mediaPlayer.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                mediaPlayer.setDataSource(file.absolutePath)
                mediaPlayer.setOnCompletionListener {
                    mediaPlayer.release()
                    if (cont.isActive) cont.resume(Unit)
                }
                mediaPlayer.setOnErrorListener { _, what, extra ->
                    Log.w(TAG, "MediaPlayer error: what=$what, extra=$extra")
                    mediaPlayer.release()
                    if (cont.isActive) cont.resume(Unit)
                    true
                }
                mediaPlayer.prepare()
                mediaPlayer.start()
            } catch (e: Throwable) {
                Log.e(TAG, "MediaPlayer start failed: ${e.message}")
                mediaPlayer.release()
                if (cont.isActive) cont.resume(Unit)
            }

            cont.invokeOnCancellation {
                try {
                    if (mediaPlayer.isPlaying) mediaPlayer.stop()
                    mediaPlayer.release()
                } catch (ignored: Throwable) {}
            }
        }
    }

    private suspend fun speakWithLocalTTS(text: String) {
        if (!ttsReady || tts == null || text.isBlank()) return

        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val useSpeaker = getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE)
            .getBoolean("use_speakerphone", true)
        if (useSpeaker) {
            enableSpeakerphone(audioManager)
        }

        suspendCancellableCoroutine<Unit> { cont ->
            val utteranceId = "tts_${System.currentTimeMillis()}"
            mainHandler.post {
                try {
                    tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}
                        override fun onDone(utteranceId: String?) {
                            if (cont.isActive) cont.resume(Unit)
                        }
                        override fun onError(utteranceId: String?) {
                            if (cont.isActive) cont.resume(Unit)
                        }
                    })

                    val params = Bundle().apply {
                        putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId)
                        // Route the fallback TTS onto the voice-call stream so the AI voice is
                        // mixed into the cellular uplink instead of the media/music stream.
                        putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_VOICE_CALL)
                    }
                    tts?.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
                } catch (e: Throwable) {
                    if (cont.isActive) cont.resume(Unit)
                }
            }

            cont.invokeOnCancellation {
                mainHandler.post {
                    try { tts?.stop() } catch (ignored: Throwable) {}
                }
            }
        }
    }

    // ----------------------------------------------------------------------------------
    // Speech Recognition — 100% Main Thread Safe & Fast Responsive Turn-Taking
    // ----------------------------------------------------------------------------------

    private suspend fun listenForSpeech(timeoutMs: Long = 10_000): String? {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Log.w(TAG, "SpeechRecognizer is not available on this device.")
            delay(1500)
            return null
        }

        return suspendCancellableCoroutine { cont ->
            mainHandler.post {
                var recognizer: SpeechRecognizer? = null
                try {
                    recognizer = SpeechRecognizer.createSpeechRecognizer(applicationContext)
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, "bn-BD")
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "bn-BD")
                        putExtra("android.speech.extra.EXTRA_ADDITIONAL_LANGUAGES", arrayOf("bn-BD", "bn-IN", "en-US"))
                        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                        putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
                        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                        putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false)
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 800L)
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 900L)
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 700L)
                    }

                    val timeoutJob = serviceScope.launch {
                        delay(timeoutMs)
                        mainHandler.post {
                            try {
                                recognizer?.cancel()
                                recognizer?.destroy()
                            } catch (ignored: Throwable) {}
                            if (cont.isActive) cont.resume(null)
                        }
                    }

                    recognizer.setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {
                            Log.i(TAG, "SpeechRecognizer ready for speech.")
                        }

                        override fun onBeginningOfSpeech() {
                            log("👂 কথা শোনা যাচ্ছে...")
                        }

                        override fun onRmsChanged(rmsdB: Float) {}
                        override fun onBufferReceived(buffer: ByteArray?) {}
                        override fun onEndOfSpeech() {
                            Log.i(TAG, "SpeechRecognizer end of speech.")
                        }

                        override fun onPartialResults(partialResults: Bundle?) {
                            val partial = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                            if (!partial.isNullOrBlank()) {
                                Log.i(TAG, "SpeechRecognizer partial: $partial")
                            }
                        }

                        override fun onEvent(eventType: Int, params: Bundle?) {}

                        override fun onResults(results: Bundle?) {
                            timeoutJob.cancel()
                            mainHandler.post {
                                try { recognizer?.destroy() } catch (ignored: Throwable) {}
                            }
                            val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            val text = matches?.firstOrNull { it.isNotBlank() }
                            Log.i(TAG, "SpeechRecognizer recognized: $text (candidates: $matches)")
                            if (cont.isActive) cont.resume(text)
                        }

                        override fun onError(error: Int) {
                            timeoutJob.cancel()
                            mainHandler.post {
                                try { recognizer?.destroy() } catch (ignored: Throwable) {}
                            }
                            val errorDesc = when (error) {
                                SpeechRecognizer.ERROR_AUDIO -> "মাইক্রোফোন অডিও ত্রুটি ($error)"
                                SpeechRecognizer.ERROR_CLIENT -> "ক্লায়েন্ট ত্রুটি ($error)"
                                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "পারমিশন ঘাটতি ($error)"
                                SpeechRecognizer.ERROR_NETWORK -> "নেটওয়ার্ক ত্রুটি ($error)"
                                SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "টাইমআউট ($error)"
                                SpeechRecognizer.ERROR_NO_MATCH -> "শব্দ বোঝা যায়নি"
                                SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "রেকগনাইজার ব্যস্ত ($error)"
                                SpeechRecognizer.ERROR_SERVER -> "সার্ভার এরর ($error)"
                                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "নীরবতা (কথা শোনা যায়নি)"
                                else -> "কোড: $error"
                            }
                            Log.w(TAG, "SpeechRecognizer error: $errorDesc ($error)")
                            if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                                log("⚠️ ভয়েস ইনপুট: $errorDesc")
                            }
                            if (cont.isActive) cont.resume(null)
                        }
                    })

                    recognizer.startListening(intent)

                    cont.invokeOnCancellation {
                        timeoutJob.cancel()
                        mainHandler.post {
                            try {
                                recognizer?.cancel()
                                recognizer?.destroy()
                            } catch (ignored: Throwable) {}
                        }
                    }

                } catch (e: Throwable) {
                    Log.e(TAG, "Failed to start SpeechRecognizer: ${e.message}")
                    try { recognizer?.destroy() } catch (ignored: Throwable) {}
                    if (cont.isActive) cont.resume(null)
                }
            }
        }
    }

    // ----------------------------------------------------------------------------------
    // AI Turn Request
    // ----------------------------------------------------------------------------------

    private fun getAiTurnResponse(callId: String, transcript: String): String? {
        return try {
            val body = JSONObject().apply {
                put("callId", callId)
                put("transcript", transcript)
            }

            val request = Request.Builder()
                .url("${serverUrl}/api/voice/session/turn")
                .header("x-device-token", deviceToken)
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (response.isSuccessful) {
                    val json = JSONObject(response.body?.string() ?: "{}")
                    json.optString("reply", null)
                } else {
                    Log.w(TAG, "AI turn response code HTTP ${response.code}")
                    null
                }
            }
        } catch (e: Throwable) {
            Log.e(TAG, "AI turn request failed: ${e.message}")
            null
        }
    }

    // ----------------------------------------------------------------------------------
    // Job Status Reporting
    // ----------------------------------------------------------------------------------

    private fun reportJobStatus(
        jobId: String,
        callId: String,
        status: String,
        durationSec: Int,
        errorMsg: String? = null
    ) {
        if (jobId.isBlank()) return
        try {
            val body = JSONObject().apply {
                put("jobId", jobId)
                if (callId.isNotBlank()) put("callId", callId)
                put("status", status)
                put("durationSeconds", durationSec)
                if (errorMsg != null) put("errorMessage", errorMsg.take(500))
            }
            val request = Request.Builder()
                .url("${serverUrl}/api/voice/devices/jobs")
                .header("x-device-token", deviceToken)
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()

            httpClient.newCall(request).execute().close()
        } catch (e: Throwable) {
            Log.e(TAG, "Failed to report job status: ${e.message}")
        }
    }

    private fun String.sanitizeUrl(): String {
        var url = this.trim().trimEnd('/')
        if (url.isNotBlank() && !url.startsWith("http://") && !url.startsWith("https://")) {
            url = "http://$url"
        }
        return url
    }
}
