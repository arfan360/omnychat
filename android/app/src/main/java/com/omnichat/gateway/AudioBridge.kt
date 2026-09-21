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
    private var isRecording = false

    @SuppressLint("MissingPermission")
    fun startCapture(onAudioChunk: (ByteArray) -> Unit) {
        val minBufferSize = AudioRecord.getMinBufferSize(
            SAMPLE_RATE,
            CHANNEL_CONFIG,
            AUDIO_FORMAT
        )
        val bufferSize = maxOf(minBufferSize, 2048)

        try {
            audioRecord = AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                SAMPLE_RATE,
                CHANNEL_CONFIG,
                AUDIO_FORMAT,
                bufferSize
            )

            val audioSessionId = audioRecord?.audioSessionId ?: 0

            // 1. Hardware Acoustic Echo Cancellation (AEC)
            if (AcousticEchoCanceler.isAvailable()) {
                aec = AcousticEchoCanceler.create(audioSessionId)?.apply {
                    enabled = true
                    Log.i(TAG, "Hardware Acoustic Echo Canceler (AEC) enabled successfully.")
                }
            } else {
                Log.w(TAG, "Hardware AEC not supported on this device; using software suppression fallback.")
            }

            // 2. Hardware Noise Suppressor (NS)
            if (NoiseSuppressor.isAvailable()) {
                ns = NoiseSuppressor.create(audioSessionId)?.apply {
                    enabled = true
                    Log.i(TAG, "Hardware Noise Suppressor (NS) enabled successfully.")
                }
            }

            // 3. Hardware Automatic Gain Control (AGC)
            if (AutomaticGainControl.isAvailable()) {
                agc = AutomaticGainControl.create(audioSessionId)?.apply {
                    enabled = true
                    Log.i(TAG, "Hardware Automatic Gain Control (AGC) enabled successfully.")
                }
            }

            audioRecord?.startRecording()
            isRecording = true

            Thread {
                val buffer = ByteArray(bufferSize)
                while (isRecording && audioRecord != null) {
                    val read = audioRecord?.read(buffer, 0, buffer.size) ?: -1
                    if (read > 0) {
                        val chunk = buffer.copyOf(read)
                        onAudioChunk(chunk)
                    }
                }
            }.start()

        } catch (e: Exception) {
            Log.e(TAG, "Failed to initialize AudioRecord capture: ${e.message}", e)
        }
    }

    fun stopCapture() {
        isRecording = false
        try {
            audioRecord?.stop()
            audioRecord?.release()
            audioRecord = null

            aec?.release()
            aec = null

            ns?.release()
            ns = null

            agc?.release()
            agc = null
            Log.i(TAG, "Audio capture stopped and audio resources released.")
        } catch (e: Exception) {
            Log.e(TAG, "Error stopping audio capture: ${e.message}", e)
        }
    }
}
