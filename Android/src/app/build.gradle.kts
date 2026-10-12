/*
 * Copyright 2025 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.compose)
  alias(libs.plugins.kotlin.serialization)
  alias(libs.plugins.protobuf)
  alias(libs.plugins.hilt.application)
  alias(libs.plugins.oss.licenses)
  alias(libs.plugins.ksp)
}

android {
  namespace = "cz.app72h.asistent"
  compileSdk { this.version = release(37) { minorApiLevel = 0 } }

  defaultConfig {
    applicationId = "cz.app72h.asistent"
    minSdk = 31
    targetSdk = 37
    versionCode = 45
    versionName = "1.0.20"

    manifestPlaceholders["applicationName"] = "cz.app72h.asistent.GalleryApplication"
    manifestPlaceholders["appIcon"] = "@mipmap/ic_launcher"

    buildConfigField("String", "FEEDBACK_API_KEY", "\"\"")

    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
  }

  // dev: the team's build, with the developer screen and Draft Sync.
  // prod: the Citizens' build. Distinct ids and names, so both install side by side.
  flavorDimensions += "audience"
  productFlavors {
    create("dev") {
      dimension = "audience"
      applicationIdSuffix = ".dev"
      versionNameSuffix = "-dev"
      // Sync reads the Draft from the Studio's Firestore document snapshots/draft.
      buildConfigField("String", "KNOWLEDGE_BASE_URL", "\"${snapshotUrl("draft")}\"")
      // Signing in to the Studio to run tests (ADR-0006): Firebase Auth with the project's web API
      // key, and Firestore. Empty: the developer screen says the build cannot sign in.
      buildConfigField("String", "STUDIO_PROJECT_ID", "\"${studioProperty("firebaseProjectId")}\"")
      buildConfigField("String", "STUDIO_API_KEY", "\"${studioProperty("firebaseApiKey")}\"")
      buildConfigField("String", "STUDIO_FIRESTORE_URL", "\"${studioProperty("firestoreUrl")}\"")
      buildConfigField("String", "STUDIO_AUTH_EMULATOR_URL", "\"${studioProperty("authEmulatorUrl")}\"")
    }
    create("prod") {
      dimension = "audience"
      // Sync reads the latest Release from snapshots/release, asking the Citizen first.
      buildConfigField("String", "KNOWLEDGE_BASE_URL", "\"${snapshotUrl("release")}\"")
    }
  }

  buildTypes {
    release {
      isMinifyEnabled = false
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
      signingConfig = signingConfigs.getByName("debug")
    }
  }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_11
    targetCompatibility = JavaVersion.VERSION_11
  }
  buildFeatures {
    compose = true
    buildConfig = true
  }
}

kotlin {
  compilerOptions {
    jvmTarget.set(JvmTarget.JVM_11)
    freeCompilerArgs.addAll("-Xskip-metadata-version-check")
  }
}

/**
 * The Gradle property `studio.<name>`; when it is unset or empty, the Studio's own setting from its
 * production config (`Studio/.env.production.local`, not in git) if the property has one there, so
 * builds on the machine that deploys the Studio need no `-P`. Empty when neither is set.
 */
fun studioProperty(name: String): String {
  providers.gradleProperty("studio.$name").orNull?.takeIf { it.isNotBlank() }?.let { return it }
  val key =
    when (name) {
      "firebaseProjectId" -> "VITE_FIREBASE_PROJECT_ID"
      "firebaseApiKey" -> "VITE_FIREBASE_API_KEY"
      else -> return ""
    }
  val file = rootDir.resolve("../../Studio/.env.production.local")
  if (!file.isFile) return ""
  return file
    .readLines()
    .map { it.trim() }
    .firstOrNull { it.substringBefore("=").trim() == key }
    ?.substringAfter("=")
    ?.trim()
    ?.trim('"', '\'')
    .orEmpty()
}

/**
 * The Studio's snapshot document `snapshots/<id>` (`draft` or `release`) over Firestore's REST
 * interface; empty while no Firebase project is set. Set `studio.firebaseProjectId` (and, for the
 * local emulators, `studio.firestoreUrl`) in `gradle.properties` or with `-P`, else it is read from
 * the Studio's config ([studioProperty]); see
 * `Android/README.md`.
 */
fun snapshotUrl(id: String): String {
  val project = studioProperty("firebaseProjectId")
  if (project.isBlank()) return ""
  val firestore =
    providers.gradleProperty("studio.firestoreUrl").orNull ?: "https://firestore.googleapis.com"
  return "${firestore.trimEnd('/')}/v1/projects/$project/databases/(default)/documents/snapshots/$id"
}

