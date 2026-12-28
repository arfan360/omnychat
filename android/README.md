# Omnichat Hybrid Android App v2.0 📱

এই ফোল্ডারে Omnichat-এর **Hybrid Android App (v2.0.0)** রয়েছে:
1. **`Omnichat অ্যাপ` ট্যাব (Hybrid WebView):** সরাসরি আপনার ওয়েব/PWA UI (`/assistant`, `/dashboard`, `/inbox`, `/orders`...) দেখায় — তাই ওয়েবে আপডেট দিলেই **APK রিবিল্ড ছাড়াই** অ্যাপে নতুন ফিচার চলে আসে!
2. **`SIM গেটওয়ে ও সেটআপ` ট্যাব (Native Kotlin):** ২৪/৭ Foreground Service, Hardware Wake-Lock, ইকো ক্যান্সেলেশন, SMS রিডার এবং `local_sim` কল ফলব্যাক।
3. **নেটিভ `OmnichatNative` ব্রিজ (`OmnichatHybridScreen.kt`):**
   - `window.OmnichatNative.getAppInfo()`
   - `window.OmnichatNative.startGateway(serverUrl, deviceToken)`
   - `window.OmnichatNative.stopGateway()`
   - `window.OmnichatNative.triggerKillSwitch()` (উপরের লাল **■ STOP** বাটনসহ)
   - `window.OmnichatNative.vibrate(ms)` ও `openExternal(url)`

---

## 🚀 APK বিল্ড করার ২টি সহজ উপায়

### উপায় ১ (সবচেয়ে সহজ — PC-তে Android Studio ছাড়াই!)
এই প্রজেক্টে আগে থেকেই **`.github/workflows/build-apk.yml`** সেটআপ আছে:
1. নতুন কোড `main` ব্রাঞ্চে `git push` করুন (অথবা GitHub → **Actions → Build and Release Android APK → Run workflow** চাপুন)।
2. কয়েক মিনিটের মধ্যে **GitHub Releases (`latest-apk`)** এবং `public/downloads/omnichat-gateway.apk`-এ নতুন **v2.0.0 APK** তৈরি হয়ে যাবে।
3. আপনার Android ফোনে APK ডাউনলোড করে ইনস্টল করুন।

### উপায় ২ (Android Studio দিয়ে লোকালি বিল্ড)
1. **Android Studio** খুলে `omnichat/android` ফোল্ডার ওপেন করুন।
2. `Build → Build Bundle(s) / APK(s) → Build APK(s)` চাপুন।
3. অথবা টার্মিনালে:
   ```bash
   cd android
   ./gradlew assembleDebug
   adb install -r app/build/outputs/apk/debug/app-debug.apk
   ```

---

## 🔗 প্রথমবার চালানো ও পেয়ারিং
1. অ্যাপ খুলে **`SIM গেটওয়ে ও সেটআপ`** ট্যাবে আপনার **Server URL** দিন (লাইভ ডোমেইন যেমন `https://omnychat-3m35.vercel.app` অথবা একই Wi-Fi-এ পিসির IP যেমন `http://192.168.1.xxx:3000`)।
2. `/voice` পেজ থেকে পাওয়া **Device Token** বসিয়ে **`START GATEWAY SERVICE`** চাপুন ও সব পারমিশন Allow করুন।
3. এরপর **`Omnichat অ্যাপ`** ট্যাবে ট্যাপ করলেই আপনার পুরো ওয়েব/PWA অ্যাপ (ভয়েস কমান্ড, রিয়েল-টাইম অনুমোদন, ইনবক্স, অর্ডার, লাল STOP Kill Switch) সরাসরি অ্যাপের ভেতর চলবে!
