# Hardened ProGuard / R8 configuration for Sacche Badshah Operator APK
-repackageclasses 'o'
-allowaccessmodification
-optimizationpasses 3
-renamesourcefileattribute SourceFile
-keepattributes *Annotation*

# Strip Android debug logging in release builds
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
    public static int w(...);
}

# Keep Capacitor bridge & plugin classes
-keep class com.getcapacitor.** { *; }
-keep class com.sacchebadshah.pay.MainActivity { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
