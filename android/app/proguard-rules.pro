# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.

# Preserve Line Numbers and Source File for Play Console Stack Traces
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod

# Capacitor Core and Bridge Keep Rules
-keep public class * extends com.getcapacitor.Plugin
-keep public class * extends com.getcapacitor.Bridge
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod public *;
}

# Firebase & Google Services
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.firebase.**
-dontwarn com.google.android.gms.**

# --- Added for R8 (v1.0.9) ---
# Capacitor plugins are created and called by reflection (class name from
# capacitor.plugins.json, @PluginMethod / callback annotations).
-keep class * extends com.getcapacitor.Plugin { public <init>(...); }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.annotation.ActivityCallback *;
    @com.getcapacitor.annotation.PermissionCallback *;
}
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }

# Methods exposed to the WebView via addJavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Our home-screen widget and plugin (keep names for crash reports and the bridge)
-keep class com.fireapps.monthlyplanner.** { *; }

# Plugin packages (Firebase Auth, native purchases) use reflection internally
-keep class io.capawesome.capacitorjs.plugins.firebase.authentication.** { *; }
-keep class ee.forgr.nativepurchases.** { *; }
-keep class com.capacitorjs.plugins.** { *; }

# Google Sign-In through Credential Manager
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }

# Play Billing
-keep class com.android.billingclient.** { *; }
-dontwarn com.android.billingclient.**

# Optional Firebase Auth providers this app doesn't bundle (Facebook sign-in)
-dontwarn com.facebook.**
