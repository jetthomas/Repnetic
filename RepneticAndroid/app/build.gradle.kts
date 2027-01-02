plugins {
    id("com.android.application") // it compiles Kotlin itself
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

android {
    namespace = "com.jetthomas.repnetic"
    compileSdk = 37

    // Every language goes to every phone: the member picks one in Account, whatever the phone is set to
    bundle { language { enableSplit = false } }

    defaultConfig {
        // Not the older app's com.barmetric.app, so the two can be on one phone
        applicationId = "com.jetthomas.repnetic"
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = "1.0"
        // Cloudflare Turnstile's public key, the same one the website sends to every browser
        buildConfigField("String", "SITE_KEY", "\"0x4AAAAAAGjxg6Aj8Pkw0xBZ\"")
        // Each sign-in button shows once its id, the website's, is here: README, "The Swift and Kotlin apps"
        buildConfigField("String", "APPLE_WEB_ID", "\"\"")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"954227813277-a6icr87ufnlltcskrj542nn7ovv6g613.apps.googleusercontent.com\"")
    }

    buildTypes {
        debug {
            // The API running on the Mac, once `adb reverse tcp:5080 tcp:5080` has joined the two. Not the
            // emulator's 10.0.2.2: Android 17 blocks an app from local network addresses
            buildConfigField("String", "API", "\"http://localhost:5080/api\"")
        }
        release {
            buildConfigField("String", "API", "\"https://repnetic.app/api\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // The Mac's debug key, which CI has too, so each APK installs as an update over the last.
            // The Play Store needs a key of its own
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
        compose = true
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.09.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    // Sign in with Google
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.2.1")
    // Apple's sign-in page, over the app
    implementation("androidx.browser:browser:1.10.0")
    // Google's barcode scanner, which needs no camera permission
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20261213") // Android's own is only a stub in tests that run on the computer
}
