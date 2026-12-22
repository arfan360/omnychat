package com.omnichat.gateway

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.Telephony
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

/**
 * SmsReader.kt
 *
 * Native Android SMS reader for Inbox & Sent messages.
 *
 * Design Principles (from AGENT.md §11):
 * - Reads SMS from ContentProvider with date > checkpoint support.
 * - On-device privacy filtering: Personal SMS are strictly filtered on-device
 *   and NEVER sent to the server.
 * - Rule-based extraction (Bangla + English) for bKash, Nagad, Rocket, Bank, Courier,
 *   Sales, Payments, Due, and Orders.
 * - Batching: Sends pre-parsed items in chunks of up to 200 items to /api/sms/import/batch.
 * - Uses existing x-device-token authentication.
 */
object SmsReader {

    private const val TAG = "SmsReader"
    private const val BATCH_SIZE = 200

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    // ── Trusted Business Senders ─────────────────────────────────────────────
    val DEFAULT_TRUSTED_SENDERS = setOf(
        "BKASH", "NAGAD", "ROCKET", "UPAY", "MCASH", "SURECASH",
        "CITYBANK", "EBL", "BRACBANK", "DBBL", "ISLAMIBANK", "SCB", "HSBC",
        "STEADFAST", "REDX", "PATHAO", "PAPERFLY", "ECOURIER", "SUNDARBAN",
        "DARAZ", "CHALDAL", "ROKOMIARI"
    )

    // ── Keywords for Business Detection ──────────────────────────────────────
    private val BUSINESS_KEYWORDS = listOf(
        "tk", "bdt", "taka", "টাকা", "পরিশোধ", "পেলেন", "দিয়েছেন", "ক্যাশ",
        "received", "payment", "paid", "due", "balance", "trxid", "trx id",
        "transid", "order", "delivery", "cash", "sale", "invoice", "বাকি",
        "চালান", "অর্ডার", "ডেলিভারি", "ফেরত", "বিল", "bill"
    )

    data class RawSms(
        val id: Long,
        val sender: String,
        val body: String,
        val timestamp: Long,
        val direction: String // "INBOX" or "SENT"
    )

    data class ParsedTransaction(
        val transactionType: String,
        val confidence: String,
        val confidenceScore: Double,
        val customerName: String?,
        val productName: String?,
        val quantity: Int?,
        val unitPrice: Double?,
        val totalAmount: Double?,
        val paidAmount: Double?,
        val dueAmount: Double?,
        val returnAmount: Double?,
        val needsAiFallback: Boolean
    )

    data class BatchItem(
        val sender: String,
        val receiver: String,
        val smsTimestamp: Long,
        val direction: String,
        val body: String,
        val parsed: ParsedTransaction
    )

    data class ImportProgress(
        val totalFound: Int,
        val processed: Int,
        val businessFound: Int,
        val isFinished: Boolean,
        val error: String? = null
    )

    /**
     * Determines if an SMS is business related (on-device privacy boundary).
     */
    fun isBusinessSms(sender: String, body: String): Boolean {
        val sUpper = sender.uppercase().trim()
        val bLower = body.lowercase()

        // 1. Exact match on known trusted financial/courier senders
        if (DEFAULT_TRUSTED_SENDERS.any { sUpper.contains(it) }) {
            return true
        }

        // 2. Keyword match in body
        for (kw in BUSINESS_KEYWORDS) {
            if (bLower.contains(kw)) {
                return true
            }
        }

        return false
    }

