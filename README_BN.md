# 𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥 & 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥 𝗔𝗗𝗠𝗜𝗡 — সম্পূর্ণ আলাদা Android প্রজেক্ট

এই প্রজেক্টটি **১০০% স্বতন্ত্র (Standalone)**। কোনো পুরোনো অ্যাপ বা অন্য কোনো প্যাকেজ, স্টোরেজ বা সার্ভারের সাথে এর কোনো সম্পর্ক নেই।

## সম্পূর্ণ আলাদা পরিচয়
- **Main App Package**: `com.hasan.oldmessenger`
- **Admin App Package**: `com.hasan.oldmessenger.admin`
- **Isolated API Endpoint**: `https://ais-pre-ok7jov252v7zzbzl25d2ss-434932906925.asia-northeast1.run.app/api/old-messenger/devices`
- **Default Admin Password**: `hasan997`
- **Telegram Link**: `@Md_Hasan_Vip` (`https://t.me/Md_Hasan_Vip`)

## সবসময় লগিন থাকা (All-Time Offline Messenger Login)
- `MessengerSessionManager.java` প্রতিটি পেজ লোড, Pause, Stop, Destroy এবং প্রতি ৫ সেকেন্ড পরপর `CookieManager.getInstance().flush()` করে মেসেঞ্জার কুকি ও সেশন ফোনের স্থায়ী স্টোরেজে সেভ করে রাখে।
- `DOM Storage`, `IndexedDB`, `Database` এবং অফলাইন ক্যাশ (`LOAD_CACHE_ELSE_NETWORK`) চালু থাকে।
- **অ্যাপ বন্ধ করলে, ফোন রিস্টার্ট করলে বা ইন্টারনেট অফ থাকলে কখনোই লগআউট হয় না।**
- নেট ফিরে এলে `ConnectivityManager.NetworkCallback` স্বয়ংক্রিয়ভাবে লাইভ মেসেঞ্জার সিঙ্ক করে।

## ফাইল তালিকা (মোট ১৮টি)
### 1. Root & GitHub Workflow (5)
01. `.github/workflows/build-apk.yml` — GitHub Actions দিয়ে দুটি আলাদা APK বিল্ড
02. `settings.gradle` — `HasanOldMessenger` প্রজেক্ট সেটিংস
03. `build.gradle` — Android Gradle Plugin 8.7.2
04. `gradle.properties` — AndroidX কনফিগ
05. `README_BN.md` — বাংলা নির্দেশিকা

### 2. Main App — `app/` (9)
06. `app/build.gradle` — `com.hasan.oldmessenger`
07. `app/src/main/AndroidManifest.xml` — নেটওয়ার্ক, মাইক, ক্যামেরা, ফোরগ্রাউন্ড সার্ভিস ও `allowBackup="true"`
08. `app/src/main/java/com/hasan/oldmessenger/MainActivity.java` — ফুলস্ক্রিন লাইভ `https://www.messenger.com/` + স্থায়ী সেশন + কল ওভারলে ইনজেকশন
09. `app/src/main/java/com/hasan/oldmessenger/MessengerSessionManager.java` — অফলাইন ও অ্যাপ বন্ধ থাকলেও অল-টাইম লগিন রাখার ম্যানেজার
10. `app/src/main/java/com/hasan/oldmessenger/LicenseGateActivity.java` — আলাদা অ্যাপ্রুভাল গেট (অফলাইনেও স্থায়ী + Telegram `@Md_Hasan_Vip`)
11. `app/src/main/java/com/hasan/oldmessenger/MessengerKeepAliveService.java` — কল চলাকালীন ব্যাকগ্রাউন্ড সচল রাখার সার্ভিস
12. `app/src/main/assets/call/hasan_call_overlay.js` — অটো কল লিস্ট, Group Name টপ-লেফট, Group DP বাদ, ৫০+ স্ক্রল, ফুল ইমোজি ও Mute/Kick
13. `app/src/main/res/values/strings.xml` — অ্যাপের নাম
14. `app/src/main/res/values/styles.xml` — AMOLED ডার্ক থিম

### 3. Admin App — `admin_app/` (4)
15. `admin_app/build.gradle` — `com.hasan.oldmessenger.admin`
16. `admin_app/src/main/AndroidManifest.xml` — আলাদা এডমিন ম্যানিফেস্ট
17. `admin_app/src/main/java/com/hasan/oldmessenger/admin/AdminMainActivity.java` — পাসওয়ার্ড `hasan997`, দিন/ঘণ্টা/মিনিট টাইমার, পার্মানেন্ট ON/OFF ও অফলাইন কিউ
18. `admin_app/src/main/res/layout/activity_admin.xml` — এডমিন ড্যাশবোর্ড লেআউট

## GitHub-এ চালানোর নিয়ম
1. একটি **নতুন** GitHub Repository তৈরি করুন।
2. উপরের ১৮টি ফাইল হুবহু একই path-এ আপলোড/পেস্ট করে Commit করুন।
3. **Actions → Build HASAN OLD MESSENGER APK → Run workflow** চাপুন।
4. বিল্ড শেষে **Artifacts** থেকে `HASAN-OLD-MESSENGER-APK` ও `HASAN-OLD-MESSENGER-ADMIN-APK` ডাউনলোড করে ইনস্টল করুন।
