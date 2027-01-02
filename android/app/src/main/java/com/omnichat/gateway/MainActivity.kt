package com.omnichat.gateway

import android.Manifest
import android.annotation.SuppressLint
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class MainActivity : ComponentActivity() {

    private val requiredPermissions = buildList {
        add(Manifest.permission.RECORD_AUDIO)
        if (!BuildConfig.IS_LITE) {
            add(Manifest.permission.CALL_PHONE)
            add(Manifest.permission.READ_PHONE_STATE)
            add(Manifest.permission.READ_CALL_LOG)
            add(Manifest.permission.READ_SMS)
            add(Manifest.permission.RECEIVE_SMS)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                add(Manifest.permission.READ_PHONE_NUMBERS)
                add(Manifest.permission.ANSWER_PHONE_CALLS)
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            add(Manifest.permission.POST_NOTIFICATIONS)
        }
    }.toTypedArray()

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { permissions ->
        val allGranted = permissions.values.all { it }
        if (allGranted) {
            if (!BuildConfig.IS_LITE) {
                requestBatteryOptimizationIgnore()
                if (!isDefaultDialer()) {
                    requestDefaultDialerRole()
                }
            }
        } else {
            Toast.makeText(
                this,
                if (BuildConfig.IS_LITE) {
                    "⚠️ অডিও ও নোটিফিকেশনের জন্য পারমিশন Allow করুন।"
                } else {
                    "⚠️ কলিং ও অডিওর জন্য পারমিশন প্রয়োজন। অনুগ্রহ করে সব পারমিশন Allow করুন।"
                },
                Toast.LENGTH_LONG
            ).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        checkAndRequestPermissions()

        setContent {
            MaterialTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = Color(0xFF0F172A)
                ) {
                    val prefs = remember { getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE) }
                    val savedUrl = remember { prefs.getString("server_url", "") ?: "" }
                    var activeTab by remember { mutableStateOf(if (savedUrl.isNotBlank()) "app" else "gateway") }
                    var currentServerUrl by remember { mutableStateOf(savedUrl) }

                    Column(modifier = Modifier.fillMaxSize()) {
                        // Top Hybrid App Tab Switcher (Full Web UI vs Native SIM Gateway)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(Color(0xFF020617))
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Surface(
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable {
                                        currentServerUrl = prefs.getString("server_url", "") ?: ""
                                        activeTab = "app"
                                    },
                                shape = RoundedCornerShape(10.dp),
                                color = if (activeTab == "app") Color(0xFF059669) else Color(0xFF1E293B)
                            ) {
                                Box(
                                    modifier = Modifier.padding(vertical = 8.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = "Omnichat অ্যাপ",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color.White
                                    )
                                }
                            }
                            Surface(
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable { activeTab = "gateway" },
                                shape = RoundedCornerShape(10.dp),
                                color = if (activeTab == "gateway") Color(0xFF2563EB) else Color(0xFF1E293B)
                            ) {
                                Box(
                                    modifier = Modifier.padding(vertical = 8.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = "SIM গেটওয়ে ও সেটআপ",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color.White
                                    )
                                }
                            }
                        }

                        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                            if (activeTab == "app") {
                                OmnichatHybridScreen(
                                    serverUrl = currentServerUrl,
                                    onOpenGatewaySettings = { activeTab = "gateway" },
                                    onStartGateway = { url, token -> runOnUiThread { startGatewayService(url, token) } },
                                    onStopGateway = { runOnUiThread { stopGatewayService() } },
                                    onKillSwitch = {
                                        runOnUiThread {
                                            stopGatewayService()
                                            Toast.makeText(
                                                this@MainActivity,
                                                "🛑 Kill Switch সক্রিয়: গেটওয়ে বন্ধ করা হয়েছে!",
                                                Toast.LENGTH_SHORT
                                            ).show()
                                        }
                                    }
                                )
                            } else {
                                GatewayScreen(
                                    onStartService = { url, token ->
                                        currentServerUrl = url.sanitizeUrl()
                                        startGatewayService(url, token)
                                    },
                                    onStopService = { stopGatewayService() },
                                    onSetDefaultDialer = { requestDefaultDialerRole() },
                                    checkIsDefaultDialer = { isDefaultDialer() }
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    fun requestDefaultDialerRole() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val roleManager = getSystemService(Context.ROLE_SERVICE) as? android.app.role.RoleManager
            if (roleManager != null && roleManager.isRoleAvailable(android.app.role.RoleManager.ROLE_DIALER)) {
                if (!roleManager.isRoleHeld(android.app.role.RoleManager.ROLE_DIALER)) {
                    val intent = roleManager.createRequestRoleIntent(android.app.role.RoleManager.ROLE_DIALER)
                    startActivity(intent)
                    return
                }
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val telecomManager = getSystemService(Context.TELECOM_SERVICE) as? android.telecom.TelecomManager
                if (telecomManager?.defaultDialerPackage != packageName) {
                    val intent = Intent(android.telecom.TelecomManager.ACTION_CHANGE_DEFAULT_DIALER).apply {
                        putExtra(android.telecom.TelecomManager.EXTRA_CHANGE_DEFAULT_DIALER_PACKAGE_NAME, packageName)
                    }
                    startActivity(intent)
                } else {
                    Toast.makeText(this, "✅ Omnichat ইতিমধ্যে ডিফল্ট কলিং অ্যাপ হিসেবে সক্রিয় রয়েছে!", Toast.LENGTH_SHORT).show()
                }
            } catch (e: Exception) {
                Toast.makeText(this, "ডিফল্ট ডায়ালার সেট করতে ফোনের সেটিংসে যান: ${e.message}", Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun isDefaultDialer(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val telecomManager = getSystemService(Context.TELECOM_SERVICE) as? android.telecom.TelecomManager
            return telecomManager?.defaultDialerPackage == packageName
        }
        return false
    }

    private fun checkAndRequestPermissions() {
        val missing = requiredPermissions.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            permissionLauncher.launch(missing.toTypedArray())
        } else if (!BuildConfig.IS_LITE) {
            requestBatteryOptimizationIgnore()
        }
    }

    @SuppressLint("BatteryLife")
    private fun requestBatteryOptimizationIgnore() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                    startActivity(
                        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                            data = Uri.parse("package:$packageName")
                        }
                    )
                }
            } catch (ignored: Throwable) {}
        }
    }

    private fun startGatewayService(serverUrl: String, deviceToken: String) {
        val cleanUrl = serverUrl.sanitizeUrl()
        if (cleanUrl.isBlank()) {
            Toast.makeText(this, "❌ Server URL দিতে হবে!", Toast.LENGTH_SHORT).show()
            return
        }
        if (deviceToken.isBlank()) {
            Toast.makeText(this, "❌ Device Token দিতে হবে!", Toast.LENGTH_SHORT).show()
            return
        }

        val simSlot = SimHelper.getSelectedSimSlot(this)
        val simSubId = SimHelper.getSelectedSimSubId(this)

        // Save credentials
        getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE).edit()
            .putString("server_url", cleanUrl)
            .putString("device_token", deviceToken.trim())
            .apply()

        val intent = Intent(this, OmnichatService::class.java).apply {
            action = OmnichatService.ACTION_START
            putExtra("server_url", cleanUrl)
            putExtra("device_token", deviceToken.trim())
            putExtra(SimHelper.PREF_SIM_SLOT, simSlot)
            putExtra(SimHelper.PREF_SIM_SUB_ID, simSubId)
        }

        if (!isDefaultDialer()) {
            requestDefaultDialerRole()
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent)
            } else {
                startService(intent)
            }
            val simLabel = SimHelper.getSelectedSimDisplayLabel(this)
            Toast.makeText(this, "✅ Omnichat Gateway চালু হচ্ছে... ($simLabel)", Toast.LENGTH_SHORT).show()
        } catch (e: Throwable) {
            Toast.makeText(this, "সার্ভিস চালু ব্যর্থ: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun stopGatewayService() {
        try {
            stopService(Intent(this, OmnichatService::class.java).apply {
                action = OmnichatService.ACTION_STOP
            })
            Toast.makeText(this, "🛑 সার্ভিস বন্ধ করা হয়েছে।", Toast.LENGTH_SHORT).show()
        } catch (ignored: Throwable) {}
    }

    private fun String.sanitizeUrl(): String {
        var url = this.trim().trimEnd('/')
        if (url.isNotBlank() && !url.startsWith("http://") && !url.startsWith("https://")) {
            url = "http://$url"
        }
        return url
    }
}

