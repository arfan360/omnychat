# Android AI Calling Architecture & Technical Validation Guide

> **Omnichat 3-Mode Live AI Calling System**  
> *Target Platforms: Android 10 (API 29) through Android 15 (API 35)*

---

## 1. Executive Summary & Android Technical Reality

In Mode 2 (Android Phone Only) and Mode 3 (Computer + Android), an Android mobile device acts as an autonomous calling gateway for Omnichat. It executes outbound scheduled calls via its local SIM card and communicates with the Central Omnichat AI Brain over the network.

**Critical Architectural Mandate**:
The Android calling gateway must operate independently when the user's computer/browser is **OFF**. To achieve this, scheduling and device orchestration reside in the Omnichat Cloud Backend. The Android device maintains a secure, persistent session using a cryptographically generated `deviceToken` (`X-Device-Token`).

---

## 2. Technical Validation: Cellular Call Audio Sandboxing (Section 18)

### 2.1 The Platform Limitation (Android 10 – Android 15)
On stock Android operating systems from Android 10 (API 29) through Android 15 (API 35), Google imposes strict operating system security and privacy restrictions on cellular call audio:
1. **`MediaRecorder.AudioSource.VOICE_CALL` Restrictions**: Third-party applications cannot directly capture the downlink (incoming remote voice) of a normal cellular phone call via software APIs without root privileges or system signature (`android.permission.CAPTURE_AUDIO_OUTPUT`).
2. **Accessibility API Ban**: Google Play Store policy strictly prohibits the use of `AccessibilityService` for call recording or call audio interception.
3. **Modem Hardware Isolation**: On most modern Qualcomm/MediaTek SoC designs, cellular voice calls are routed directly between the cellular baseband modem and the audio DSP/codec, bypassing the Android application processor's audio framework.

### 2.2 Supported Engineering Architectures

To deliver genuine, honest, and production-capable calling without faking functionality or violating platform integrity, Omnichat supports three distinct implementations:

#### Architecture A: Cellular SIM Calling via Audio Routing & Acoustic Echo Cancellation (AEC)
* **How it works**:
  1. The Omnichat Android gateway initiates an authorized cellular call using `TelecomManager` / `Intent.ACTION_CALL`.
  2. The call audio is routed to the device speakerphone or a Bluetooth SCO audio link (`AudioManager.setSpeakerphoneOn(true)` or `BluetoothHeadset.startVoiceRecognition()`).
  3. The customer's voice emitted from the speaker is captured via `AudioRecord` (`AudioSource.VOICE_COMMUNICATION`), which automatically engages the hardware `AcousticEchoCanceler` (AEC) and `NoiseSuppressor` to prevent feedback.
  4. The captured speech audio is streamed to `/api/voice/session/turn`.
  5. The Central AI's generated response is played back via `AudioTrack` (`STREAM_VOICE_CALL`).
* **Hardware Requirements**: Android 10+ with functional hardware AEC.

#### Architecture B: Native WebRTC / VoIP High-Definition Audio Gateway
* **How it works**:
  * Instead of standard cellular PSTN, calls are established over high-definition data channels (VoIP/WebRTC) or connected to an IP-PBX.
  * Provides pristine two-way digital audio streaming with zero hardware echo, native barge-in, and sub-300ms round-trip latency.

#### Architecture C: Android SIP / GSM Gateway Bridge
* **How it works**:
  * The Android device runs a local SIP bridge (e.g. using PJSIP / Android SIP stack) that interfaces the local SIM card with a cloud telephony session.

---

## 3. Background Execution & Battery Optimization

Android aggressively kills background apps and puts network radios to sleep during **Doze Mode**. For the Android device to execute scheduled calls when the screen is locked and the computer is OFF, the following must be configured:

1. **Persistent Foreground Service**:
   * Must declare `foregroundServiceType="phoneCall|microphone"` in `AndroidManifest.xml`.
   * Displays an active persistent notification to the user ("Omnichat Voice Gateway Active").
2. **WakeLocks & Network Keep-Alive**:
   * Uses `PowerManager.PARTIAL_WAKE_LOCK` during call execution.
   * Leverages Android `WorkManager` for scheduled pre-wake timers.
3. **Battery Optimization Whitelisting**:
   * The companion app requests exemption from battery optimization via `Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`.
4. **Resilient Reconnection & Heartbeat**:
   * Sends heartbeat pings every 30 seconds to `POST /api/voice/devices/heartbeat`.
   * Automatically re-establishes HTTP long-poll or WebSocket connection when switching between Wi-Fi and 4G/5G.

---

## 4. Security & Tenant Isolation

1. **Zero Client Trust**: The Android device never specifies its `workspaceId` in requests. The server extracts the `workspaceId` exclusively from the cryptographically verified `X-Device-Token` header.
2. **Atomic Job Claiming**: The Android device queries `GET /api/voice/devices/jobs`. When a job is returned, an atomic database lock (`execution_lock`) is set. This prevents the Computer node or a second phone from ever dual-dialing the same scheduled call.
3. **Token Revocation**: Workspace owners can revoke any paired Android device instantly from the Omnichat Dashboard.

---

## 5. Android Companion Client Blueprint (Kotlin Reference)

```kotlin
// Android Service Declaration in AndroidManifest.xml
/*
<service
    android:name=".OmnichatGatewayService"
    android:foregroundServiceType="phoneCall|microphone"
    android:exported="false" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_PHONE_CALL" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.CALL_PHONE" />
<uses-permission android:name="android.permission.WAKE_LOCK" />
<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
*/

class OmnichatJobPoller(
    private val serverUrl: String,
    private val deviceToken: String,
    private val httpClient: OkHttpClient
) {
    suspend fun pollNextJob(): CallJob? {
        val request = Request.Builder()
            .url("$serverUrl/api/voice/devices/jobs")
            .header("X-Device-Token", deviceToken)
            .get()
            .build()

        httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return null
            val body = response.body?.string() ?: return null
            val json = JSONObject(body)
            val jobJson = json.optJSONObject("job") ?: return null
            return CallJob(
                id = jobJson.getString("id"),
                callId = jobJson.getString("callId"),
                phoneNumber = jobJson.getString("phoneNumber"),
                lockToken = jobJson.getString("lockToken")
            )
        }
    }
}
```
