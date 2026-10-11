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
import cz.app72h.asistent.core.Flavour
import cz.app72h.asistent.core.KnowledgeBase
import cz.app72h.asistent.core.Language
import cz.app72h.asistent.core.PostponedRelease
import cz.app72h.asistent.core.ReleaseOffer
import cz.app72h.asistent.core.ReleaseUpdates
import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.SyncResult
import cz.app72h.asistent.core.Synced
import cz.app72h.asistent.core.SyncedKnowledgeBase
import cz.app72h.asistent.core.UrlHttp
import cz.app72h.asistent.core.citizenLanguage
import cz.app72h.asistent.core.loadSnapshot
import cz.app72h.asistent.core.prefersSynced
import cz.app72h.asistent.core.withBuiltInAppTexts
import cz.app72h.asistent.di.IoDispatcher
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext

/** Where Sync keeps the Knowledge Base it brought, inside the app's files. */
private const val SYNCED_KNOWLEDGE_BASE_DIR = "knowledge_base"

/**
 * The Knowledge Base the app answers from and the app's wording (App Texts) in the Citizen's
 * language. That is the one the last Sync brought, else the latest Release in the APK, else the
 * APK's sample one.
 */
@Singleton
class KnowledgeBaseRepository
@Inject
constructor(
  @ApplicationContext private val context: Context,
  private val dataStoreRepository: DataStoreRepository,
  @IoDispatcher private val ioDispatcher: CoroutineDispatcher,
) {
  /** The sample Knowledge Base in the APK: every App Text the app shows. */
  private val sample: KnowledgeBase by lazy { loadAsset(SAMPLE_KNOWLEDGE_BASE) }

  /** Where the APK's own Knowledge Base is: the latest Release the build bundled, else the sample. */
  private val bundledDir: BundledKnowledgeBaseDir by lazy {
    if (assetExists(BUNDLED_RELEASE.snapshot)) BUNDLED_RELEASE else SAMPLE_KNOWLEDGE_BASE
  }

  private val bundled: KnowledgeBase by lazy {
    if (bundledDir == SAMPLE_KNOWLEDGE_BASE) sample else loadAsset(BUNDLED_RELEASE)
  }

  /**
   * The snapshot in [dir] of the APK. In prod a Draft is rejected, so a Citizen never answers from
   * one. BundledKnowledgeBaseTest (the sample) and the build's validation (a Release) keep a
   * rejected one from ever being bundled.
   */
  private fun loadAsset(dir: BundledKnowledgeBaseDir): KnowledgeBase {
    val json = context.assets.open(dir.snapshot).bufferedReader().use { it.readText() }
    return when (val result = loadSnapshot(json, appFlavour)) {
      is SnapshotResult.Loaded -> result.knowledgeBase
      is SnapshotResult.Rejected -> error("Bundled Knowledge Base ${dir.dir} rejected: ${result.errors}")
    }
  }

  private fun assetExists(path: String): Boolean =
    runCatching { context.assets.open(path).close() }.isSuccess

  private val store =
    SyncedKnowledgeBase(File(context.filesDir, SYNCED_KNOWLEDGE_BASE_DIR), appFlavour)

  private val _synced = MutableStateFlow(store.load())

  /** The Knowledge Base the last Sync brought; null while the app uses the one in the APK. */
  val synced: StateFlow<Synced?> = _synced.asStateFlow()

  /** The synced Knowledge Base, unless an app update brought a newer Release. */
  private val activeSynced: Synced?
    get() = _synced.value?.takeIf { prefersSynced(bundled, it.knowledgeBase) }

  val knowledgeBase: KnowledgeBase
    get() = activeSynced?.knowledgeBase ?: bundled

  /** [knowledgeBase] for the Assistant: with the app's own wording for App Texts it lacks. */
  fun answerKnowledgeBase(knowledgeBase: KnowledgeBase): KnowledgeBase =
    knowledgeBase.withBuiltInAppTexts(sample)

  /** Decodes the image with [imageId]; null if it is missing or unreadable. */
  fun loadImage(imageId: String): ImageBitmap? =
    runCatching {
        val synced = activeSynced
        val stream =
          if (synced != null) synced.imageFile(imageId).inputStream()
          else context.assets.open(bundledDir.image(imageId))
        stream.use { BitmapFactory.decodeStream(it)?.asImageBitmap() }
      }
      .getOrNull()

  /** The Needs the Citizen confirmed, whose texts cards show; none while About Me is off. */
  val confirmedNeedIds: Flow<Set<String>> =
    dataStoreRepository.citizenProfile().map { it.promptNeedIds }.distinctUntilChanged()

  /** Whether this build has somewhere to Sync from. */
  val canSync: Boolean
    get() = BuildConfig.KNOWLEDGE_BASE_URL.isNotEmpty()

  /**
   * Brings the Knowledge Base up to date with the Studio: the Draft in `dev`, the latest Release in
   * `prod`. On success the app answers from the new one from the next question on; on failure
   * nothing changes.
   */
  suspend fun sync(): SyncResult =
    withContext(ioDispatcher) {
      if (!canSync) return@withContext SyncResult.Failed("This build has no Studio address to Sync from")
      val result = store.sync(knowledgeBase, source(), builtInImage = ::bundledImage)
      if (result is SyncResult.NewKnowledgeBase) {
        _synced.value = result.synced
        _appTexts.value = appTexts()
        // A Need the new Knowledge Base no longer has is no longer confirmed.
        val profile = dataStoreRepository.readCitizenProfile()
        dataStoreRepository.saveCitizenProfile(profile.keepingNeedsOf(knowledgeBase))
      }
      // Either way the phone now has the latest Release: nothing more to offer.
      if (result !is SyncResult.Failed) _releaseOffer.value = ReleaseOffer.None
      result
    }

  private fun source() = FirestoreKnowledgeBaseSource(BuildConfig.KNOWLEDGE_BASE_URL, UrlHttp)

  /** The file of a built-in image with this SHA-256, so Sync does not download it. */
  private fun bundledImage(sha256: String): ByteArray? =
    bundled.images
      .firstOrNull { it.sha256 == sha256 }
      ?.let { image ->
        runCatching { context.assets.open(bundledDir.image(image.id)).use { it.readBytes() } }
          .getOrNull()
      }

  private val releaseUpdates =
    ReleaseUpdates(
      object : PostponedRelease {
        override fun read() = dataStoreRepository.readPostponedRelease()

        override fun write(hash: String) = dataStoreRepository.savePostponedRelease(hash)
      }
    )

  private val _releaseOffer = MutableStateFlow<ReleaseOffer>(ReleaseOffer.None)

  /** What the prod app offers about a newer Release; always None in dev, which Syncs Drafts. */
  val releaseOffer: StateFlow<ReleaseOffer> = _releaseOffer.asStateFlow()

  private var checkedForRelease = false

  /**
   * Once per app run, in prod: asks the Studio whether a newer Release exists (reading only its
   * hash). Offline, or before the first Release, nothing is offered.
   */
  suspend fun checkForRelease() {
    if (appFlavour != Flavour.PROD || !canSync || checkedForRelease) return
    checkedForRelease = true
    _releaseOffer.value = withContext(ioDispatcher) { releaseUpdates.check(knowledgeBase, source()) }
  }

  /** The Citizen chose "later": the Release shows only as a badge, without asking again. */
  fun postponeRelease() {
    val offer = _releaseOffer.value as? ReleaseOffer.Ask ?: return
    _releaseOffer.value = releaseUpdates.postpone(offer)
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
      sample,
      citizenLanguage(pickedLanguage, Locale.getDefault().language, knowledgeBase),
    )
}
