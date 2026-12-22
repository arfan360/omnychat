package com.omnichat.gateway

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SmsUiState(
    val isImporting: Boolean = false,
    val totalFound: Int = 0,
    val processedCount: Int = 0,
    val businessCount: Int = 0,
    val statusMessage: String = "প্রস্তুত",
    val error: String? = null,
    val isComplete: Boolean = false
)

class SmsAccountingViewModel : ViewModel() {

    private val _uiState = MutableStateFlow(SmsUiState())
    val uiState: StateFlow<SmsUiState> = _uiState.asStateFlow()

    fun startImport(context: Context, serverUrl: String, deviceToken: String) {
        if (_uiState.value.isImporting) return

        if (serverUrl.isBlank() || deviceToken.isBlank()) {
            _uiState.value = _uiState.value.copy(
                error = "সার্ভার URL বা ডিভাইস টোকেন পাওয়া যায়নি। অনুগ্রহ করে কানেকশন চেক করুন।"
            )
            return
        }

        _uiState.value = SmsUiState(
            isImporting = true,
            statusMessage = "SMS খোঁজা হচ্ছে..."
        )

        viewModelScope.launch {
            try {
                SmsReader.runImport(
                    context = context,
                    serverUrl = serverUrl,
                    deviceToken = deviceToken,
                    checkpointTimestamp = 0
                ) { progress ->
                    if (progress.error != null) {
                        _uiState.value = _uiState.value.copy(
                            isImporting = false,
                            error = progress.error,
                            statusMessage = "ত্রুটি: ${progress.error}"
                        )
                    } else if (progress.isFinished) {
                        _uiState.value = _uiState.value.copy(
                            isImporting = false,
                            isComplete = true,
                            totalFound = progress.totalFound,
                            processedCount = progress.processed,
                            businessCount = progress.businessFound,
                            statusMessage = "আমদানি সম্পন্ন! (${progress.businessFound} টি ব্যবসায়িক SMS)"
                        )
                    } else {
                        _uiState.value = _uiState.value.copy(
                            totalFound = progress.totalFound,
                            processedCount = progress.processed,
                            businessCount = progress.businessFound,
                            statusMessage = "${progress.processed}/${progress.totalFound} টি SMS যাচাই করা হয়েছে..."
                        )
                    }
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    isImporting = false,
                    error = e.message,
                    statusMessage = "আমদানি ব্যর্থ: ${e.message}"
                )
            }
        }
    }

    fun resetState() {
        _uiState.value = SmsUiState()
    }
}
