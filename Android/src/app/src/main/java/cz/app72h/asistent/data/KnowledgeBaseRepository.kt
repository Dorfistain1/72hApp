/*
 * Copyright 2026 The 72hApp Authors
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

package cz.app72h.asistent.data

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import cz.app72h.asistent.BuildConfig
import cz.app72h.asistent.appFlavour
import cz.app72h.asistent.core.AppTexts
import cz.app72h.asistent.core.FirestoreKnowledgeBaseSource
import cz.app72h.asistent.core.Http
import cz.app72h.asistent.core.KnowledgeBase
import cz.app72h.asistent.core.Language
import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.SyncResult
import cz.app72h.asistent.core.Synced
import cz.app72h.asistent.core.SyncedKnowledgeBase
import cz.app72h.asistent.core.citizenLanguage
import cz.app72h.asistent.core.loadSnapshot
import cz.app72h.asistent.di.IoDispatcher
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext

/** Where Sync keeps the Knowledge Base it brought, inside the app's files. */
private const val SYNCED_KNOWLEDGE_BASE_DIR = "knowledge_base"

/**
 * The Knowledge Base the app answers from and the app's wording (App Texts) in the Citizen's
 * language. That is the one the last Sync brought, else the one in the APK.
 */
@Singleton
class KnowledgeBaseRepository
@Inject
constructor(
  @ApplicationContext private val context: Context,
  private val dataStoreRepository: DataStoreRepository,
  @IoDispatcher private val ioDispatcher: CoroutineDispatcher,
) {
  private val bundled: KnowledgeBase by lazy {
    val json = context.assets.open(BUNDLED_SNAPSHOT_ASSET).bufferedReader().use { it.readText() }
    // In prod a Draft is rejected, so a Citizen never answers from one.
    when (val result = loadSnapshot(json, appFlavour)) {
      is SnapshotResult.Loaded -> result.knowledgeBase
      // BundledKnowledgeBaseTest keeps this from happening in a built APK.
      is SnapshotResult.Rejected -> error("Bundled Knowledge Base rejected: ${result.errors}")
    }
  }

  private val store =
    SyncedKnowledgeBase(File(context.filesDir, SYNCED_KNOWLEDGE_BASE_DIR), appFlavour)

  private val _synced = MutableStateFlow(store.load())

  /** The Knowledge Base the last Sync brought; null while the app uses the one in the APK. */
  val synced: StateFlow<Synced?> = _synced.asStateFlow()

  val knowledgeBase: KnowledgeBase
    get() = _synced.value?.knowledgeBase ?: bundled

  /** Decodes the image with [imageId]; null if it is missing or unreadable. */
  fun loadImage(imageId: String): ImageBitmap? =
    runCatching {
        val synced = _synced.value
        val stream =
          if (synced != null) synced.imageFile(imageId).inputStream()
          else context.assets.open(bundledImageAsset(imageId))
        stream.use { BitmapFactory.decodeStream(it)?.asImageBitmap() }
      }
      .getOrNull()

  /** Whether this build has somewhere to Sync from. */
  val canSync: Boolean
    get() = BuildConfig.KNOWLEDGE_BASE_URL.isNotEmpty()

  /**
   * Brings the Knowledge Base up to date with the Studio: the Draft in `dev`. On success the app
   * answers from the new one from the next question on; on failure nothing changes.
   */
  suspend fun sync(): SyncResult =
    withContext(ioDispatcher) {
      if (!canSync) return@withContext SyncResult.Failed("This build has no Studio address to Sync from")
      val source = FirestoreKnowledgeBaseSource(BuildConfig.KNOWLEDGE_BASE_URL, HTTP)
      val result = store.sync(knowledgeBase, source, builtInImage = ::bundledImage)
      if (result is SyncResult.NewKnowledgeBase) {
        _synced.value = result.synced
        _appTexts.value = appTexts()
      }
      result
    }

  /** The file of a built-in image with this SHA-256, so Sync does not download it. */
  private fun bundledImage(sha256: String): ByteArray? =
    bundled.images
      .firstOrNull { it.sha256 == sha256 }
      ?.let { image ->
        runCatching { context.assets.open(bundledImageAsset(image.id)).use { it.readBytes() } }
          .getOrNull()
      }

  @Volatile private var pickedLanguage = dataStoreRepository.readAppLanguage()

  private val _appTexts = MutableStateFlow(appTexts())

  /** The app's wording; changes when the Citizen picks another language. */
  val appTexts: StateFlow<AppTexts> = _appTexts.asStateFlow()

  /** The language picked in the app, else the phone's. */
  fun citizenLanguage(): Language = appTexts.value.citizenLanguage

  /** Follows a change of the phone's language, which matters while none is picked. */
  fun refreshPhoneLanguage() {
    _appTexts.value = appTexts()
  }

  /** Shows the app in [language] from now on. */
  fun pickLanguage(language: Language) {
    dataStoreRepository.saveAppLanguage(language)
    pickedLanguage = language
    _appTexts.value = appTexts()
  }

  private fun appTexts() =
    AppTexts(
      knowledgeBase,
      bundled,
      citizenLanguage(pickedLanguage, Locale.getDefault().language, knowledgeBase),
    )
}

/** Plain HTTP GET; Sync runs it on the IO dispatcher. */
private val HTTP = Http { url ->
  val connection = URL(url).openConnection() as HttpURLConnection
  try {
    connection.connectTimeout = 15_000
    connection.readTimeout = 30_000
    val code = connection.responseCode
    if (code !in 200..299) throw IOException("HTTP $code from $url")
    connection.inputStream.use { it.readBytes() }
  } finally {
    connection.disconnect()
  }
}
