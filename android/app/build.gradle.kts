import java.util.Properties

plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
}

val signingProperties = Properties()
val signingFile = rootProject.file("keystore.properties")
if (signingFile.exists()) {
  signingFile.inputStream().use(signingProperties::load)
}

fun readSigningValue(key: String): String? {
  val propertyValue = signingProperties.getProperty(key)
  if (!propertyValue.isNullOrBlank()) {
    return propertyValue
  }
  return providers.gradleProperty(key).orNull ?: System.getenv(key)
}

val releaseStoreFile = readSigningValue("RELEASE_STORE_FILE")
val releaseStorePassword = readSigningValue("RELEASE_STORE_PASSWORD")
val releaseKeyAlias = readSigningValue("RELEASE_KEY_ALIAS")
val releaseKeyPassword = readSigningValue("RELEASE_KEY_PASSWORD")
val releaseSigningReady = listOf(releaseStoreFile, releaseStorePassword, releaseKeyAlias, releaseKeyPassword).all { !it.isNullOrBlank() }

android {
  namespace = "io.github.cys123431shipit.securitystudycorpus"
  compileSdk = 35

  defaultConfig {
    applicationId = "io.github.cys123431shipit.securitystudycorpus"
    minSdk = 26
    targetSdk = 35
    versionCode = 20000
    versionName = "2.0.0"

    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
  }

  signingConfigs {
    if (releaseSigningReady) {
      create("release") {
        storeFile = File(releaseStoreFile!!.replace("\\", "/"))
        storePassword = releaseStorePassword
        keyAlias = releaseKeyAlias
        keyPassword = releaseKeyPassword
      }
    }
  }

  buildTypes {
    debug {
      applicationIdSuffix = ".debug"
      versionNameSuffix = "-debug"
    }
    release {
      isMinifyEnabled = false
      isShrinkResources = false
      if (releaseSigningReady) {
        signingConfig = signingConfigs.getByName("release")
      }
      proguardFiles(
        getDefaultProguardFile("proguard-android-optimize.txt"),
        "proguard-rules.pro"
      )
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  kotlinOptions {
    jvmTarget = "17"
  }

  buildFeatures {
    buildConfig = true
  }
}

val syncWebAssets by tasks.registering(Sync::class) {
  val webRoot = rootProject.projectDir.parentFile
  from(webRoot.resolve("index.html"))
  from(webRoot.resolve("static")) {
    into("static")
  }
  from(webRoot.resolve("data")) {
    into("data")
  }
  into(layout.projectDirectory.dir("src/main/assets/web"))
}

tasks.named("preBuild").configure {
  dependsOn(syncWebAssets)
}

dependencies {
  implementation("androidx.core:core-ktx:1.15.0")
  implementation("androidx.appcompat:appcompat:1.7.0")
  implementation("androidx.webkit:webkit:1.12.1")
}
