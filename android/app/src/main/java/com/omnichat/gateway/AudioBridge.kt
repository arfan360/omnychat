package com.omnichat.gateway

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.util.Log

/**
 * High-performance hardware audio bridge for Omnichat cellular AI calls.
 *
 * Configures 16kHz 16-bit PCM capture and activates hardware Acoustic Echo
 * Cancellation (AEC), Noise Suppression (NS), and Automatic Gain Control (AGC)
 * if supported by the Android device's hardware DSP chip.
 *
 * Fully protected against device-specific DSP exceptions (e.g. Unisoc/MediaTek/Exynos).
 */
class AudioBridge {

    companion object {
        private const val TAG = "OmnichatAudioBridge"
        const val SAMPLE_RATE = 16000
        const val CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO
        const val AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT
    }

    private var audioRecord: AudioRecord? = null
    private var aec: AcousticEchoCanceler? = null
    private var ns: NoiseSuppressor? = null
    private var agc: AutomaticGainControl? = null
    @Volatile private var isRecording = false

    @SuppressLint("MissingPermission")
    fun startCapture(onAudioChunk: (ByteArray) -> Unit) {
        if (isRecording) return

        try {
            val minBufferSize = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                CHANNEL_CONFIG,
                AUDIO_FORMAT
            )
            val bufferSize = maxOf(minBufferSize, 2048)

            audioRecord = AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                SAMPLE_RATE,
                CHANNEL_CONFIG,
                AUDIO_FORMAT,
                bufferSize
            )

            if (audioRecord?.state != AudioRecord.STATE_INITIALIZED) {
                Log.w(TAG, "AudioRecord failed to initialize with VOICE_COMMUNICATION, trying MIC source...")
                audioRecord?.release()
                audioRecord = AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    SAMPLE_RATE,
                    CHANNEL_CONFIG,
                    AUDIO_FORMAT,
                    bufferSize
                )
            }

            val audioSessionId = audioRecord?.audioSessionId ?: 0

            // 1. Hardware Acoustic Echo Cancellation (AEC)
            try {
                if (AcousticEchoCanceler.isAvailable() && audioSessionId != 0) {
                    aec = AcousticEchoCanceler.create(audioSessionId)?.apply {
                        enabled = true
                        Log.i(TAG, "Hardware AEC enabled.")
                    }
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Hardware AEC not supported on this chipset: ${e.message}")
            }

            // 2. Hardware Noise Suppressor (NS)
            try {
                if (NoiseSuppressor.isAvailable() && audioSessionId != 0) {
                    ns = NoiseSuppressor.create(audioSessionId)?.apply {
                        enabled = true
                        Log.i(TAG, "Hardware NS enabled.")
                    }
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Hardware NS not supported on this chipset: ${e.message}")
            }

            // 3. Hardware Automatic Gain Control (AGC)
            try {
                if (AutomaticGainControl.isAvailable() && audioSessionId != 0) {
                    agc = AutomaticGainControl.create(audioSessionId)?.apply {
                        enabled = true
                        Log.i(TAG, "Hardware AGC enabled.")
                    }
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Hardware AGC not supported on this chipset: ${e.message}")
            }

            audioRecord?.startRecording()
            isRecording = true

            Thread {
                try {
                    val buffer = ByteArray(bufferSize)
                    while (isRecording && audioRecord != null) {
                        val read = audioRecord?.read(buffer, 0, buffer.size) ?: -1
                        if (read > 0) {
                            val chunk = buffer.copyOf(read)
                            onAudioChunk(chunk)
                        }
                    }
                } catch (e: Throwable) {
                    Log.e(TAG, "AudioRecord reading loop error: ${e.message}", e)
                } finally {
                    isRecording = false
                }
            }.apply {
                name = "OmnichatAudioCapture"
                isDaemon = true
                start()
            }

        } catch (e: Throwable) {
            Log.e(TAG, "Failed to initialize AudioRecord: ${e.message}", e)
            isRecording = false
        }
    }

    fun stopCapture() {
        isRecording = false
        try {
            audioRecord?.let {
                if (it.state == AudioRecord.STATE_INITIALIZED) {
                    try { it.stop() } catch (ignored: Throwable) {}
                }
                it.release()
            }
            audioRecord = null

            try { aec?.release() } catch (ignored: Throwable) {}
            aec = null

            try { ns?.release() } catch (ignored: Throwable) {}
            ns = null

            try { agc?.release() } catch (ignored: Throwable) {}
            agc = null

            Log.i(TAG, "Audio capture stopped and audio resources released.")
        } catch (e: Throwable) {
            Log.e(TAG, "Error stopping audio capture: ${e.message}", e)
        }
    }
}
