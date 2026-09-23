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

        fun log(msg: String) {
            lastLogMessage = msg
            Log.i(TAG, msg)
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

        // 1. Android 8.0+ / 14+ CRITICAL: ALWAYS call startForeground immediately
        // to prevent ForegroundServiceDidNotStartInTimeException.
        val notification = buildNotification("Omnichat Gateway সচল রয়েছে...")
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
        } catch (e: Throwable) {
            Log.w(TAG, "startForeground with dataSync type failed, attempting default: ${e.message}")
            try {
                startForeground(NOTIFICATION_ID, notification)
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

        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        heartbeatJob?.cancel()
        pollingJob?.cancel()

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
                        log("📞 নতুন কল অ্যাসাইন হয়েছে: $phoneNumber")
                        serviceScope.launch {
                            executeOutboundCall(jobId, callId, phoneNumber, agentGreeting)
                        }
                    }
                }
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Job polling warning: ${e.message}")
        }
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

            // 2. Allow ringing phase
            delay(2_000)
            reportJobStatus(jobId, callId, "ringing", 0)
            delay(5_000)

            // 3. Audio routing & In-call communication mode with Speakerphone ON
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                    audioManager.requestAudioFocus(focusRequest)
                }
                audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
                audioManager.isSpeakerphoneOn = true
            } catch (e: Throwable) {
                Log.w(TAG, "Audio focus warning: ${e.message}")
            }

            reportJobStatus(jobId, callId, "connected", 0)
            log("✅ কল কানেক্ট হয়েছে। এআই ভয়েস শুরু হচ্ছে...")
            updateNotification("🎙️ এআই কথা বলছে: $phoneNumber")

            val callStartMs = System.currentTimeMillis()

            // 4. Speak Initial Greeting (Cloned Voice or TTS)
            delay(1_000)
            playVoiceSpeech(agentGreeting, callId)
            delay(1_500)

            reportJobStatus(jobId, callId, "ai_active", 0)

            // 5. Live AI Conversation Turn Loop
            val maxDurationMs = 5 * 60 * 1000L
            var turnCount = 0
            var silenceCount = 0

            while (System.currentTimeMillis() - callStartMs < maxDurationMs && currentStatus == "busy") {
                turnCount++
                log("🎙️ Turn $turnCount: আপনার কথা শুনছি... (এখন কথা বলুন)")

                val customerSpeech = listenForSpeech(timeoutMs = 10_000)

                if (customerSpeech.isNullOrBlank()) {
                    silenceCount++
                    if (silenceCount >= 3) {
                        log("🔇 কোনো কথা শোনা যায়নি। কল সমাপ্ত হচ্ছে।")
                        break
                    }
                    continue
                }

                silenceCount = 0
                log("👤 কাস্টমার: \"$customerSpeech\"")

                val aiReply = getAiTurnResponse(callId, customerSpeech)

                if (aiReply.isNullOrBlank()) {
                    log("⚠️ এআই কোনো উত্তর ফেরত দেয়নি, কল শেষ করা হচ্ছে।")
                    break
                }

                log("🤖 এআই: \"$aiReply\"")
                playVoiceSpeech(aiReply, callId)
                delay(300)
            }

            val durationSec = ((System.currentTimeMillis() - callStartMs) / 1000).toInt()
            log("✅ $phoneNumber-এর সাথে কল সফলভাবে শেষ হয়েছে। সময়: ${durationSec}s")
            reportJobStatus(jobId, callId, "completed", durationSec)

        } catch (e: Throwable) {
            Log.e(TAG, "কল চলাকালীন ত্রুটি: ${e.message}", e)
            log("❌ কল ত্রুটি: ${e.message}")
            reportJobStatus(jobId, callId, "failed", 0, e.message)
        } finally {
            try {
                audioManager.isSpeakerphoneOn = false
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
    // Voice Playback — Cloned Neural Voice with local TTS fallback
    // ----------------------------------------------------------------------------------

    private suspend fun playVoiceSpeech(text: String, callId: String) {
        if (text.isBlank()) return

        // 1. Try server-side cloned voice synthesis (ElevenLabs owner voice clone)
        val synthesizedPlayed = tryPlayServerClonedAudio(text)
        if (synthesizedPlayed) {
            return
        }

        // 2. Fallback to local high-quality Android Text-To-Speech
        speakWithLocalTTS(text)
    }

    private suspend fun tryPlayServerClonedAudio(text: String): Boolean = withContext(Dispatchers.IO) {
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
                val bytes = response.body?.bytes() ?: return@withContext false
                if (bytes.isNotEmpty()) {
                    val tempFile = File(cacheDir, "speech_${System.currentTimeMillis()}.mp3")
                    FileOutputStream(tempFile).use { it.write(bytes) }

                    playAudioFile(tempFile)
                    tempFile.delete()
                    return@withContext true
                }
            }
            false
        } catch (e: Throwable) {
            Log.w(TAG, "Server cloned voice synthesis unavailable, using device TTS: ${e.message}")
            false
        }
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
                mediaPlayer.setOnErrorListener { _, _, _ ->
                    mediaPlayer.release()
                    if (cont.isActive) cont.resume(Unit)
                    true
                }
                mediaPlayer.prepare()
                mediaPlayer.start()
            } catch (e: Throwable) {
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
    // Speech Recognition — 100% Main Thread Safe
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
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 1500L)
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1000L)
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