/**
 * Fetches the latest Release and its images into the APK's assets (`knowledge_base/`), checked by
 * the app core's validator (`bundleRelease` in `:core`); an invalid Release fails the build. So
 * does an unreachable Studio in a release build; a debug build then bundles no Release (so it can
 * be built offline). With no Studio set up, no Release cut yet, or `-Pstudio.bundleRelease=false`,
 * nothing is bundled and the app uses its sample Knowledge Base.
 */
abstract class BundleLatestRelease : JavaExec() {
  @get:OutputDirectory abstract val assetsDir: DirectoryProperty

  @get:Input abstract val releaseUrl: Property<String>

  @get:Input abstract val mayBeOffline: Property<Boolean>

  @TaskAction
  override fun exec() {
    val assets = assetsDir.get().asFile
    assets.deleteRecursively()
    assets.mkdirs()
    if (releaseUrl.get().isEmpty()) {
      logger.lifecycle("No Release is fetched: the APK bundles only the sample Knowledge Base.")
      return
    }
    args(releaseUrl.get(), File(assets, "knowledge_base").path)
    if (mayBeOffline.get()) args("--may-be-offline")
    super.exec()
  }
}

val releaseBundler: Configuration by
  configurations.creating {
    isCanBeConsumed = false
    attributes { attribute(Usage.USAGE_ATTRIBUTE, objects.named(Usage.JAVA_RUNTIME)) }
  }

androidComponents {
  onVariants { variant ->
    // One task per variant, each with its own output folder.
    val bundle =
      tasks.register<BundleLatestRelease>("bundleLatestRelease${variant.name.replaceFirstChar { it.uppercase() }}") {
        classpath = releaseBundler
        mainClass.set("cz.app72h.asistent.core.ReleasesKt")
        val wanted = providers.gradleProperty("studio.bundleRelease").orNull != "false"
        releaseUrl.set(if (wanted) snapshotUrl("release") else "")
        mayBeOffline.set(variant.buildType != "release")
        // The latest Release may change at any time, so every build asks for it.
        outputs.upToDateWhen { false }
      }
    variant.sources.assets?.addGeneratedSourceDirectory(bundle, BundleLatestRelease::assetsDir)
  }
}

dependencies {
  releaseBundler(project(":core"))
  implementation(project(":core"))
  implementation(libs.androidx.core.ktx)
  implementation(libs.androidx.lifecycle.runtime.ktx)
  implementation(libs.androidx.activity.compose)
  implementation(platform(libs.androidx.compose.bom))
  implementation(libs.androidx.ui)
  implementation(libs.androidx.ui.graphics)
  implementation(libs.androidx.ui.tooling.preview)
  implementation(libs.androidx.material3)
  implementation(libs.androidx.compose.navigation)
  implementation(libs.kotlinx.serialization.json)
  implementation(libs.kotlin.reflect)
  implementation(libs.material.icon.extended)
  implementation(libs.androidx.work.runtime)
  implementation(libs.androidx.datastore)
  implementation(libs.com.google.code.gson)
  implementation(libs.androidx.lifecycle.process)
  implementation(libs.litertlm)
  implementation(libs.commonmark)
  implementation(libs.richtext)
  implementation(libs.androidx.splashscreen)
  implementation(libs.protobuf.javalite)
  implementation(libs.protobuf.kotlin.lite)
  implementation(libs.hilt.android)
  implementation(libs.hilt.navigation.compose)
  implementation(libs.play.services.oss.licenses)
  implementation(libs.androidx.exifinterface)
  ksp(libs.hilt.android.compiler)
  ksp("org.jetbrains.kotlin:kotlin-metadata-jvm:2.4.0")
  annotationProcessor("org.jetbrains.kotlin:kotlin-metadata-jvm:2.4.0")
  testImplementation(libs.junit)
  androidTestImplementation(libs.androidx.junit)
  androidTestImplementation(libs.androidx.test.runner)
  androidTestImplementation(libs.androidx.espresso.core)
  androidTestImplementation(platform(libs.androidx.compose.bom))
  androidTestImplementation(libs.androidx.ui.test.junit4)
  androidTestImplementation(libs.hilt.android.testing)
  debugImplementation(libs.androidx.ui.tooling)
  debugImplementation(libs.androidx.ui.test.manifest)
}

configurations.all {
  resolutionStrategy.force("org.jetbrains.kotlin:kotlin-metadata-jvm:2.4.0")
}

protobuf {
  protoc { artifact = "com.google.protobuf:protoc:4.26.1" }
  generateProtoTasks {
    all().forEach { task ->
      task.builtins {
        create("java") { option("lite") }
        create("kotlin") { option("lite") }
      }
    }
  }
}