// ====================================================================================
// Jetpack Compose UI
// ====================================================================================

@Composable
fun GatewayScreen(
    onStartService: (String, String) -> Unit,
    onStopService: () -> Unit,
    onSetDefaultDialer: () -> Unit,
    checkIsDefaultDialer: () -> Boolean
) {
    val context = LocalContext.current
    val prefs = context.getSharedPreferences("omnichat_prefs", Context.MODE_PRIVATE)

    var serverUrl by remember {
        mutableStateOf(prefs.getString("server_url", "") ?: "")
    }
    var deviceToken by remember {
        mutableStateOf(prefs.getString("device_token", "") ?: "")
    }
    var selectedSimSlot by remember {
        mutableStateOf(SimHelper.getSelectedSimSlot(context))
    }
    var selectedSimSubId by remember {
        mutableStateOf(SimHelper.getSelectedSimSubId(context))
    }
    var availableSims by remember {
        mutableStateOf(SimHelper.getAvailableSims(context))
    }
    var validationError by remember { mutableStateOf<String?>(null) }
    var isServiceRunning by remember { mutableStateOf(OmnichatService.isRunning) }
    var statusText by remember { mutableStateOf(OmnichatService.lastLogMessage) }
    var connectionTestResult by remember { mutableStateOf<String?>(null) }
    var isTestingConnection by remember { mutableStateOf(false) }
    var isDefaultDialerActive by remember { mutableStateOf(checkIsDefaultDialer()) }
    var useSpeakerphone by remember {
        mutableStateOf(prefs.getBoolean("use_speakerphone", true))
    }
    var logItems by remember {
        mutableStateOf(OmnichatService.logList.toList())
    }
    var isImportingSms by remember { mutableStateOf(false) }
    var smsImportProgress by remember { mutableStateOf<SmsReader.ImportProgress?>(null) }
    var autoEmail by remember { mutableStateOf("") }
    var autoPassword by remember { mutableStateOf("") }
    var autoPairingBusy by remember { mutableStateOf(false) }
    var autoPairingStatus by remember { mutableStateOf<String?>(null) }

    val coroutineScope = rememberCoroutineScope()

    // Status sync loop
    LaunchedEffect(Unit) {
        availableSims = SimHelper.getAvailableSims(context)
        while (true) {
            isServiceRunning = OmnichatService.isRunning
            statusText = OmnichatService.lastLogMessage
            isDefaultDialerActive = checkIsDefaultDialer()
            logItems = OmnichatService.logList.toList()
            delay(1000)
        }
    }

    fun getClipboardText(): String {
        return try {
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.primaryClip?.getItemAt(0)?.text?.toString()?.trim() ?: ""
        } catch (e: Exception) { "" }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(18.dp)
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Spacer(modifier = Modifier.height(16.dp))

        // Header
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center
        ) {
            Box(
                modifier = Modifier
                    .size(46.dp)
                    .background(Color(0xFF2563EB), RoundedCornerShape(14.dp)),
                contentAlignment = Alignment.Center
            ) {
                Text(text = "📞", fontSize = 24.sp)
            }
            Spacer(modifier = Modifier.width(12.dp))
            Column {
                Text(
                    text = "Omnichat Gateway",
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
                Text(
                    text = "Universal Android 24/7 AI Calling Node (SIM)",
                    fontSize = 12.sp,
                    color = Color(0xFF94A3B8)
                )
            }
        }

        Spacer(modifier = Modifier.height(18.dp))

        // Status Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFF1E293B))
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column {
                    Text(
                        text = "GATEWAY STATUS",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFF64748B)
                    )
                    Text(
                        text = if (isServiceRunning) "🟢 ACTIVE & ONLINE" else "🔴 STOPPED (অফলাইন)",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (isServiceRunning) Color(0xFF10B981) else Color(0xFFEF4444)
                    )
                }
                Box(
                    modifier = Modifier
                        .size(16.dp)
                        .background(
                            if (isServiceRunning) Color(0xFF10B981) else Color(0xFFEF4444),
                            CircleShape
                        )
                )
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        // Default Calling App (InCallService) Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFF1E293B))
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = "স্বয়ংক্রিয় রিসিভ ও ব্যাকগ্রাউন্ড কলিং (Default Phone App)",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = if (isDefaultDialerActive)
                        "🟢 সক্রিয়: ইনকামিং কল স্বয়ংক্রিয় রিসিভ হবে এবং রিসিভ হওয়ার পরই এআই কথা বলবে।"
                    else
                        "⚪ সাধারণ মোড: ইনকামিং কল সরাসরি অটো-রিসিভ করতে নিচে ট্যাপ করে ডিফল্ট ডায়ালার অন করুন।",
                    fontSize = 11.sp,
                    color = if (isDefaultDialerActive) Color(0xFF34D399) else Color(0xFF94A3B8),
                    lineHeight = 16.sp
                )
                Spacer(modifier = Modifier.height(10.dp))
                OutlinedButton(
                    onClick = onSetDefaultDialer,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, if (isDefaultDialerActive) Color(0xFF10B981) else Color(0xFF3B82F6))
                ) {
                    Text(
                        text = if (isDefaultDialerActive) "✅ ইতিমধ্যে ডিফল্ট কলিং অ্যাপ হিসেবে সেট রয়েছে" else "📱 ডিফল্ট কলিং অ্যাপ সেট করুন (Set Default Dialer)",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (isDefaultDialerActive) Color(0xFF10B981) else Color(0xFF60A5FA)
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // One-Click Auto-Connect Card (Zero-Token Login Pairing)
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFF064E3B)),
            border = BorderStroke(1.dp, Color(0xFF10B981))
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "⚡ ১-ক্লিক অটো-কানেক্ট (কোনো টোকেন লাগবে না)",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
                Text(
                    text = "আপনার Server URL ও ইমেইল-পাসওয়ার্ড দিয়ে লগইন করলেই Device Token অটোমেটিক তৈরি ও সেভ হয়ে যাবে!",
                    fontSize = 11.sp,
                    color = Color(0xFFA7F3D0),
                    lineHeight = 16.sp
                )
                OutlinedTextField(
                    value = autoEmail,
                    onValueChange = { autoEmail = it },
                    placeholder = { Text("ইমেইল (যেমন: admin@gmail.com)", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = autoPassword,
                    onValueChange = { autoPassword = it },
                    placeholder = { Text("পাসওয়ার্ড", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                    visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                if (autoPairingStatus != null) {
                    Text(
                        text = autoPairingStatus!!,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (autoPairingStatus!!.startsWith("✅")) Color(0xFF6EE7B7) else Color(0xFFFCA5A5)
                    )
                }
                Button(
                    onClick = {
                        val cleanUrl = serverUrl.trim().trimEnd('/').let {
                            if (it.isNotBlank() && !it.startsWith("http")) "https://$it" else it
                        }
                        if (cleanUrl.isBlank() || autoEmail.isBlank() || autoPassword.isBlank()) {
                            autoPairingStatus = "❌ Server URL, ইমেইল এবং পাসওয়ার্ড দিন।"
                            return@Button
                        }
                        autoPairingBusy = true
                        autoPairingStatus = null
                        coroutineScope.launch {
                            try {
                                val outcome = withContext(Dispatchers.IO) {
                                    val client = OkHttpClient.Builder()
                                        .connectTimeout(10, TimeUnit.SECONDS)
                                        .readTimeout(15, TimeUnit.SECONDS)
                                        .build()
                                    val jsonType = "application/json; charset=utf-8".toMediaType()
                                    val loginBody = JSONObject().apply {
                                        put("email", autoEmail.trim())
                                        put("password", autoPassword)
                                        put("clientType", "mobile")
                                        put("deviceLabel", Build.MODEL ?: "Android Phone")
                                    }.toString().toRequestBody(jsonType)

                                    val loginReq = Request.Builder()
                                        .url("$cleanUrl/api/auth/login")
                                        .header("x-client-type", "mobile")
                                        .post(loginBody)
                                        .build()
                                    val loginResp = client.newCall(loginReq).execute()
                                    val loginText = loginResp.body?.string() ?: "{}"
                                    if (!loginResp.isSuccessful) {
                                        loginResp.close()
                                        return@withContext Pair<Boolean, String>(false, "❌ লগইন ব্যর্থ (${loginResp.code})")
                                    }
                                    loginResp.close()
                                    val accessToken = JSONObject(loginText).optString("accessToken", "")
                                    if (accessToken.isBlank()) {
                                        return@withContext Pair(false, "❌ অ্যাক্সেস টোকেন পাওয়া যায়নি।")
                                    }

                                    val pairBody = JSONObject().apply {
                                        put("deviceName", Build.MODEL ?: "Android Phone")
                                    }.toString().toRequestBody(jsonType)
                                    val pairReq = Request.Builder()
                                        .url("$cleanUrl/api/pairing/mobile-auto")
                                        .header("Authorization", "Bearer $accessToken")
                                        .post(pairBody)
                                        .build()
                                    val pairResp = client.newCall(pairReq).execute()
                                    val pairText = pairResp.body?.string() ?: "{}"
                                    if (!pairResp.isSuccessful) {
                                        pairResp.close()
                                        return@withContext Pair(false, "❌ অটো-পেয়ারিং ব্যর্থ (${pairResp.code})")
                                    }
                                    pairResp.close()
                                    val newDeviceToken = JSONObject(pairText).optJSONObject("device")?.optString("deviceToken", "") ?: ""
                                    if (newDeviceToken.isBlank()) {
                                        return@withContext Pair(false, "❌ ডিভাইস টোকেন তৈরি হয়নি।")
                                    }
                                    Pair(true, newDeviceToken)
                                }
                                if (outcome.first) {
                                    serverUrl = cleanUrl
                                    deviceToken = outcome.second
                                    autoPairingStatus = "✅ অটো-পেয়ারিং সফল! গেটওয়ে চালু হচ্ছে..."
                                    onStartService(cleanUrl, outcome.second)
                                } else {
                                    autoPairingStatus = outcome.second
                                }
                            } catch (e: Exception) {
                                autoPairingStatus = "❌ সংযোগ ত্রুটি: ${e.message}"
                            } finally {
                                autoPairingBusy = false
                            }
                        }
                    },
                    enabled = !autoPairingBusy,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF10B981))
                ) {
                    Text(
                        text = if (autoPairingBusy) "কানেক্ট হচ্ছে..." else "⚡ লগইন ও অটো-কানেক্ট করুন",
                        color = Color(0xFF022C22),
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(14.dp))

        // Configuration Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFF1E293B))
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = "সার্ভার ও ডিভাইস কনফিগারেশন",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "ড্যাশবোর্ডের Voice পেজ (+ Pair Android Phone) থেকে URL ও Token কপি করে দিন:",
                    fontSize = 12.sp,
                    color = Color(0xFF94A3B8)
                )
                Spacer(modifier = Modifier.height(14.dp))

                // Server URL Input
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = "১. Omnichat Server URL",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFFE2E8F0)
                    )
                    Spacer(modifier = Modifier.weight(1f))
                    OutlinedButton(
                        onClick = {
                            val clip = getClipboardText()
                            if (clip.isNotBlank()) {
                                serverUrl = clip
                                connectionTestResult = null
                                validationError = null
                            } else {
                                Toast.makeText(context, "ক্লিপবোর্ডে কোনো লেখা নেই", Toast.LENGTH_SHORT).show()
                            }
                        },
                        shape = RoundedCornerShape(8.dp),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                    ) {
                        Text("📋 Paste", fontSize = 11.sp, color = Color(0xFF38BDF8))
                    }
                }

                Spacer(modifier = Modifier.height(4.dp))

                OutlinedTextField(
                    value = serverUrl,
                    onValueChange = {
                        serverUrl = it
                        connectionTestResult = null
                        validationError = null
                    },
                    placeholder = { Text("http://192.168.1.xxx:3000 বা আপনার ডোমেইন", color = Color(0xFF64748B), fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                // Warning if localhost is entered
                if (serverUrl.contains("localhost") || serverUrl.contains("127.0.0.1")) {
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "⚠️ ফোনে 'localhost' কাজ করে না! ড্যাশবোর্ডে দেখানো পিসির Wi-Fi IP (যেমন: http://192.168.1.102:3000) দিন।",
                        fontSize = 11.sp,
                        color = Color(0xFFFBBF24)
                    )
                }

                Spacer(modifier = Modifier.height(14.dp))

                // Device Token Input
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = "২. Device Token",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFFE2E8F0)
                    )
                    Spacer(modifier = Modifier.weight(1f))
                    OutlinedButton(
                        onClick = {
                            val clip = getClipboardText()
                            if (clip.isNotBlank()) {
                                deviceToken = clip
                                validationError = null
                            } else {
                                Toast.makeText(context, "ক্লিপবোর্ডে কোনো লেখা নেই", Toast.LENGTH_SHORT).show()
                            }
                        },
                        shape = RoundedCornerShape(8.dp),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                    ) {
                        Text("📋 Paste", fontSize = 11.sp, color = Color(0xFF38BDF8))
                    }
                }

                Spacer(modifier = Modifier.height(4.dp))

                OutlinedTextField(
                    value = deviceToken,
                    onValueChange = {
                        deviceToken = it
                        validationError = null
                    },
                    placeholder = { Text("dev_xxxxxxxxxxxxxxxx...", color = Color(0xFF64748B), fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                // Validation error banner
                if (validationError != null) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = validationError!!,
                        color = Color(0xFFF87171),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }

                Spacer(modifier = Modifier.height(14.dp))

                // 3. Outgoing SIM Selection
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "৩. আউটগোয়িং কল সিম নির্বাচন (Select SIM)",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFFE2E8F0)
                    )
                    Spacer(modifier = Modifier.weight(1f))
                    OutlinedButton(
                        onClick = {
                            availableSims = SimHelper.getAvailableSims(context)
                            Toast.makeText(context, "সিম তালিকা রিফ্রেশ হয়েছে (${availableSims.size} টি সিম)", Toast.LENGTH_SHORT).show()
                        },
                        shape = RoundedCornerShape(8.dp),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                    ) {
                        Text("🔄 রিফ্রেশ", fontSize = 11.sp, color = Color(0xFF38BDF8))
                    }
                }

                Spacer(modifier = Modifier.height(6.dp))

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF0F172A), RoundedCornerShape(10.dp))
                        .padding(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    availableSims.forEach { sim ->
                        val isSelected = selectedSimSlot == sim.slotIndex
                        Surface(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    selectedSimSlot = sim.slotIndex
                                    selectedSimSubId = sim.subscriptionId
                                    SimHelper.saveSelectedSim(context, sim.slotIndex, sim.subscriptionId, sim.carrierName)
                                    Toast.makeText(context, "সিম ${sim.slotIndex + 1} (${sim.carrierName}) নির্বাচন করা হয়েছে", Toast.LENGTH_SHORT).show()
                                },
                            shape = RoundedCornerShape(8.dp),
                            color = if (isSelected) Color(0xFF1E3A8A) else Color(0xFF1E293B),
                            border = BorderStroke(
                                1.dp,
                                if (isSelected) Color(0xFF3B82F6) else Color(0xFF334155)
                            )
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = if (isSelected) "🔘" else "⚪",
                                    fontSize = 14.sp
                                )
                                Spacer(modifier = Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            text = "সিম ${sim.slotIndex + 1}: ${sim.carrierName}",
                                            fontSize = 13.sp,
                                            fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                            color = if (isSelected) Color.White else Color(0xFFCBD5E1)
                                        )
                                        if (isSelected) {
                                            Spacer(modifier = Modifier.width(6.dp))
                                            Box(
                                                modifier = Modifier
                                                    .background(Color(0xFF10B981), RoundedCornerShape(4.dp))
                                                    .padding(horizontal = 6.dp, vertical = 1.dp)
                                            ) {
                                                Text("নির্বাচিত (Active)", fontSize = 9.sp, color = Color.Black, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                    }
                                    if (!sim.number.isNullOrBlank()) {
                                        Text(
                                            text = "নম্বর: ${sim.number}",
                                            fontSize = 11.sp,
                                            color = Color(0xFF94A3B8)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // Auto / System Default SIM Option
                    val isAutoSelected = selectedSimSlot == -1
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                selectedSimSlot = -1
                                selectedSimSubId = -1
                                SimHelper.saveSelectedSim(context, -1, -1, "Auto")
                                Toast.makeText(context, "স্বয়ংক্রিয় / সিস্টেম ডিফল্ট সিম সেট করা হয়েছে", Toast.LENGTH_SHORT).show()
                            },
                        shape = RoundedCornerShape(8.dp),
                        color = if (isAutoSelected) Color(0xFF1E3A8A) else Color(0xFF1E293B),
                        border = BorderStroke(
                            1.dp,
                            if (isAutoSelected) Color(0xFF3B82F6) else Color(0xFF334155)
                        )
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = if (isAutoSelected) "🔘" else "⚪",
                                fontSize = 14.sp
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Column {
                                Text(
                                    text = "🔄 স্বয়ংক্রিয় / সিস্টেম ডিফল্ট সিম (Auto)",
                                    fontSize = 13.sp,
                                    fontWeight = if (isAutoSelected) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isAutoSelected) Color.White else Color(0xFFCBD5E1)
                                )
                                Text(
                                    text = "ফোন সিস্টেমের ডিফল্ট কলিং প্রেফারেন্স ব্যবহার করবে",
                                    fontSize = 11.sp,
                                    color = Color(0xFF94A3B8)
                                )
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                // 4. Loudspeaker / Quiet Headphone Mode Toggle
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF0F172A)),
                    border = BorderStroke(1.dp, if (useSpeakerphone) Color(0xFF1E3A8A) else Color(0xFF334155))
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    text = if (useSpeakerphone) "🔊" else "🎧",
                                    fontSize = 16.sp
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "৪. লাউডস্পিকার মোড (Speakerphone)",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White
                                )
                            }
                            Spacer(modifier = Modifier.height(3.dp))
                            Text(
                                text = if (useSpeakerphone)
                                    "চালু: স্বয়ংক্রিয়ভাবে লাউডস্পিকারে কথা বলবে (হ্যান্ডস-ফ্রি)"
                                else
                                    "বন্ধ: নিরিবিলি মোড (ইয়ারফোন / ব্লুটুথ / কানে ধরে কথা বলা)",
                                fontSize = 11.sp,
                                color = if (useSpeakerphone) Color(0xFF34D399) else Color(0xFFFBBF24),
                                lineHeight = 15.sp
                            )
                        }
                        Spacer(modifier = Modifier.width(10.dp))
                        Switch(
                            checked = useSpeakerphone,
                            onCheckedChange = { checked ->
                                useSpeakerphone = checked
                                prefs.edit().putBoolean("use_speakerphone", checked).apply()
                                Toast.makeText(
                                    context,
                                    if (checked) "🔊 লাউডস্পিকার মোড চালু হয়েছে" else "🎧 নিরিবিলি মোড সক্রিয় (লাউডস্পিকার বন্ধ)",
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        )
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                // Connection Test Button
                Button(
                    onClick = {
                        connectionTestResult = null
                        if (serverUrl.isBlank()) {
                            connectionTestResult = "❌ প্রথমে Server URL লিখুন বা পেস্ট করুন।"
                            return@Button
                        }
                        if (serverUrl.contains("localhost")) {
                            connectionTestResult = "❌ ফোনে 'localhost' কাজ করবে না। পিসির Wi-Fi IP (যেমন http://192.168.1.102:3000) দিন।"
                            return@Button
                        }

                        isTestingConnection = true
                        val testUrl = serverUrl.trim().trimEnd('/')
                            .let { if (!it.startsWith("http")) "http://$it" else it }

                        coroutineScope.launch {
                            try {
                                val result = withContext(Dispatchers.IO) {
                                    val client = OkHttpClient.Builder()
                                        .connectTimeout(6, TimeUnit.SECONDS)
                                        .readTimeout(6, TimeUnit.SECONDS)
                                        .build()
                                    val req = Request.Builder()
                                        .url("$testUrl/api/voice/devices/heartbeat")
                                        .get()
                                        .build()
                                    try {
                                        val resp = client.newCall(req).execute()
                                        val code = resp.code
                                        resp.close()
                                        if (code in 200..299) "✅ সার্ভারের সাথে সফলভাবে সংযোগ হয়েছে! (HTTP $code)"
                                        else if (code == 401 || code == 405) "✅ সার্ভার পাওয়া গেছে! (HTTP $code)"
                                        else "⚠️ সার্ভার রেসপন্স: HTTP $code"
                                    } catch (e: Exception) {
                                        "❌ সংযোগ ব্যর্থ: ${e.message?.take(70)} (Wi-Fi ও IP চেক করুন)"
                                    }
                                }
                                connectionTestResult = result
                            } finally {
                                isTestingConnection = false
                            }
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(44.dp),
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF334155))
                ) {
                    Text(
                        if (isTestingConnection) "⏳ সংযোগ পরীক্ষা হচ্ছে..." else "🔌 সংযোগ টেস্ট করুন (Test Connection)",
                        fontWeight = FontWeight.Medium,
                        fontSize = 13.sp
                    )
                }

                // Connection test result card
                if (connectionTestResult != null) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(8.dp),
                        colors = CardDefaults.cardColors(
                            containerColor = if (connectionTestResult!!.startsWith("✅"))
                                Color(0xFF064E3B) else Color(0xFF450A0A)
                        )
                    ) {
                        Text(
                            text = connectionTestResult!!,
                            modifier = Modifier.padding(10.dp),
                            fontSize = 12.sp,
                            color = if (connectionTestResult!!.startsWith("✅"))
                                Color(0xFF34D399) else Color(0xFFFCA5A5)
                        )
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                // Start / Stop Action Buttons
                if (!isServiceRunning) {
                    Button(
                        onClick = {
                            if (serverUrl.isBlank() || deviceToken.isBlank()) {
                                validationError = "❌ দয়া করে Server URL এবং Device Token দুটিই পূরণ করুন!"
                                return@Button
                            }
                            validationError = null
                            onStartService(serverUrl, deviceToken)
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB))
                    ) {
                        Text("▶ START GATEWAY SERVICE", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                } else {
                    Button(
                        onClick = { onStopService() },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626))
                    ) {
                        Text("⛔ STOP GATEWAY SERVICE", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // SMS Accounting & Sales System Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFF1E293B)),
            border = BorderStroke(1.dp, Color(0xFF334155))
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .background(Color(0xFF059669), RoundedCornerShape(10.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(text = "📱", fontSize = 18.sp)
                    }
                    Spacer(modifier = Modifier.width(10.dp))
                    Column {
                        Text(
                            text = "SMS Sales & হিসাব (Accounting Sync)",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                        Text(
                            text = "Inbox ও Sent SMS থেকে স্বয়ংক্রিয় বিক্রয় ও হিসাব তৈরি",
                            fontSize = 11.sp,
                            color = Color(0xFF94A3B8)
                        )
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))

                Text(
                    text = "🔒 ব্যক্তিগত SMS সম্পূর্ণ নিরাপদ: ডিভাইসেই ফিল্টার করা হয়, শুধুমাত্র ব্যবসায়িক SMS ড্যাশবোর্ডে যোগ হয়।",
                    fontSize = 11.sp,
                    color = Color(0xFF34D399),
                    lineHeight = 15.sp
                )

                Spacer(modifier = Modifier.height(12.dp))

                Button(
                    onClick = {
                        if (isImportingSms) return@Button
                        if (serverUrl.isBlank() || deviceToken.isBlank()) {
                            Toast.makeText(context, "দয়া করে প্রথমে Server URL ও Device Token দিন", Toast.LENGTH_SHORT).show()
                            return@Button
                        }
                        val hasSmsPerm = ContextCompat.checkSelfPermission(
                            context,
                            Manifest.permission.READ_SMS
                        ) == PackageManager.PERMISSION_GRANTED

                        if (!hasSmsPerm) {
                            Toast.makeText(context, "অনুগ্রহ করে ফোনের SMS পারমিশন দিন", Toast.LENGTH_LONG).show()
                            return@Button
                        }

                        isImportingSms = true
                        coroutineScope.launch {
                            try {
                                SmsReader.runImport(
                                    context = context,
                                    serverUrl = serverUrl,
                                    deviceToken = deviceToken,
                                    checkpointTimestamp = 0
                                ) { progress ->
                                    smsImportProgress = progress
                                    if (progress.isFinished) {
                                        isImportingSms = false
                                    }
                                }
                            } catch (e: Exception) {
                                isImportingSms = false
                                Toast.makeText(context, "Import ত্রুটি: ${e.message}", Toast.LENGTH_SHORT).show()
                            }
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(46.dp),
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (isImportingSms) Color(0xFFD97706) else Color(0xFF059669)
                    ),
                    enabled = !isImportingSms
                ) {
                    Text(
                        text = if (isImportingSms) "⏳ পুরোনো SMS বিশ্লেষণ হচ্ছে..." else "📥 পুরোনো SMS Import করুন (Import Old SMS)",
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp
                    )
                }

                if (smsImportProgress != null) {
                    val p = smsImportProgress!!
                    Spacer(modifier = Modifier.height(8.dp))
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(8.dp),
                        colors = CardDefaults.cardColors(
                            containerColor = if (p.error != null) Color(0xFF450A0A)
                            else if (p.isFinished) Color(0xFF064E3B)
                            else Color(0xFF0F172A)
                        )
                    ) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            if (p.error != null) {
                                Text(
                                    text = "❌ ত্রুটি: ${p.error}",
                                    fontSize = 12.sp,
                                    color = Color(0xFFFCA5A5)
                                )
                            } else if (p.isFinished) {
                                Text(
                                    text = "✅ Import সম্পন্ন! ${p.businessFound} টি ব্যবসায়িক SMS ড্যাশবোর্ডে যোগ হয়েছে।",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFF34D399)
                                )
                            } else {
                                Text(
                                    text = "যাচাই করা হয়েছে: ${p.processed} / ${p.totalFound} টি SMS (${p.businessFound} টি ব্যবসায়িক পাওয়া গেছে)",
                                    fontSize = 12.sp,
                                    color = Color(0xFF38BDF8)
                                )
                            }
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // Live Activity & Call Conversation History Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFF020617)),
            border = BorderStroke(1.dp, Color(0xFF1E293B))
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "🎙️ লাইভ কল কথোপকথন ও লগ",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF38BDF8)
                    )
                    if (logItems.isNotEmpty()) {
                        Text(
                            text = "মুছুন",
                            fontSize = 11.sp,
                            color = Color(0xFF94A3B8),
                            modifier = Modifier.clickable {
                                OmnichatService.logList.clear()
                                logItems = emptyList()
                            }
                        )
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))

                // Scrollable messages list
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(230.dp)
                        .verticalScroll(rememberScrollState())
                ) {
                    if (logItems.isEmpty()) {
                        Text(
                            text = "> সার্ভিস প্রস্তুত। কল শুরু হলে এআই ও গ্রাহকের সমস্ত কথা এখানে দেখা যাবে...",
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            color = Color(0xFF64748B),
                            lineHeight = 16.sp
                        )
                    } else {
                        logItems.forEach { item ->
                            val text = item.text
                            val isAi = text.contains("এআই:") || text.contains("🤖")
                            val isCustomer = text.contains("গ্রাহক:") || text.contains("কাস্টমার:") || text.contains("👤")
                            val isSuccess = text.contains("✅") || text.contains("🟢")
                            val isWarning = text.contains("⚠️") || text.contains("❌")

                            val textColor = when {
                                isAi -> Color(0xFF38BDF8) // Light blue
                                isCustomer -> Color(0xFF34D399) // Emerald
                                isSuccess -> Color(0xFF10B981)
                                isWarning -> Color(0xFFF87171)
                                else -> Color(0xFF94A3B8)
                            }

                            val bgColor = when {
                                isAi -> Color(0xFF082F49) // Dark cyan
                                isCustomer -> Color(0xFF064E3B) // Dark emerald
                                else -> Color.Transparent
                            }

                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 2.dp)
                                    .background(bgColor, RoundedCornerShape(6.dp))
                                    .padding(horizontal = 6.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.Top
                            ) {
                                Text(
                                    text = item.time,
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = Color(0xFF64748B),
                                    modifier = Modifier.padding(top = 1.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = text,
                                    fontSize = if (isAi || isCustomer) 12.sp else 11.sp,
                                    fontWeight = if (isAi || isCustomer) FontWeight.SemiBold else FontWeight.Normal,
                                    fontFamily = if (isAi || isCustomer) FontFamily.Default else FontFamily.Monospace,
                                    color = textColor,
                                    lineHeight = 16.sp,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        // Simple Help Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFF172554))
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                Text(
                    text = "💡 সহজ সংযোগ গাইড",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFF93C5FD)
                )
                Spacer(modifier = Modifier.height(6.dp))
                val instructions = listOf(
                    "১. ফোন ও কম্পিউটার একই Wi-Fi-এ থাকলে ড্যাশবোর্ডে দেখানো IP (যেমন: http://192.168.1.102:3000) দিন।",
                    "২. সিমের মোবাইল ডেটায় (4G) চালাতে চাইলে সার্ভারের লাইভ পাবলিক ডোমেইন ব্যবহার করুন।",
                    "৩. ড্যাশবোর্ডে '+ Pair Android Phone' চেপে Token তৈরি করুন ও এখানে পেস্ট করুন।",
                    "৪. 'START GATEWAY SERVICE' চাপুন এবং সব পারমিশন Allow দিন।"
                )
                instructions.forEach { step ->
                    Text(
                        text = step,
                        fontSize = 11.sp,
                        color = Color(0xFFBAE6FD),
                        lineHeight = 17.sp
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(20.dp))
        Text(
            text = "Omnichat Calling Node · 24/7 Cellular Voice Bridge",
            fontSize = 11.sp,
            color = Color(0xFF475569)
        )
        Spacer(modifier = Modifier.height(8.dp))
    }
}