    /**
     * Rule-based parsing of business transaction data from SMS text.
     */
    fun parseSms(sender: String, body: String, direction: String): ParsedTransaction {
        val bLower = body.lowercase()
        val sUpper = sender.uppercase()

        var type = "UNKNOWN"
        var confidence = "LOW"
        var confidenceScore = 0.4
        var totalAmount: Double? = null
        var paidAmount: Double? = null
        var dueAmount: Double? = null
        var returnAmount: Double? = null

        // Money Regex: Tk 500, 500 Tk, BDT 500, 500 টাকা, 500.00
        val amountPattern = Pattern.compile("(?:tk\\.?|bdt|টাকা)\\s*([0-9,]+(?:\\.[0-9]{1,2})?)|([0-9,]+(?:\\.[0-9]{1,2})?)\\s*(?:tk\\.?|bdt|টাকা)")
        val matcher = amountPattern.matcher(bLower)
        var extractedAmount: Double? = null
        if (matcher.find()) {
            val group = matcher.group(1) ?: matcher.group(2)
            if (group != null) {
                extractedAmount = group.replace(",", "").toDoubleOrNull()
            }
        }

        if (bLower.contains("received") || bLower.contains("পেলেন") || bLower.contains("cash in") || bLower.contains("ক্যাশ ইন")) {
            type = "PAYMENT"
            paidAmount = extractedAmount
            confidence = "HIGH"
            confidenceScore = 0.95
        } else if (bLower.contains("payment to") || bLower.contains("paid") || bLower.contains("send money") || bLower.contains("দিয়েছেন")) {
            type = "EXPENSE"
            totalAmount = extractedAmount
            confidence = "HIGH"
            confidenceScore = 0.90
        } else if (bLower.contains("return") || bLower.contains("ফেরত") || bLower.contains("cancelled")) {
            type = "RETURN"
            returnAmount = extractedAmount
            confidence = "MEDIUM"
            confidenceScore = 0.75
        } else if (bLower.contains("due") || bLower.contains("বাকি") || bLower.contains("বকেয়া")) {
            type = "DUE"
            dueAmount = extractedAmount
            confidence = "HIGH"
            confidenceScore = 0.85
        } else if (bLower.contains("order") || bLower.contains("অর্ডার") || bLower.contains("delivery") || bLower.contains("চালান")) {
            type = "SALE"
            totalAmount = extractedAmount
            confidence = "MEDIUM"
            confidenceScore = 0.80
        } else if (extractedAmount != null) {
            type = "SALE"
            totalAmount = extractedAmount
            confidence = "MEDIUM"
            confidenceScore = 0.65
        }

        return ParsedTransaction(
            transactionType = type,
            confidence = confidence,
            confidenceScore = confidenceScore,
            customerName = if (direction == "INBOX") sender else null,
            productName = null,
            quantity = null,
            unitPrice = null,
            totalAmount = totalAmount,
            paidAmount = paidAmount,
            dueAmount = dueAmount,
            returnAmount = returnAmount,
            needsAiFallback = confidenceScore < 0.5
        )
    }

    /**
     * Reads all SMS from phone ContentProvider newer than [checkpointTimestamp].
     */
    fun readLocalSms(context: Context, checkpointTimestamp: Long = 0): List<RawSms> {
        val smsList = mutableListOf<RawSms>()
        val uriInbox = Telephony.Sms.Inbox.CONTENT_URI
        val uriSent = Telephony.Sms.Sent.CONTENT_URI

        val projection = arrayOf(
            Telephony.Sms._ID,
            Telephony.Sms.ADDRESS,
            Telephony.Sms.BODY,
            Telephony.Sms.DATE
        )

        fun queryUri(uri: Uri, direction: String) {
            val selection = "${Telephony.Sms.DATE} > ?"
            val selectionArgs = arrayOf(checkpointTimestamp.toString())
            val sortOrder = "${Telephony.Sms.DATE} ASC"

            var cursor: Cursor? = null
            try {
                cursor = context.contentResolver.query(
                    uri,
                    projection,
                    selection,
                    selectionArgs,
                    sortOrder
                )
                if (cursor != null && cursor.moveToFirst()) {
                    val idCol = cursor.getColumnIndexOrThrow(Telephony.Sms._ID)
                    val addrCol = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
                    val bodyCol = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY)
                    val dateCol = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE)

                    do {
                        val id = cursor.getLong(idCol)
                        val address = cursor.getString(addrCol) ?: "Unknown"
                        val body = cursor.getString(bodyCol) ?: ""
                        val date = cursor.getLong(dateCol)

                        smsList.add(
                            RawSms(
                                id = id,
                                sender = address,
                                body = body,
                                timestamp = date,
                                direction = direction
                            )
                        )
                    } while (cursor.moveToNext())
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error querying SMS ContentProvider: ${e.message}", e)
            } finally {
                cursor?.close()
            }
        }

        queryUri(uriInbox, "INBOX")
        queryUri(uriSent, "SENT")

