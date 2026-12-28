package com.omnichat.gateway

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import org.json.JSONObject

/**
 * JavascriptInterface exposed to the Omnichat Web/PWA UI as `window.OmnichatNative`.
 * Lets the web UI invoke native Android capabilities (SIM gateway service, Wake-Lock,
 * emergency Kill Switch, haptic feedback, and safe external browser links) without
 * rebuilding the APK for web UI changes.
 */
class OmnichatNativeBridge(
    private val context: Context,
    private val onStartGateway: (String, String) -> Unit,
    private val onStopGateway: () -> Unit,
    private val onKillSwitch: () -> Unit
) {
    @JavascriptInterface
    fun getAppInfo(): String {
        val prefs = context.getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE)
        val hasToken = !prefs.getString("device_token", "").isNullOrBlank()
        val obj = JSONObject()
        obj.put("platform", "android_hybrid")
        obj.put("version", "2.0.0")
        obj.put("gatewayRunning", OmnichatService.isRunning)
        obj.put("deviceTokenConfigured", hasToken)
        return obj.toString()
    }

    @JavascriptInterface
    fun startGateway(serverUrl: String, deviceToken: String) {
        onStartGateway(serverUrl, deviceToken)
    }

    @JavascriptInterface
    fun stopGateway() {
        onStopGateway()
    }

    @JavascriptInterface
    fun triggerKillSwitch() {
        vibrate(180)
        onKillSwitch()
    }

    @JavascriptInterface
    fun vibrate(durationMs: Long) {
        val ms = durationMs.coerceIn(20L, 600L)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                vm?.defaultVibrator?.vibrate(
                    VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)
                )
            } else {
                @Suppress("DEPRECATION")
                val v = context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v?.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
                } else {
                    @Suppress("DEPRECATION")
                    v?.vibrate(ms)
                }
            }
        } catch (ignored: Throwable) {}
    }

    @JavascriptInterface
    fun openExternal(url: String) {
        try {
            val uri = Uri.parse(url.trim())
            val scheme = uri.scheme?.lowercase() ?: return
            if (scheme != "https" && scheme != "http") return
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (ignored: Throwable) {}
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun OmnichatHybridScreen(
    serverUrl: String,
    onOpenGatewaySettings: () -> Unit,
    onStartGateway: (String, String) -> Unit,
    onStopGateway: () -> Unit,
    onKillSwitch: () -> Unit
) {
    val context = LocalContext.current
    val cleanBaseUrl = remember(serverUrl) {
        val trimmed = serverUrl.trim().trimEnd('/')
        when {
            trimmed.isBlank() -> ""
            trimmed.startsWith("http://") || trimmed.startsWith("https://") -> trimmed
            else -> "https://$trimmed"
        }
    }
    val trustedHost = remember(cleanBaseUrl) {
        try {
            Uri.parse(cleanBaseUrl).host?.lowercase() ?: ""
        } catch (_: Throwable) {
            ""
        }
    }

    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var progress by remember { mutableIntStateOf(0) }
    var loadError by remember { mutableStateOf<String?>(null) }

    BackHandler(enabled = true) {
        val wv = webViewRef
        if (wv != null && wv.canGoBack()) {
            wv.goBack()
        } else {
            onOpenGatewaySettings()
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            webViewRef?.destroy()
            webViewRef = null
        }
    }

    if (cleanBaseUrl.isBlank()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xFF09090B))
                .padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(
                text = "প্রথমে Omnichat Server URL দিন",
                color = Color.White,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "SIM গেটওয়ে ট্যাবে গিয়ে আপনার ডোমেইন (যেমন https://omnychat-3m35.vercel.app) অথবা লোকাল Wi-Fi IP সেভ করুন।",
                color = Color(0xFF94A3B8),
                fontSize = 13.sp,
                modifier = Modifier.padding(top = 8.dp, bottom = 18.dp)
            )
            Button(
                onClick = onOpenGatewaySettings,
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF059669)),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("SIM গেটওয়ে ও সেটআপ খুলুন", color = Color.White, fontWeight = FontWeight.SemiBold)
            }
        }
        return
    }

    Column(modifier = Modifier.fillMaxSize().background(Color(0xFF09090B))) {
        // Slim native action bar (reload + quick gateway + hardware STOP)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A))
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = if (OmnichatService.isRunning) "● SIM Gateway অনলাইন" else "○ SIM Gateway অফলাইন",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (OmnichatService.isRunning) Color(0xFF34D399) else Color(0xFF94A3B8)
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedButton(
                    onClick = {
                        loadError = null
                        webViewRef?.reload()
                    },
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.height(30.dp),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp, vertical = 0.dp)
                ) {
                    Text("↻ রিফ্রেশ", fontSize = 10.sp, color = Color(0xFFE2E8F0))
                }
                Button(
                    onClick = onKillSwitch,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626)),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.height(30.dp),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp, vertical = 0.dp)
                ) {
                    Text("■ STOP", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Color.White)
                }
            }
        }

        if (progress in 1..99) {
            LinearProgressIndicator(
                progress = { progress / 100f },
                modifier = Modifier.fillMaxWidth().height(2.dp),
                color = Color(0xFF10B981),
                trackColor = Color(0xFF1E293B)
            )
        }

        if (loadError != null) {
            Box(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "ওয়েব অ্যাপ লোড হয়নি",
                        color = Color(0xFFF87171),
                        fontWeight = FontWeight.Bold,
                        fontSize = 16.sp
                    )
                    Text(
                        text = loadError ?: "",
                        color = Color(0xFF94A3B8),
                        fontSize = 12.sp,
                        modifier = Modifier.padding(vertical = 8.dp)
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                loadError = null
                                webViewRef?.loadUrl("$cleanBaseUrl/assistant")
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF059669))
                        ) {
                            Text("আবার চেষ্টা", color = Color.White)
                        }
                        OutlinedButton(onClick = onOpenGatewaySettings) {
                            Text("URL বদলান", color = Color.White)
                        }
                    }
                }
            }
        } else {
            AndroidView(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                factory = { ctx ->
                    WebView(ctx).apply {
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.databaseEnabled = true
                        settings.mediaPlaybackRequiresUserGesture = false
                        settings.cacheMode = WebSettings.LOAD_DEFAULT
                        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                        settings.userAgentString = "${settings.userAgentString} OmnichatHybridAndroid/2.0"

                        addJavascriptInterface(
                            OmnichatNativeBridge(
                                context = ctx.applicationContext,
                                onStartGateway = onStartGateway,
                                onStopGateway = onStopGateway,
                                onKillSwitch = onKillSwitch
                            ),
                            "OmnichatNative"
                        )

                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(
                                view: WebView?,
                                request: WebResourceRequest?
                            ): Boolean {
                                val targetUri = request?.url ?: return false
                                val host = targetUri.host?.lowercase() ?: ""
                                if (trustedHost.isNotBlank() && host == trustedHost) {
                                    return false // Stay inside hybrid app
                                }
                                return try {
                                    context.startActivity(Intent(Intent.ACTION_VIEW, targetUri))
                                    true
                                } catch (_: Throwable) {
                                    false
                                }
                            }

                            override fun onReceivedError(
                                view: WebView?,
                                request: WebResourceRequest?,
                                error: android.webkit.WebResourceError?
                            ) {
                                if (request?.isForMainFrame == true) {
                                    loadError = "${error?.description ?: "Network error"} ($cleanBaseUrl)"
                                }
                            }
                        }

                        webChromeClient = object : WebChromeClient() {
                            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                                progress = newProgress
                            }

                            override fun onPermissionRequest(request: PermissionRequest?) {
                                if (request == null) return
                                val originHost = request.origin?.host?.lowercase() ?: ""
                                if (trustedHost.isNotBlank() && originHost == trustedHost) {
                                    val audioOnly = request.resources.filter {
                                        it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
                                    }.toTypedArray()
                                    if (audioOnly.isNotEmpty()) {
                                        request.grant(audioOnly)
                                        return
                                    }
                                }
                                request.deny()
                            }
                        }

                        webViewRef = this
                        loadUrl("$cleanBaseUrl/assistant")
                    }
                }
            )
        }
    }
}
