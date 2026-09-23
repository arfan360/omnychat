package com.omnichat.gateway

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import android.util.Log

data class SimSlotInfo(
    val slotIndex: Int,          // 0 for SIM 1, 1 for SIM 2
    val subscriptionId: Int,     // subId
    val displayName: String,     // e.g. "SIM 1" or "Airtel"
    val carrierName: String,     // e.g. "Airtel", "Robi", "Banglalink"
    val number: String? = null
)

object SimHelper {
    private const val TAG = "SimHelper"
    private const val PREFS_NAME = "omnichat_prefs"
    const val PREF_SIM_SLOT = "selected_sim_slot"          // -1 for Auto, 0 for SIM 1, 1 for SIM 2
    const val PREF_SIM_SUB_ID = "selected_sim_sub_id"      // Subscription ID
    const val PREF_SIM_CARRIER = "selected_sim_carrier"    // Carrier name cache

    @SuppressLint("MissingPermission")
    fun getAvailableSims(context: Context): List<SimSlotInfo> {
        val list = mutableListOf<SimSlotInfo>()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                val sm = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
                val activeList = sm?.activeSubscriptionInfoList
                if (!activeList.isNullOrEmpty()) {
                    for (info in activeList) {
                        val slot = info.simSlotIndex
                        val subId = info.subscriptionId
                        val carrier = info.carrierName?.toString()?.trim()
                            ?.ifBlank { null }
                            ?: info.displayName?.toString()?.trim()
                            ?: "SIM ${slot + 1}"
                        val dispName = info.displayName?.toString()?.trim()
                            ?.ifBlank { null }
                            ?: "SIM ${slot + 1}"
                        val num = try {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                sm.getPhoneNumber(subId)?.trim()?.ifBlank { null }
                            } else {
                                @Suppress("DEPRECATION")
                                info.number?.trim()?.ifBlank { null }
                            }
                        } catch (e: Throwable) { null }

                        list.add(SimSlotInfo(slot, subId, dispName, carrier, num))
                    }
                }
            }
        } catch (e: Throwable) {
            Log.w(TAG, "Error fetching active subscriptions: ${e.message}")
        }

        // Fallback if no subscriptions found via SubscriptionManager (single SIM or permission not granted)
        if (list.isEmpty()) {
            val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
            val carrier = tm?.networkOperatorName?.ifBlank { tm.simOperatorName }?.ifBlank { "SIM Network" } ?: "SIM Network"
            list.add(SimSlotInfo(slotIndex = 0, subscriptionId = -1, displayName = "SIM 1", carrierName = carrier))
        }

        return list.sortedBy { it.slotIndex }
    }

    fun getSelectedSimSlot(context: Context): Int {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getInt(PREF_SIM_SLOT, -1) // Default -1 (Auto)
    }

    fun getSelectedSimSubId(context: Context): Int {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getInt(PREF_SIM_SUB_ID, -1)
    }

    fun saveSelectedSim(context: Context, slotIndex: Int, subId: Int, carrierName: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putInt(PREF_SIM_SLOT, slotIndex)
            .putInt(PREF_SIM_SUB_ID, subId)
            .putString(PREF_SIM_CARRIER, carrierName)
            .apply()
        Log.i(TAG, "Saved selected SIM: slot=$slotIndex, subId=$subId, carrier=$carrierName")
    }

    @SuppressLint("MissingPermission")
    fun getSelectedSimDisplayLabel(context: Context): String {
        val slot = getSelectedSimSlot(context)
        val available = getAvailableSims(context)

        if (slot >= 0) {
            val matched = available.firstOrNull { it.slotIndex == slot }
            if (matched != null) {
                return "SIM ${slot + 1}: ${matched.carrierName}"
            }
            return "SIM ${slot + 1}"
        }

        // Auto / Default
        val first = available.firstOrNull()
        return if (first != null) {
            if (available.size > 1) "SIM 1: ${first.carrierName}" else first.carrierName
        } else {
            "SIM Network"
        }
    }

    data class CallRoutingInfo(
        val dialIntent: Intent,
        val phoneAccountHandle: PhoneAccountHandle?,
        val extrasBundle: Bundle,
        val simDescription: String
    )

    @SuppressLint("MissingPermission")
    fun prepareCallRouting(
        context: Context,
        phoneNumber: String
    ): CallRoutingInfo {
        val targetSlot = getSelectedSimSlot(context)
        val targetSubId = getSelectedSimSubId(context)
        val available = getAvailableSims(context)

        val selectedSim = available.firstOrNull {
            (targetSlot >= 0 && it.slotIndex == targetSlot) || (targetSubId > 0 && it.subscriptionId == targetSubId)
        }

        val effectiveSlot = selectedSim?.slotIndex ?: targetSlot
        val effectiveSubId = selectedSim?.subscriptionId ?: targetSubId
        val simDesc = if (effectiveSlot >= 0) {
            "সিম ${effectiveSlot + 1}${selectedSim?.let { " (${it.carrierName})" } ?: ""}"
        } else {
            "ডিফল্ট সিম"
        }

        val uri = Uri.parse("tel:$phoneNumber")
        val dialIntent = Intent(Intent.ACTION_CALL).apply {
            data = uri
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }

        val telecomBundle = Bundle()
        var matchedHandle: PhoneAccountHandle? = null

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val telecomManager = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                val handles = telecomManager?.callCapablePhoneAccounts ?: emptyList()
                val telephonyManager = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager

                for (handle in handles) {
                    // 1. Android 11+ (API 30+) check
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && telephonyManager != null && effectiveSubId > 0) {
                        try {
                            val subId = telephonyManager.getSubscriptionId(handle)
                            if (subId == effectiveSubId) {
                                matchedHandle = handle
                                break
                            }
                        } catch (ignored: Throwable) {}
                    }

                    // 2. Check handle.id containing subId or ICCID
                    val handleId = handle.id ?: ""
                    if (effectiveSubId > 0 && handleId.contains(effectiveSubId.toString())) {
                        matchedHandle = handle
                        break
                    }
                    if (effectiveSlot >= 0 && (handleId.contains("slot_$effectiveSlot") || handleId.contains("sim_$effectiveSlot"))) {
                        matchedHandle = handle
                        break
                    }
                }

                // 3. Fallback: match by index if handles count corresponds to SIM slots
                if (matchedHandle == null && effectiveSlot >= 0 && effectiveSlot < handles.size) {
                    matchedHandle = handles[effectiveSlot]
                }

                if (matchedHandle != null) {
                    telecomBundle.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, matchedHandle)
                    dialIntent.putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, matchedHandle)
                    Log.i(TAG, "Matched PhoneAccountHandle: $matchedHandle for $simDesc")
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Error resolving PhoneAccountHandle: ${e.message}")
            }
        }

        // Apply comprehensive OEM dual-SIM extras (Realme, Oppo, Vivo, Xiaomi, Samsung, MTK, Unisoc, Qualcomm)
        if (effectiveSlot >= 0) {
            val slot = effectiveSlot
            dialIntent.putExtra("com.android.phone.force.slot", true)
            dialIntent.putExtra("Cdma_SimId", slot)
            dialIntent.putExtra("simSlot", slot)
            dialIntent.putExtra("com.android.phone.extra.slot", slot)
            dialIntent.putExtra("phone_id", slot)
            dialIntent.putExtra("slot", slot)
            dialIntent.putExtra("sim_slot", slot)
            dialIntent.putExtra("simId", slot)
            dialIntent.putExtra("sim_id", slot)
            dialIntent.putExtra("extra_asus_dial_use_dualsim", slot)

            telecomBundle.putInt("simSlot", slot)
            telecomBundle.putInt("slot", slot)

            if (effectiveSubId > 0) {
                dialIntent.putExtra("subscription", effectiveSubId)
                dialIntent.putExtra("Subscription", effectiveSubId)
                dialIntent.putExtra("sub_id", effectiveSubId)
                dialIntent.putExtra("android.telephony.extra.SUBSCRIPTION_INDEX", effectiveSubId)
                telecomBundle.putInt("subscription", effectiveSubId)
            }
        }

        return CallRoutingInfo(
            dialIntent = dialIntent,
            phoneAccountHandle = matchedHandle,
            extrasBundle = telecomBundle,
            simDescription = simDesc
        )
    }
}