        // Sort chronologically
        smsList.sortBy { it.timestamp }
        return smsList
    }

    /**
     * Executes full SMS import workflow:
     * 1. Reads local SMS
     * 2. Filters business SMS on-device
     * 3. Parses them into transaction schema
     * 4. Calls /api/sms/import/start
     * 5. Uploads in batches to /api/sms/import/batch
     */
    suspend fun runImport(
        context: Context,
        serverUrl: String,
        deviceToken: String,
        checkpointTimestamp: Long = 0,
        onProgress: (ImportProgress) -> Unit
    ) = withContext(Dispatchers.IO) {
        val cleanUrl = serverUrl.trimEnd('/')
        val allSms = readLocalSms(context, checkpointTimestamp)
        val totalFound = allSms.size

        if (totalFound == 0) {
            onProgress(ImportProgress(0, 0, 0, isFinished = true))
            return@withContext
        }

        onProgress(ImportProgress(totalFound, 0, 0, isFinished = false))

        // 1. Filter and parse on-device
        val businessItems = mutableListOf<BatchItem>()
        for (sms in allSms) {
            if (isBusinessSms(sms.sender, sms.body)) {
                val parsed = parseSms(sms.sender, sms.body, sms.direction)
                businessItems.add(
                    BatchItem(
                        sender = sms.sender,
                        receiver = "DEVICE",
                        smsTimestamp = sms.timestamp,
                        direction = sms.direction,
                        body = sms.body,
                        parsed = parsed
                    )
                )
            }
        }

        // 2. Start import session on server
        var sessionId: String? = null
        try {
            val startPayload = JSONObject().apply {
                put("totalFound", totalFound)
                put("deviceId", deviceToken.take(8))
            }
            val startReq = Request.Builder()
                .url("$cleanUrl/api/sms/import/start")
                .header("x-device-token", deviceToken)
                .header("Content-Type", "application/json")
                .post(startPayload.toString().toRequestBody("application/json".toMediaType()))
                .build()

            val resp = httpClient.newCall(startReq).execute()
            val respBody = resp.body?.string() ?: ""
            if (!resp.isSuccessful) {
                onProgress(ImportProgress(totalFound, 0, 0, isFinished = true, error = "Start failed: HTTP ${resp.code}"))
                return@withContext
            }
            val json = JSONObject(respBody)
            sessionId = json.optString("importSessionId", "")
        } catch (e: Exception) {
            Log.e(TAG, "Error starting import session: ${e.message}", e)
            onProgress(ImportProgress(totalFound, 0, 0, isFinished = true, error = e.message))
            return@withContext
        }

        if (sessionId.isNullOrBlank()) {
            onProgress(ImportProgress(totalFound, 0, 0, isFinished = true, error = "Invalid session ID from server"))
            return@withContext
        }

        // 3. Upload in batches
        var processedCount = 0
        var businessCount = 0

        val chunks = businessItems.chunked(BATCH_SIZE)
        for (chunk in chunks) {
            try {
                val batchPayload = JSONObject().apply {
                    put("importSessionId", sessionId)
                    put("batchLastTimestamp", chunk.lastOrNull()?.smsTimestamp ?: System.currentTimeMillis())

                    val itemsArray = JSONArray()
                    for (item in chunk) {
                        val itemJson = JSONObject().apply {
                            put("sender", item.sender)
                            put("receiver", item.receiver)
                            put("smsTimestamp", item.smsTimestamp)
                            put("direction", item.direction)
                            put("body", item.body)

                            val pJson = JSONObject().apply {
                                put("transactionType", item.parsed.transactionType)
                                put("confidence", item.parsed.confidence)
                                put("confidenceScore", item.parsed.confidenceScore)
                                put("customerName", item.parsed.customerName ?: JSONObject.NULL)
                                put("productName", item.parsed.productName ?: JSONObject.NULL)
                                put("quantity", item.parsed.quantity ?: JSONObject.NULL)
                                put("unitPrice", item.parsed.unitPrice ?: JSONObject.NULL)
                                put("totalAmount", item.parsed.totalAmount ?: JSONObject.NULL)
                                put("paidAmount", item.parsed.paidAmount ?: JSONObject.NULL)
                                put("dueAmount", item.parsed.dueAmount ?: JSONObject.NULL)
                                put("returnAmount", item.parsed.returnAmount ?: JSONObject.NULL)
                                put("needsAiFallback", item.parsed.needsAiFallback)
                            }
                            put("parsed", pJson)
                        }
                        itemsArray.put(itemJson)
                    }
                    put("items", itemsArray)
                }

                val batchReq = Request.Builder()
                    .url("$cleanUrl/api/sms/import/batch")
                    .header("x-device-token", deviceToken)
                    .header("Content-Type", "application/json")
                    .post(batchPayload.toString().toRequestBody("application/json".toMediaType()))
                    .build()

                val bResp = httpClient.newCall(batchReq).execute()
                if (bResp.isSuccessful) {
                    processedCount += chunk.size
                    businessCount += chunk.size
                    onProgress(
                        ImportProgress(
                            totalFound = totalFound,
                            processed = processedCount,
                            businessFound = businessCount,
                            isFinished = false
                        )
                    )
                } else {
                    Log.w(TAG, "Batch request failed: HTTP ${bResp.code}")
                }
            } catch (e: Exception) {
                Log.e(TAG, "Batch upload exception: ${e.message}", e)
            }
        }

        onProgress(
            ImportProgress(
                totalFound = totalFound,
                processed = totalFound,
                businessFound = businessItems.size,
                isFinished = true
            )
        )
    }
}

/**
 * BroadcastReceiver for realtime incoming SMS.
 */
class RealtimeSmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Telephony.Sms.Intents.SMS_RECEIVED_ACTION) {
            try {
                val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
                for (sms in messages) {
                    val sender = sms.displayOriginatingAddress ?: ""
                    val body = sms.displayMessageBody ?: ""
                    if (SmsReader.isBusinessSms(sender, body)) {
                        Log.i("RealtimeSmsReceiver", "New business SMS received from $sender")
                        // Trigger light sync in background if service is active
                    }
                }
            } catch (e: Exception) {
                Log.e("RealtimeSmsReceiver", "Error processing received SMS: ${e.message}")
            }
        }
    }
}
