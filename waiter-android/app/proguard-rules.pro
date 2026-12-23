# Althaf Food Court - Waiter R8/ProGuard rules
-keepattributes Signature,InnerClasses,EnclosingMethod,*Annotation*

# Socket.IO & Engine.IO reflection/emitter classes
-keep class io.socket.** { *; }
-dontwarn io.socket.**

# OkHttp & Okio
-keep class okhttp3.** { *; }
-keep interface okhttp3.** { *; }
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# Org JSON
-keep class org.json.** { *; }

# Keep Kotlin coroutines internal helpers
-keepnames class kotlinx.coroutines.internal.MainDispatcherFactory {}
-keepnames class kotlinx.coroutines.CoroutineExceptionHandler {}
-dontwarn kotlinx.coroutines.**
